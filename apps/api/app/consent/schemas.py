"""Pydantic models for consent records."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel

ConsentPurpose = Literal["policy_dashboards", "research_sharing"]
ConsentAction = Literal["granted", "withdrawn"]


class ConsentRecordCreate(BaseModel):
    purpose: ConsentPurpose
    action: ConsentAction


class ConsentRecord(BaseModel):
    id: str
    purpose: ConsentPurpose
    action: ConsentAction
    recordedAt: str
    recordedBy: str
