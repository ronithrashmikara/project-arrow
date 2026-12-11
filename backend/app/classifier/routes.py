from typing import Annotated

from fastapi import APIRouter, Depends

from app.classifier.schemas import ClassificationRequest
from app.classifier.service import SmartClassifier
from app.factors.repository import get_approved_factors

router = APIRouter(prefix="/classifier", tags=["Smart Classifier"])


def get_classifier():
    return SmartClassifier(get_approved_factors)


@router.post("/predict")
def predict(data: ClassificationRequest, service: Annotated[SmartClassifier, Depends(get_classifier)]):
    return service.classify(data)
