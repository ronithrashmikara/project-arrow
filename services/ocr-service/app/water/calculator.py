"""Pure water volume calculation and meter dial rollover validation.

Formulae
--------
* Normal reading (``is_rollover = False``):
      volume_m3 = current_reading - previous_reading
* Dial rollover (``is_rollover = True``):
      volume_m3 = (max_reading - previous_reading) + current_reading + 1
  The ``+ 1`` accounts for the zero-wrap tick (e.g., on a 5-digit dial with
  ``max_reading = 99999``, moving from ``99999`` to ``00000`` consumes 1 m3,
  so ``99999 -> 00010`` equals ``(99999 - 99999) + 10 + 1 = 11 m3``).
"""

from __future__ import annotations

from typing import Optional, Tuple


class WaterReadingValidationError(ValueError):
    """Raised when a meter reading violates physical or rollover constraints."""


def calculate_water_volume(
    previous_reading: float,
    current_reading: float,
    is_rollover: bool = False,
    max_reading: Optional[float] = None,
) -> Tuple[float, str]:
    """Validate meter readings and compute consumed volume in cubic meters (m3).

    Returns:
        ``(volume_m3, formula_description)``

    Raises:
        WaterReadingValidationError: If readings are negative, inverted without
            rollover, or missing a valid ``max_reading`` on rollover.
    """
    if previous_reading < 0:
        raise WaterReadingValidationError(
            f"Previous reading cannot be negative (got {previous_reading})."
        )
    if current_reading < 0:
        raise WaterReadingValidationError(
            f"Current reading cannot be negative (got {current_reading})."
        )

    if not is_rollover:
        if current_reading < previous_reading:
            raise WaterReadingValidationError(
                f"Current reading ({current_reading:g}) is lower than previous reading "
                f"({previous_reading:g}). Enable 'Meter dial rolled over' if the dial wrapped past its maximum."
            )
        volume = round(current_reading - previous_reading, 4)
        formula = f"{current_reading:g} - {previous_reading:g} = {volume:g} m3"
        return volume, formula

    # Rollover path
    if max_reading is None or max_reading <= 0:
        raise WaterReadingValidationError(
            "A positive max_reading (e.g. 99999) must be configured on the meter to calculate rollover volume."
        )
    if previous_reading > max_reading:
        raise WaterReadingValidationError(
            f"Previous reading ({previous_reading:g}) exceeds meter max_reading ({max_reading:g})."
        )
    if current_reading > max_reading:
        raise WaterReadingValidationError(
            f"Current reading ({current_reading:g}) exceeds meter max_reading ({max_reading:g})."
        )

    volume = round((max_reading - previous_reading) + current_reading + 1.0, 4)
    formula = f"({max_reading:g} - {previous_reading:g}) + {current_reading:g} + 1 = {volume:g} m3"
    return volume, formula
