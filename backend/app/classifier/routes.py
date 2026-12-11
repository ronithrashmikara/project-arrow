from typing import Annotated

from fastapi import APIRouter, Depends

from app.classifier.schemas import ClassificationRequest, ClassificationBatch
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
