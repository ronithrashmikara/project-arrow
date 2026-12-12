"""Pydantic models for saved pathway scenarios."""

from __future__ import annotations

from typing import Annotated

from pydantic import BaseModel, Field, StringConstraints

ScenarioName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
ScenarioYear = Annotated[str, StringConstraints(max_length=20)]
ScopePercent = Annotated[float, Field(ge=0, le=100)]


class ScenarioCreate(BaseModel):
    name: ScenarioName
    year: ScenarioYear = ""
    scope1: ScopePercent
    scope2: ScopePercent
    scope3: ScopePercent


class ScenarioUpdate(BaseModel):
    name: ScenarioName | None = None
    year: ScenarioYear | None = None
    scope1: ScopePercent | None = None
    scope2: ScopePercent | None = None
    scope3: ScopePercent | None = None


class Scenario(BaseModel):
    id: str
    name: str
    year: str
    scope1: float
    scope2: float
    scope3: float
    createdAt: str
