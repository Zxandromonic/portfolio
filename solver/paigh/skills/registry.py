"""Skill registry.

A *skill tool* is a plain Python function decorated with ``@skill``. The decorator
reads the type hints and docstring and builds the JSON schema the AI model needs to
call it. Agents are given a list of skill names; they never see the others.
"""
from __future__ import annotations

import inspect
import json
import traceback
import typing
from dataclasses import dataclass, field
from typing import Any, Callable

_PY_TO_JSON = {str: "string", int: "integer", float: "number", bool: "boolean"}


@dataclass
class Skill:
    name: str
    func: Callable[..., Any]
    description: str
    parameters: dict
    category: str = "general"
    tags: list[str] = field(default_factory=list)

    def schema(self) -> dict:
        """OpenAI-style tool schema (also accepted by Ollama)."""
        return {
            "type": "function",
            "function": {
                "name": self.name,
                "description": self.description,
                "parameters": self.parameters,
            },
        }

    def call(self, arguments: str | dict | None) -> str:
        """Run the skill with JSON arguments and always return a string for the model."""
        try:
            if isinstance(arguments, str):
                kwargs = json.loads(arguments) if arguments.strip() else {}
            else:
                kwargs = dict(arguments or {})
            result = self.func(**kwargs)
        except TypeError as exc:
            return json.dumps({"error": f"bad arguments for {self.name}: {exc}"})
        except Exception as exc:  # the model sees the error and can retry
            return json.dumps({
                "error": f"{type(exc).__name__}: {exc}",
                "trace": traceback.format_exc(limit=2)[-600:],
            })
        if isinstance(result, str):
            return result
        return json.dumps(result, default=str, indent=1)


REGISTRY: dict[str, Skill] = {}


def _json_type(annotation: Any) -> dict:
    origin = typing.get_origin(annotation)
    args = typing.get_args(annotation)
    if annotation in _PY_TO_JSON:
        return {"type": _PY_TO_JSON[annotation]}
    if origin in (list, tuple):
        inner = _json_type(args[0]) if args else {"type": "string"}
        return {"type": "array", "items": inner}
    if origin is dict:
        return {"type": "object"}
    if origin is typing.Union or str(origin) == "types.UnionType":
        non_none = [a for a in args if a is not type(None)]
        if len(non_none) == 1:
            return _json_type(non_none[0])
        return {"anyOf": [_json_type(a) for a in non_none]}
    if origin is typing.Literal:
        return {"type": "string", "enum": list(args)}
    return {"type": "string"}


def _param_docs(doc: str) -> dict[str, str]:
    """Pull 'name: description' lines from an 'Args:' block in the docstring."""
    out: dict[str, str] = {}
    in_args = False
    for line in doc.splitlines():
        stripped = line.strip()
        if stripped.lower().startswith("args:"):
            in_args = True
            continue
        if in_args:
            if not stripped:
                continue
            if stripped.endswith(":") and " " not in stripped:
                break
            if ":" in stripped:
                key, desc = stripped.split(":", 1)
                out[key.strip()] = desc.strip()
    return out


def skill(category: str = "general", tags: list[str] | None = None):
    """Register a function as a skill tool."""

    def wrap(func: Callable[..., Any]) -> Callable[..., Any]:
        doc = inspect.getdoc(func) or ""
        summary = doc.split("\nArgs:")[0].strip()
        hints = typing.get_type_hints(func)
        pdocs = _param_docs(doc)
        props: dict[str, dict] = {}
        required: list[str] = []
        for pname, param in inspect.signature(func).parameters.items():
            spec = _json_type(hints.get(pname, str))
            if pname in pdocs:
                spec["description"] = pdocs[pname]
            props[pname] = spec
            if param.default is inspect.Parameter.empty:
                required.append(pname)
        REGISTRY[func.__name__] = Skill(
            name=func.__name__,
            func=func,
            description=summary,
            parameters={"type": "object", "properties": props, "required": required},
            category=category,
            tags=tags or [],
        )
        return func

    return wrap


def get(names: list[str]) -> list[Skill]:
    missing = [n for n in names if n not in REGISTRY]
    if missing:
        raise KeyError(f"unknown skills: {missing}")
    return [REGISTRY[n] for n in names]


def by_category(category: str) -> list[str]:
    return [s.name for s in REGISTRY.values() if s.category == category]
