"""Unit and TestClient tests for Deliverable #1: Handwriting OCR (TrOCR + Ensemble fallback)."""

import io
from typing import List, Tuple
import numpy as np
from PIL import Image
import pytest
from fastapi.testclient import TestClient

from app.api.deps import get_ocr_router
from app.engines.base_engine import OCREngineUnavailableError
from app.engines.router import DualEngineRouter
from app.engines.trocr_engine import build_trocr_char_confidences
from app.main import app
from app.schemas.ocr import BoundingBox, CharacterConfidence, OCRToken


class _StubPaddleEngine:
    """Deterministic PaddleOCR test double."""

    def __init__(self, tokens=None, crop_result=("", 0.0), fail_with: Exception = None):
        self._tokens = tokens or []
        self._crop_result = crop_result
        self._fail_with = fail_with
        self.is_loaded = True

    def detect_and_recognize(self, image) -> List[OCRToken]:
        if self._fail_with:
            raise self._fail_with
        return list(self._tokens)

    def recognize_crop(self, crop_image) -> Tuple[str, float]:
        if self._fail_with:
            raise self._fail_with
        return self._crop_result


class _StubTrOCREngine:
    """Deterministic TrOCR test double."""

    def __init__(self, result=("", 0.0, []), fail_with: Exception = None):
        self._result = result
        self._fail_with = fail_with
        self.is_loaded = True

    def recognize_crop(self, crop_image) -> Tuple[str, float, List[CharacterConfidence]]:
        if self._fail_with:
            raise self._fail_with
        return self._result


def _blank_image_array() -> np.ndarray:
    return np.full((120, 320, 3), 255, dtype=np.uint8)


def _sample_png_bytes() -> bytes:
    img = Image.new("RGB", (320, 140), color=(255, 255, 255))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def test_trocr_char_confidences_preserves_low_confidence_digits():
    seq_conf, chars = build_trocr_char_confidences(
        decoded_text="1428",
        token_confidences=[0.96, 0.94, 0.62, 0.91],
        low_char_threshold=0.75,
        digit_threshold=0.85,
    )
    assert round(seq_conf, 2) == 0.86
    assert len(chars) == 4
    assert [c.char for c in chars] == ["1", "4", "2", "8"]
    assert chars[0].is_low_confidence is False
    assert chars[2].is_low_confidence is True
    assert chars[2].confidence == 0.62

    # Multi-character token scores map proportionally without washing out shaky tail digits
    _, interp_chars = build_trocr_char_confidences(
        decoded_text="9987",
        token_confidences=[0.95, 0.58],
        low_char_threshold=0.75,
        digit_threshold=0.85,
    )
    assert interp_chars[0].is_low_confidence is False
    assert interp_chars[3].is_low_confidence is True


def test_dual_router_routes_handwritten_annotations_to_trocr_and_ensemble():
    bbox_printed = BoundingBox(x_min=10, y_min=10, x_max=140, y_max=35)
    bbox_hw = BoundingBox(x_min=10, y_min=45, x_max=150, y_max=75)
    bbox_agree = BoundingBox(x_min=10, y_min=80, x_max=150, y_max=110)

    paddle = _StubPaddleEngine(
        tokens=[
            OCRToken(text="Account Number 8371201249", confidence=0.96, bounding_box=bbox_printed),
            OCRToken(text="506?", confidence=0.52, bounding_box=bbox_hw),
            OCRToken(text="28", confidence=0.72, bounding_box=bbox_agree),
        ]
    )

    _, hw_chars = build_trocr_char_confidences("5061", [0.91, 0.88, 0.74, 0.93])
    _, agree_chars = build_trocr_char_confidences("28", [0.89, 0.84])

    class _SequenceTrOCR:
        def __init__(self):
            self.calls = 0

        def recognize_crop(self, crop):
            self.calls += 1
            if self.calls == 1:
                return "5061", 0.865, hw_chars
            return "28", 0.865, agree_chars

    router = DualEngineRouter(paddle=paddle, trocr=_SequenceTrOCR(), confidence_threshold=0.85)
    fields = router.route_document(_blank_image_array())

    assert len(fields) == 3

    # Printed high-confidence line stays on PaddleOCR
    assert fields[0].engine == "paddleocr"
    assert fields[0].is_handwritten is False
    assert fields[0].needs_review is False

    # Low-confidence line refined by TrOCR -> handwritten + char_confidences + needs_review
    assert fields[1].engine == "trocr"
    assert fields[1].raw_text == "5061"
    assert fields[1].is_handwritten is True
    assert fields[1].needs_review is True
    assert len(fields[1].char_confidences) == 4
    assert fields[1].char_confidences[2].is_low_confidence is True

    # Both engines agreed -> ensemble engine with boosted confidence & preserved char_confidences
    assert fields[2].engine == "ensemble"
    assert fields[2].raw_text == "28"
    assert fields[2].confidence > 0.865
    assert len(fields[2].char_confidences) == 2


