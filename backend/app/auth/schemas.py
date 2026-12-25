from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field, model_validator

Role = Literal["ADMIN", "OWNER", "REPRESENTATIVE", "VERIFIER", "POLICY_ANALYST", "RESEARCHER"]


class UserRoleCreate(BaseModel):
    user_id: UUID
    role: Role
    hotel_id: int | None = Field(default=None, gt=0)

    @model_validator(mode="after")
    def validate_tenant(self):
        if self.role in {"OWNER", "REPRESENTATIVE"} and self.hotel_id is None:
            raise ValueError("A hotel tenant is required for Owner and Representative roles.")
        if self.role not in {"OWNER", "REPRESENTATIVE"} and self.hotel_id is not None:
            raise ValueError("This platform-level role must not have a hotel tenant.")
        return self


class UserRoleStatus(BaseModel):
    is_active: bool
