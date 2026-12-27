from app.classifier.food_receipt_adapter import (
    adapt_food_receipt_description,
)
from app.classifier.model import predict_category

def classify_reviewed_food_item(
    description: str,
    receipt_type: str,
    verified_by_server: bool = False,
):
    """
    Internal development interface only.

    The caller must establish verification using trusted
    server-side evidence, not a client-provided flag.
    """

    adapted_text, adapted, reason = adapt_food_receipt_description(
        description,
        receipt_type=receipt_type,
        manually_verified=verified_by_server,
    )

    prediction = predict_category(adapted_text)

    return {
        **prediction,
        "food_context_applied": adapted,
        "adapter_reason": reason,
        "review_required": True,
        "approved": False,
    }
