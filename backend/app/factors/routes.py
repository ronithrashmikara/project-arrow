from fastapi import APIRouter, HTTPException
from psycopg2.errors import UniqueViolation

from app.factors.schemas import (
    FactorCreate,
    FactorUpdate
)

from app.factors.reference_catalog import get_reference_catalog

from app.factors.repository import (
    create_factor,
    get_all_factors,
    get_factor_by_id,
    update_factor,
    approve_factor,
    deactivate_factor
)


router = APIRouter(
    prefix="/factors",
    tags=["Emission Factors"]
)


@router.post("")
def add_factor(factor: FactorCreate):
    try:
        return create_factor(factor)
    except UniqueViolation as error:
        raise HTTPException(
            status_code=409, detail="This factor code and version already exist. Refresh the library and try the next version."
        ) from error


@router.get("")
def list_factors():
    return get_all_factors()


@router.get("/reference-catalog", response_model=list[FactorCreate])
def reference_catalog():
    return get_reference_catalog()


@router.get("/{factor_id}")
def get_factor(factor_id: int):
    factor = get_factor_by_id(factor_id)

    if not factor:
        raise HTTPException(
            status_code=404,
            detail="Emission factor not found"
        )

    return factor


@router.patch("/{factor_id}")
def edit_factor(
    factor_id: int,
    factor: FactorUpdate
):
    try:
        updated = update_factor(factor_id, factor)
    except ValueError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error

    if not updated:
        raise HTTPException(
            status_code=404,
            detail="Emission factor not found"
        )

    return updated


@router.patch("/{factor_id}/approve")
def approve(
    factor_id: int
):
    updated = approve_factor(
        factor_id
    )

    if not updated:
        raise HTTPException(
            status_code=404,
            detail="Emission factor not found"
        )

    return updated


@router.patch("/{factor_id}/deactivate")
def deactivate(
    factor_id: int
):
    updated = deactivate_factor(
        factor_id
    )

    if not updated:
        raise HTTPException(
            status_code=404,
            detail="Emission factor not found"
        )

    return updated