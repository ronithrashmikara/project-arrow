from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException

from app.factors.repository import get_approved_factor_by_code
from app.ghg.schemas import EmissionCalculationRequest, EmissionCalculationResponse
from app.ghg.service import EmissionsService, FactorNotFound

router = APIRouter(prefix="/ghg", tags=["GHG Engine"])


def get_emissions_service() -> EmissionsService:
    return EmissionsService(get_approved_factor_by_code)


@router.post("/calculate")
def calculate(
    request: EmissionCalculationRequest,
    service: Annotated[EmissionsService, Depends(get_emissions_service)],
) -> EmissionCalculationResponse:
    try:
        return service.calculate(request)
    except FactorNotFound as error:
        raise HTTPException(status_code=404, detail=str(error)) from error
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error


import os
from uuid import UUID

from fastapi import Request
from psycopg2 import Error as DatabaseError

from app.auth.identity import current_user_id
from app.common.shared_rls_connection import shared_rls_cursor
from app.ghg.confirmed_bill_service import preview_confirmed_electricity


@router.get("/ocr-confirmed-preview/{bill_id}")
def preview_confirmed_bill(bill_id: UUID, request: Request):
    """Read-only, development-only, simulation-only preview."""

    if (
        os.getenv("ARROW_AUTH_MODE") != "supabase"
        or os.getenv("ARROW_SHARED_AUTH_ENABLED") != "1"
        or os.getenv("ARROW_OCR_GHG_PREVIEW_ENABLED") != "1"
    ):
        raise HTTPException(503, "OCR GHG preview disabled")

    identity = getattr(request.state, "identity", None)
    assignment = getattr(request.state, "assignment", None)

    if (
        identity is None
        or assignment is None
        or assignment.get("role") != "REPRESENTATIVE"
        or current_user_id.get() != identity.user_id
    ):
        raise HTTPException(403, "Access denied")

    try:
        with shared_rls_cursor() as cur:
            return preview_confirmed_electricity(cur, bill_id)
    except LookupError:
        raise HTTPException(404, "Accessible confirmed bill not found")
    except PermissionError:
        raise HTTPException(403, "Access denied")
    except ValueError:
        raise HTTPException(422, "Invalid bill data")
    except DatabaseError:
        raise HTTPException(503, "Preview database unavailable")
