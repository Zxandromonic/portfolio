"""Units: every physics number Paigh handles goes through pint so units can't be dropped."""
from __future__ import annotations

import pint

from ..registry import skill

ureg = pint.UnitRegistry(autoconvert_offset_to_baseunit=True)
ureg.formatter.default_format = "~P"
Q_ = ureg.Quantity

# Units tried, in order, when presenting a result whose dimensions match.
PREFERRED = ["N", "J", "W", "Pa", "N*m", "kg*m^2", "m/s", "m/s^2", "rad/s", "rad/s^2",
             "kg*m/s", "V", "A", "ohm", "C", "F", "H", "T", "Hz", "K", "kg/m^3", "m^3/s"]


def parse(value: str | float | int) -> pint.Quantity:
    """Turn '9.81 m/s^2', '30 deg' or a bare number into a Quantity."""
    if isinstance(value, (int, float)):
        return Q_(value, "dimensionless")
    text = str(value).strip().replace("°", " deg").replace("·", "*")
    return Q_(text)


def present(q: pint.Quantity, unit: str | None = None) -> pint.Quantity:
    """Express a result in the asked-for unit, else the most natural SI unit."""
    if unit:
        return q.to(unit)
    base = q.to_base_units()
    if base.dimensionless:
        return base.to("dimensionless")
    for cand in PREFERRED:
        target = ureg.Unit(cand)
        if target.dimensionality == base.dimensionality:
            return base.to(target)
    return base


def fmt(q: pint.Quantity, sig: int = 4) -> str:
    mag = q.magnitude
    if isinstance(mag, complex):
        mag_s = f"{mag:.{sig}g}"
    else:
        mag_s = f"{float(mag):.{sig}g}"
    unit = f"{q.units:~P}"
    return f"{mag_s} {unit}".strip()


def latex(q: pint.Quantity, sig: int = 4) -> str:
    mag = float(q.magnitude)
    unit = f"{q.units:~L}"
    unit = "" if unit in ("", "dimensionless") else r"\ " + unit
    return f"{mag:.{sig}g}{unit}"


@skill(category="physics", tags=["units"])
def convert_units(value: str, to_unit: str) -> dict:
    """Convert a quantity to another unit, e.g. '55 mph' to 'm/s' or '300 K' to 'degC'.

    Args:
        value: quantity with units, like '55 mph' or '2.5 kN*m'
        to_unit: target unit, like 'm/s', 'lbf', 'degC'
    """
    q = parse(value)
    out = q.to(to_unit)
    return {"input": fmt(q), "result": fmt(out, 6), "magnitude": float(out.magnitude), "unit": f"{out.units:~P}"}


@skill(category="physics", tags=["units"])
def evaluate_with_units(expression: str, result_unit: str = "") -> dict:
    """Evaluate arithmetic that carries units, e.g. '0.5 * 2 kg * (3 m/s)**2'. Catches unit mistakes.

    Args:
        expression: arithmetic with units; use ** for powers
        result_unit: optional unit for the answer, e.g. 'J'
    """
    q = ureg.parse_expression(expression)
    if not isinstance(q, pint.Quantity):
        q = Q_(q, "dimensionless")
    out = present(q, result_unit or None)
    return {
        "result": fmt(out, 6),
        "si_base": fmt(q.to_base_units(), 6),
        "dimensions": str(q.dimensionality),
    }


@skill(category="physics", tags=["units"])
def check_same_dimensions(a: str, b: str) -> dict:
    """Check whether two quantities or unit strings have the same physical dimensions.

    Args:
        a: first quantity or unit, e.g. 'N*m'
        b: second quantity or unit, e.g. 'J'
    """
    qa, qb = parse(a), parse(b)
    same = qa.dimensionality == qb.dimensionality
    return {"same": same, "a": str(qa.dimensionality), "b": str(qb.dimensionality)}
