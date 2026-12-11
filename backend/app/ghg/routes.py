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
