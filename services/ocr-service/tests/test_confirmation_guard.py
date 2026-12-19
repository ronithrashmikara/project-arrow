from app.hitl.confirmation_guard import (
    ConfirmationGuard,
    MissingDraftFieldsError,
    UnknownDraftFieldError,
)
from app.hitl.review_service import ReviewRepository
from app.schemas.ocr import (
    ConfirmedFieldUpdate,
    DraftExtractionResult,
    ExtractedField,
    HumanConfirmationRequest,
)


def make_draft() -> DraftExtractionResult:
    return DraftExtractionResult(
        document_id="bill-1",
        overall_confidence=0.9,
        fields={
            "units_kwh": ExtractedField(
                field_name="units_kwh",
                raw_text="145",
                normalized_value=145.0,
                confidence=0.9,
            )
        },
    )


def test_confirm_requires_every_draft_field():
    repository = ReviewRepository()
    repository.save_draft(make_draft())
    guard = ConfirmationGuard(repository)

    request = HumanConfirmationRequest(
        document_id="bill-1",
        confirmed_fields={},
        reviewer_id="representative-1",
    )

    try:
        guard.confirm_draft(request)
        assert False, "Expected MissingDraftFieldsError"
    except MissingDraftFieldsError:
        pass


def test_confirm_rejects_unknown_field():
    repository = ReviewRepository()
    repository.save_draft(make_draft())
    guard = ConfirmationGuard(repository)

    request = HumanConfirmationRequest(
        document_id="bill-1",
        confirmed_fields={
            "units_kwh": ConfirmedFieldUpdate(confirmed_value=145.0),
            "unknown_field": ConfirmedFieldUpdate(confirmed_value="bad"),
        },
        reviewer_id="representative-1",
    )

    try:
        guard.confirm_draft(request)
        assert False, "Expected UnknownDraftFieldError"
    except UnknownDraftFieldError:
        pass


def test_confirm_accepts_explicit_human_verified_field():
    repository = ReviewRepository()
    draft = make_draft()
    repository.save_draft(draft)
    guard = ConfirmationGuard(repository)

    request = HumanConfirmationRequest(
        document_id="bill-1",
        confirmed_fields={
            "units_kwh": ConfirmedFieldUpdate(
                confirmed_value=150.0,
                is_amended=True,
            )
        },
        reviewer_id="representative-1",
    )

    response = guard.confirm_draft(request)

    assert response.is_verified is True
    assert response.verified_fields["units_kwh"] == 150.0
    assert response.confirmed_by == "representative-1"
    assert repository.get_draft("bill-1").status.value == "confirmed"
