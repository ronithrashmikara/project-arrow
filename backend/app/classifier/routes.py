from typing import Annotated

from datetime import date
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from app.classifier.schemas import ClassificationRequest, ClassificationBatch
from app.classifier.ocr_adapter import OCRAdapterError, draft_to_classifier_request
from app.classifier.service import SmartClassifier
from app.factors.repository import get_approved_factors

router = APIRouter(prefix="/classifier", tags=["Smart Classifier"])


def get_classifier():
    return SmartClassifier(get_approved_factors)


@router.post("/predict")
def predict(data: ClassificationRequest, service: Annotated[SmartClassifier, Depends(get_classifier)]):
    return service.classify(data)


@router.post("/predict-batch")
def predict_batch(data: ClassificationBatch, service: Annotated[SmartClassifier, Depends(get_classifier)]):
    return service.classify_batch(data)


class OCRPreviewRequest(BaseModel):
    # Untrusted client-supplied OCR draft: for review suggestions ONLY.
    draft: dict
    reporting_date: date


@router.post("/ocr-preview")
def ocr_preview(
    data: OCRPreviewRequest,
    service: Annotated[SmartClassifier, Depends(get_classifier)],
):
    try:
        mapped = draft_to_classifier_request(data.draft, data.reporting_date.isoformat())
    except OCRAdapterError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error
    # The adapter always sets ocr_needs_review=True; SmartClassifier will
    # return no selected factor/category until human confirmation.
    request = ClassificationRequest.model_validate(mapped["classifier_request"])
    prediction = service.classify(request)
    return {**mapped, "classification": prediction, "review_required": True,
            "approved": False, "persisted": False}
