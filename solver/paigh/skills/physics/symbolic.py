"""Symbolic solving with SymPy, numbers carried with units through pint.

The model writes equations as text; SymPy does the algebra; pint does the numbers.
The model never does arithmetic itself.
"""
from __future__ import annotations

import re
import string

import numpy as np
import sympy as sp
from sympy.parsing.sympy_parser import (
    convert_xor,
    parse_expr,
    standard_transformations,
)

from ..registry import skill
from . import units as U

TRANSFORMS = standard_transformations + (convert_xor,)

FUNCS = {
    "sin": sp.sin, "cos": sp.cos, "tan": sp.tan, "asin": sp.asin, "acos": sp.acos,
    "atan": sp.atan, "atan2": sp.atan2, "sinh": sp.sinh, "cosh": sp.cosh, "tanh": sp.tanh,
    "sqrt": sp.sqrt, "exp": sp.exp, "log": sp.log, "ln": sp.log, "Abs": sp.Abs, "abs": sp.Abs,
    "pi": sp.pi,
}
_IDENT = re.compile(r"[A-Za-z_][A-Za-z_0-9]*")


def symbols_in(texts: list[str]) -> dict[str, sp.Symbol]:
    names = set()
    for t in texts:
        names.update(_IDENT.findall(t))
    return {n: sp.Symbol(n, real=True) for n in names if n not in FUNCS}


def parse(text: str, local: dict) -> sp.Expr:
    expr = parse_expr(text, local_dict={**FUNCS, **local}, transformations=TRANSFORMS)
    return sp.nsimplify(expr, rational=True) if isinstance(expr, sp.Basic) else expr


def parse_equation(text: str, local: dict) -> sp.Eq:
    if "==" in text:
        text = text.replace("==", "=")
    if "=" in text:
        lhs, rhs = text.split("=", 1)
        return sp.Eq(parse(lhs, local), parse(rhs, local))
    return sp.Eq(parse(text, local), 0)


def _eval_with_units(expr: sp.Expr, values: dict[sp.Symbol, "U.pint.Quantity"]):
    syms = sorted(expr.free_symbols, key=lambda s: s.name)
    missing = [s.name for s in syms if s not in values]
    if missing:
        return None, missing
    f = sp.lambdify(syms, expr, modules=["numpy"])
    return f(*[values[s] for s in syms]), []


def _substitution_latex(expr: sp.Expr, values: dict) -> str:
    """LaTeX of expr with every known symbol replaced by its value and unit."""
    placeholders = {}
    letters = iter(f"QX{a}{b}" for a in string.ascii_uppercase for b in string.ascii_uppercase)
    subs = {}
    for sym in expr.free_symbols:
        if sym in values:
            ph = next(letters)
            placeholders[ph] = r"\left(" + U.latex(values[sym]) + r"\right)"
            subs[sym] = sp.Symbol(ph)
    text = sp.latex(expr.subs(subs, simultaneous=True), order="none")
    for ph, val in placeholders.items():
        text = re.sub(rf"(?<![A-Za-z]){ph}(?![A-Za-z])", lambda _m, v=val: v, text)
    return text


@skill(category="physics", tags=["algebra", "solve"])
def solve_equations(
    equations: list[str],
    unknowns: list[str],
    knowns: dict | None = None,
    result_units: dict | None = None,
    title: str = "",
) -> dict:
    """Solve one or more physics equations for the unknowns, symbolically and then numerically with units.

    Returns the symbolic formula, the substituted numbers, the answer with units, and a
    solution sheet in Adit's notebook format (givens in braces; formula = substitution = boxed answer).

    Args:
        equations: equations as text, e.g. ['R = v0^2*sin(2*theta)/g']; use ^ or ** for powers
        unknowns: symbols to solve for, e.g. ['R']
        knowns: values with units for the other symbols, e.g. {'v0': '20 m/s', 'theta': '30 deg', 'g': '9.81 m/s^2'}
        result_units: optional units for answers, e.g. {'R': 'm'}
        title: optional problem title for the solution sheet
    """
    knowns = knowns or {}
    result_units = result_units or {}
    local = symbols_in(equations + list(knowns) + unknowns)
    eqs = [parse_equation(e, local) for e in equations]
    unk = [local[u] for u in unknowns]
    values = {local[k]: U.parse(v) for k, v in knowns.items() if k in local}

    solutions = sp.solve(eqs, unk, dict=True)
    if not solutions:
        return {"error": "SymPy found no symbolic solution. Try find_root for a numeric answer, "
                         "or check the equations and unknowns.", "equations": [str(e) for e in eqs]}

    given = ", ".join(f"{k} = {U.fmt(v)}" for k, v in ((s.name, q) for s, q in values.items()))
    results = []
    for i, sol in enumerate(solutions, 1):
        entry = {"solution": i, "answers": {}, "physical": True}
        for u in unk:
            expr = sp.simplify(sol.get(u, u))
            num, missing = _eval_with_units(expr, values)
            item = {"formula": f"{u} = {expr}", "formula_latex": sp.latex(sp.Eq(u, expr))}
            if num is None:
                item["needs"] = missing
            else:
                q = num if isinstance(num, U.pint.Quantity) else U.Q_(num, "dimensionless")
                mag = np.asarray(q.magnitude)
                if np.iscomplexobj(mag) and np.any(np.abs(np.imag(mag)) > 1e-12):
                    entry["physical"] = False
                    item["value"] = str(q)
                else:
                    q = U.Q_(float(np.real(mag)), q.units)
                    q = U.present(q, result_units.get(u.name))
                    if q.magnitude < 0:
                        item["note"] = "negative: check sign convention or discard if non-physical"
                    item["value"] = U.fmt(q)
                    item["substitution_latex"] = _substitution_latex(expr, values)
                    item["value_latex"] = U.latex(q)
            entry["answers"][u.name] = item
        results.append(entry)

    sheet = _sheet(title, values, results)
    return {"given": given, "solutions": results, "solution_sheet": sheet}


