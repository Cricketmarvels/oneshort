"""Shapes for the out-of-10 rating card, kept apart so competition schemas can use them without a cycle."""

from pydantic import BaseModel, Field, model_validator

from app.common.types import StrictModel


class SkillVoteIn(StrictModel):
    """Leave out what you haven't seen."""

    batting: int | None = Field(default=None, ge=1, le=10)
    bowling: int | None = Field(default=None, ge=1, le=10)
    fielding: int | None = Field(default=None, ge=1, le=10)

    @model_validator(mode="after")
    def _something(self) -> "SkillVoteIn":
        if self.batting is None and self.bowling is None and self.fielding is None:
            raise ValueError("Rate at least one of batting, bowling or fielding")
        return self


class RatingCardOut(BaseModel):
    """Out of 10. 5.5 is a typical club player. None where nobody has given anything to go on."""

    overall: float | None
    batting: float | None
    bowling: float | None
    fielding: float | None
    all_rounder: float | None
    own_numbers: bool
    captains: int
    teammates: int
    verified_matches: int