def test_route_crop_and_graceful_fallback_when_ml_engines_unavailable():
    _, crop_chars = build_trocr_char_confidences("1096", [0.92, 0.88, 0.67, 0.90])

    # 1. PaddleOCR missing -> falls back cleanly to TrOCR
    router_no_paddle = DualEngineRouter(
        paddle=_StubPaddleEngine(fail_with=ImportError("No module named 'paddleocr'")),
        trocr=_StubTrOCREngine(result=("1096", 0.8425, crop_chars)),
        confidence_threshold=0.85,
    )
    fallback_fields = router_no_paddle.route_document(_blank_image_array())
    assert len(fallback_fields) == 1
    assert fallback_fields[0].engine == "trocr"
    assert fallback_fields[0].is_handwritten is True
    assert fallback_fields[0].needs_review is True
    assert fallback_fields[0].raw_text == "1096"
    assert len(fallback_fields[0].char_confidences) == 4

    # 2. TrOCR missing during force_handwriting crop -> falls back to PaddleOCR cleanly
    router_no_trocr = DualEngineRouter(
        paddle=_StubPaddleEngine(crop_result=("1096", 0.78)),
        trocr=_StubTrOCREngine(
            fail_with=OCREngineUnavailableError(
                "torch/transformers missing",
                missing_dependencies=["torch", "transformers"],
            )
        ),
        confidence_threshold=0.85,
    )
    crop_field = router_no_trocr.route_crop(
        _blank_image_array(),
        field_name="meter_reading",
        force_handwriting=True,
    )
    assert crop_field.raw_text == "1096"
    assert crop_field.engine == "paddleocr"
    assert crop_field.needs_review is True
    assert crop_field.is_low_confidence is True

    # 3. Both ML engines missing -> raises structured OCREngineUnavailableError
    router_none = DualEngineRouter(
        paddle=_StubPaddleEngine(fail_with=ImportError("No module named 'paddleocr'")),
        trocr=_StubTrOCREngine(
            fail_with=OCREngineUnavailableError(
                "torch/transformers missing",
                missing_dependencies=["torch", "transformers"],
            )
        ),
    )
    with pytest.raises(OCREngineUnavailableError) as exc_info:
        router_none.route_document(_blank_image_array())
    assert "paddleocr" in exc_info.value.missing_dependencies
    assert "torch" in exc_info.value.missing_dependencies


def test_extract_endpoint_returns_pending_review_for_handwriting_and_503_when_engines_missing():
    client = TestClient(app)

    # Case A: Mocked handwritten water bill -> 201, pending_review, requires_human_confirmation=True
    _, units_chars = build_trocr_char_confidences("28", [0.89, 0.71])
    bbox1 = BoundingBox(x_min=5, y_min=5, x_max=200, y_max=30)
    bbox2 = BoundingBox(x_min=5, y_min=35, x_max=200, y_max=60)
    bbox3 = BoundingBox(x_min=5, y_min=65, x_max=200, y_max=90)

    mock_router = DualEngineRouter(
        paddle=_StubPaddleEngine(
            tokens=[
                OCRToken(text="NWSDB ACCT NO 42/24/731/266/19", confidence=0.95, bounding_box=bbox1),
                OCRToken(text="Consump. M3 2?", confidence=0.55, bounding_box=bbox2),
                OCRToken(text="Charges This Month 3,193.73", confidence=0.94, bounding_box=bbox3),
            ]
        ),
        trocr=_StubTrOCREngine(result=("Consump. M3 28", 0.80, units_chars)),
        confidence_threshold=0.85,
    )

    app.dependency_overrides[get_ocr_router] = lambda: mock_router
    try:
        res = client.post(
            "/api/v1/ocr/extract",
            data={"bill_type": "water"},
            files={"file": ("handwritten_water.png", _sample_png_bytes(), "image/png")},
        )
        assert res.status_code == 201
        body = res.json()
        assert body["status"] == "pending_review"
        assert body["requires_human_confirmation"] is True
        assert body["document_type"] == "water_bill"
        assert "units_m3" in body["fields"]
        units_field = body["fields"]["units_m3"]
        assert units_field["normalized_value"] == 28.0
        assert units_field["is_handwritten"] is True
        assert units_field["engine"] == "trocr"
        assert units_field["needs_review"] is True
        assert len(units_field["char_confidences"]) == 2
        assert "units_m3" in body["low_confidence_fields"]
    finally:
        app.dependency_overrides.clear()

    # Case B: Both ML engines unavailable -> structured 503 diagnostic (no unhandled 500)
    unavailable_router = DualEngineRouter(
        paddle=_StubPaddleEngine(fail_with=ImportError("No module named 'paddleocr'")),
        trocr=_StubTrOCREngine(
            fail_with=OCREngineUnavailableError(
                "torch/transformers missing",
                missing_dependencies=["torch", "transformers"],
            )
        ),
    )
    app.dependency_overrides[get_ocr_router] = lambda: unavailable_router
    try:
        res_503 = client.post(
            "/api/v1/ocr/extract",
            data={"bill_type": "electricity"},
            files={"file": ("bill.png", _sample_png_bytes(), "image/png")},
        )
        assert res_503.status_code == 503
        detail = res_503.json()["detail"]
        assert detail["error"] == "ocr_engines_unavailable"
        assert "paddleocr" in detail["missing_dependencies"]
    finally:
        app.dependency_overrides.clear()