def _sheet(title: str, values: dict, results: list[dict]) -> str:
    lines = [f"## {title}" if title else "## Solution", ""]
    given = r",\ ".join(f"{sp.latex(s)} = {U.latex(q)}" for s, q in values.items())
    lines.append(r"$$\left\{ " + given + r" \right\}$$")
    lines.append("")
    for entry in results:
        if len(results) > 1:
            tag = "" if entry["physical"] else " (not physical)"
            lines.append(f"**Solution {entry['solution']}{tag}**")
        for name, item in entry["answers"].items():
            if "value_latex" in item:
                formula_rhs = item["formula_latex"].split("=", 1)[1]
                lines.append(
                    f"$${sp.latex(sp.Symbol(name))} = {formula_rhs.strip()} = {item['substitution_latex']} = "
                    rf"\boxed{{{item['value_latex']}}}$$"
                )
            else:
                lines.append(f"$${item['formula_latex']}$$")
        lines.append("")
    return "\n".join(lines).strip() + "\n"


@skill(category="physics", tags=["calculus"])
def calculus(
    expression: str,
    operation: str,
    variable: str = "x",
    order: int = 1,
    lower: str = "",
    upper: str = "",
    point: str = "0",
) -> dict:
    """Exact calculus and algebra with SymPy.

    Args:
        expression: expression in terms of the variable, e.g. 'm*g*h - 0.5*k*x^2'
        operation: one of differentiate, integrate, limit, simplify, expand, factor, series, solve
        variable: the variable to work with, e.g. 't'
        order: derivative order, or number of terms for series
        lower: lower bound for a definite integral (leave empty for indefinite)
        upper: upper bound for a definite integral
        point: point for limit or series, e.g. '0' or 'oo'
    """
    local = symbols_in([expression, variable, lower, upper, point])
    expr = parse(expression, local)
    var = local.get(variable, sp.Symbol(variable, real=True))
    op = operation.lower().strip()
    pt = sp.oo if point.strip() in ("oo", "inf") else parse(point, local)
    if op.startswith("diff"):
        out = sp.diff(expr, var, order)
    elif op.startswith("int"):
        if lower and upper:
            out = sp.integrate(expr, (var, parse(lower, local), parse(upper, local)))
        else:
            out = sp.integrate(expr, var)
    elif op == "limit":
        out = sp.limit(expr, var, pt)
    elif op == "simplify":
        out = sp.simplify(expr)
    elif op == "expand":
        out = sp.expand(expr)
    elif op == "factor":
        out = sp.factor(expr)
    elif op == "series":
        out = sp.series(expr, var, pt, max(order, 2)).removeO()
    elif op == "solve":
        out = sp.solve(expr, var)
    else:
        return {"error": f"unknown operation '{operation}'"}
    out_s = sp.simplify(out) if not isinstance(out, list) else out
    numeric = None
    try:
        if not isinstance(out_s, list) and not out_s.free_symbols:
            numeric = float(sp.N(out_s))
    except (TypeError, ValueError):
        pass
    return {
        "result": str(out_s),
        "latex": sp.latex(out_s),
        **({"numeric": numeric} if numeric is not None else {}),
    }
