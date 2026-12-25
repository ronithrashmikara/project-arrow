from datetime import date

from fastapi import APIRouter, HTTPException, Query

from app.audit.service import get_audit_logs, get_audit_page

router = APIRouter(prefix="/audit", tags=["Audit Logs"])


@router.get("")
def list_audit_logs():
    # Preserve the original array response for existing integrations.
    return get_audit_logs()


@router.get("/page")
def list_audit_page(
    search: str = Query("", max_length=200),
    action: str = Query("", max_length=100),
    entity_type: str = Query("", max_length=100),
    from_date: date | None = None,
    to_date: date | None = None,
    limit: int = Query(25, ge=1, le=100),
    offset: int = Query(0, ge=0, le=2147483647),
):
    if from_date and to_date and from_date > to_date:
        raise HTTPException(400, "From date must be on or before to date.")
    return get_audit_page(search, action, entity_type, from_date, to_date, limit, offset)
