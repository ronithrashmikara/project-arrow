"""Pydantic models for research access requests."""

from __future__ import annotations

from typing import Annotated

from pydantic import BaseModel, Field, StringConstraints, model_validator

NonEmptyStr = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]
EmailValue = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True,
        min_length=1,
        pattern=r"^[^\s@]+@[^\s@]+\.[^\s@]+$",
    ),
]
PurposeStr = Annotated[str, StringConstraints(strip_whitespace=True, min_length=30)]
DatasetIds = Annotated[list[str], Field(min_length=1)]


class ResearchRequestCreate(BaseModel):
    fullName: NonEmptyStr
    email: EmailValue
    institution: NonEmptyStr
    projectTitle: NonEmptyStr
    purpose: PurposeStr
    datasetIds: DatasetIds
    shareOnHome: bool = False
    publicTitle: str | None = None
    publicDescription: str | None = None

    @model_validator(mode="after")
    def validate_sharing(self) -> "ResearchRequestCreate":
        if self.shareOnHome:
            if not self.publicTitle or not self.publicTitle.strip():
                raise ValueError("publicTitle is required when shareOnHome is true")
            if not self.publicDescription or len(self.publicDescription.strip()) < 30:
                raise ValueError(
                    "publicDescription must be at least 30 characters when shareOnHome is true"
                )
        return self


class ResearchRequestUpdate(BaseModel):
    fullName: NonEmptyStr | None = None
    email: EmailValue | None = None
    institution: NonEmptyStr | None = None
    projectTitle: NonEmptyStr | None = None
    purpose: PurposeStr | None = None
    datasetIds: DatasetIds | None = None
    publicTitle: str | None = None
    publicDescription: str | None = None


class ResearchRequest(BaseModel):
    id: str
    fullName: str
    email: str
    institution: str
    projectTitle: str
    purpose: str
    datasetIds: list[str]
    shareOnHome: bool = False
    publicTitle: str | None = None
    publicDescription: str | None = None
    sharingAgreedAt: str | None = None
    approvedAt: str | None = None
    status: str
    createdAt: str


class SharedResearchRequest(BaseModel):
    id: str
    institution: str
    publicTitle: str
    publicDescription: str
    datasetIds: list[str]
    approvedAt: str
    email: str
