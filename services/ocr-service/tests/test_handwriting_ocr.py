"""Unit and TestClient tests for Deliverable #1: Handwriting OCR (TrOCR + Ensemble fallback)."""

import io
from typing import List, Tuple
import numpy as np
from PIL import Image
import pytest
from fastapi.testclient import TestClient

from app.api.deps import get_ocr_router
from app.engines.base_engine import OCREngineUnavailableError
from app.engines.router import DualEngineRouter, align_char_confidences_to_text
from app.engines.trocr_engine import (
    TrOCREngine,
    align_trocr_token_spans,
    build_trocr_char_confidences,
)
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

    # Explicit multi-character token spans map each token's score to its exact characters
    _, span_chars = build_trocr_char_confidences(
        decoded_text="9987",
        token_confidences=[0.95, 0.58],
        low_char_threshold=0.75,
        digit_threshold=0.85,
        token_spans=[("99", 0.95), ("87", 0.58)],
    )
    assert [c.char for c in span_chars] == ["9", "9", "8", "7"]
    assert span_chars[0].is_low_confidence is False
    assert span_chars[1].is_low_confidence is False
    assert span_chars[2].is_low_confidence is True
    assert span_chars[3].is_low_confidence is True

    # Without span boundaries, mismatched lengths never guess positions proportionally
    _, conservative_chars = build_trocr_char_confidences(
        decoded_text="9987",
        token_confidences=[0.95, 0.58],
        low_char_threshold=0.75,
        digit_threshold=0.85,
    )
    assert all(c.confidence == 0.58 and c.is_low_confidence for c in conservative_chars)


def test_trocr_uneven_token_spans_with_eos_flags_exact_digit():
    """Regression: tokens [123, 4, EOS] with scores [0.99, 0.35, 0.99] must flag '4' at 0.35, not '3'."""
    BOS_ID = 0
    PAD_ID = 1
    EOS_ID = 2
    TOK_123 = 3
    TOK_4 = 4
    vocab = {
        BOS_ID: "",
        PAD_ID: "",
        EOS_ID: "",
        TOK_123: "123",
        TOK_4: "4",
    }

    def decode_ids(ids: List[int]) -> str:
        return "".join(vocab.get(i, "") for i in ids if i not in {BOS_ID, PAD_ID, EOS_ID})

    # 1. Direct span alignment check
    decoded, seq_conf, chars = align_trocr_token_spans(
        token_ids=[TOK_123, TOK_4, EOS_ID],
        token_scores=[0.99, 0.35, 0.99],
        decode_fn=decode_ids,
        special_token_ids={BOS_ID, PAD_ID, EOS_ID},
        eos_token_ids={EOS_ID},
        low_char_threshold=0.75,
        digit_threshold=0.85,
    )

    assert decoded == "1234"
    assert seq_conf == 0.67  # Mean of [0.99, 0.35]; EOS score (0.99) excluded
    assert [(c.char, c.confidence, c.is_low_confidence) for c in chars] == [
        ("1", 0.99, False),
        ("2", 0.99, False),
        ("3", 0.99, False),
        ("4", 0.35, True),
    ]
    assert chars[2].char == "3" and chars[2].is_low_confidence is False
    assert chars[3].char == "4" and chars[3].confidence == 0.35 and chars[3].is_low_confidence is True

    # 2. End-to-end TrOCREngine.recognize_crop with simulated HF generate() outputs
    def _logits_for_prob(vocab_size: int, target_id: int, target_prob: float) -> np.ndarray:
        """Construct logits whose softmax gives exact ``target_prob`` on ``target_id``."""
        other_prob = (1.0 - target_prob) / (vocab_size - 1)
        probs = np.full((1, vocab_size), other_prob, dtype=np.float64)
        probs[0, target_id] = target_prob
        return np.log(probs)

    class _FakePixelInputs:
        def __init__(self):
            self.pixel_values = self

        def to(self, device):
            return self

    class _FakeTokenizer:
        bos_token_id = BOS_ID
        pad_token_id = PAD_ID
        eos_token_id = EOS_ID
        all_special_ids = [BOS_ID, PAD_ID, EOS_ID]

        def decode(self, ids, skip_special_tokens=True):
            return decode_ids(list(ids))

    class _FakeProcessor:
        tokenizer = _FakeTokenizer()

        def __call__(self, images=None, return_tensors="pt"):
            return _FakePixelInputs()

        def batch_decode(self, sequences, skip_special_tokens=True):
            return [decode_ids(list(seq)) for seq in sequences]

    class _FakeGenerateOutput:
        def __init__(self):
            # HF VisionEncoderDecoderModel prepends BOS before generated tokens [123, 4, EOS, PAD]
            self.sequences = [[BOS_ID, TOK_123, TOK_4, EOS_ID, PAD_ID]]
            self.scores = (
                _logits_for_prob(6, TOK_123, 0.99),
                _logits_for_prob(6, TOK_4, 0.35),
                _logits_for_prob(6, EOS_ID, 0.99),
                _logits_for_prob(6, PAD_ID, 0.99),
            )

    class _FakeModel:
        device = "cpu"

        class config:
            bos_token_id = BOS_ID
            pad_token_id = PAD_ID
            eos_token_id = EOS_ID
            decoder_start_token_id = BOS_ID

        def generate(self, pixel_values, **kwargs):
            return _FakeGenerateOutput()

    class _NoGradCtx:
        def __enter__(self):
            return None

        def __exit__(self, exc_type, exc, tb):
            return False

    class _FakeTorch:
        class Tensor:
            pass

        def no_grad(self):
            return _NoGradCtx()

    engine = TrOCREngine()
    engine._processor = _FakeProcessor()
    engine._model = _FakeModel()
    engine._torch = _FakeTorch()

    crop_text, crop_conf, crop_chars = engine.recognize_crop(_blank_image_array())
    assert crop_text == "1234"
    assert crop_conf == 0.67
    assert [(c.char, c.confidence, c.is_low_confidence) for c in crop_chars] == [
        ("1", 0.99, False),
        ("2", 0.99, False),
        ("3", 0.99, False),
        ("4", 0.35, True),
    ]

    # Routing this crop must flag needs_review=True
    router = DualEngineRouter(
        paddle=_StubPaddleEngine(crop_result=("1234", 0.80)),
        trocr=engine,
        confidence_threshold=0.85,
    )
    routed = router.route_crop(_blank_image_array(), field_name="meter_reading")
    assert routed.needs_review is True
    assert routed.char_confidences[2].char == "3"
    assert routed.char_confidences[2].is_low_confidence is False
    assert routed.char_confidences[3].char == "4"
    assert routed.char_confidences[3].confidence == 0.35
    assert routed.char_confidences[3].is_low_confidence is True


def test_router_normalized_agreement_preserves_char_positions_in_both_paths():
    """Regression: Paddle '12 34' vs TrOCR '1234' with '4' at 0.35 aligns positions in route_document & route_crop."""
    _, trocr_chars = build_trocr_char_confidences(
        decoded_text="1234",
        token_confidences=[0.99, 0.35],
        low_char_threshold=0.75,
        digit_threshold=0.85,
        token_spans=[("123", 0.99), ("4", 0.35)],
    )
    bbox = BoundingBox(x_min=10, y_min=10, x_max=150, y_max=40)

    # Paddle confidence 0.80 (<0.85 triggers TrOCR, >=0.75 so is_handwritten=False)
    # TrOCR confidence 0.84 -> boosted ensemble confidence = 0.89 (>=0.85 so is_low_confidence=False)
    # Thus needs_review MUST be driven by the aligned low-confidence digit '4' at index 4.
    router = DualEngineRouter(
        paddle=_StubPaddleEngine(
            tokens=[OCRToken(text="12 34", confidence=0.80, bounding_box=bbox)],
            crop_result=("12 34", 0.80),
        ),
        trocr=_StubTrOCREngine(result=("1234", 0.84, trocr_chars)),
        confidence_threshold=0.85,
    )

    # Path 1: route_document normalized agreement
    doc_fields = router.route_document(_blank_image_array())
    assert len(doc_fields) == 1
    doc_field = doc_fields[0]
    assert doc_field.engine == "ensemble"
    assert doc_field.raw_text == "12 34"
    assert doc_field.is_low_confidence is False
    assert doc_field.is_handwritten is False
    assert doc_field.needs_review is True
    assert len(doc_field.char_confidences) == len("12 34")
    assert [c.char for c in doc_field.char_confidences] == ["1", "2", " ", "3", "4"]
    assert doc_field.char_confidences[3].char == "3"
    assert doc_field.char_confidences[3].confidence == 0.99
    assert doc_field.char_confidences[3].is_low_confidence is False
    assert doc_field.char_confidences[4].char == "4"
    assert doc_field.char_confidences[4].confidence == 0.35
    assert doc_field.char_confidences[4].is_low_confidence is True
    assert [c.char for c in doc_field.char_confidences if c.is_low_confidence] == ["4"]

    # Path 2: route_crop normalized agreement
    crop_field = router.route_crop(_blank_image_array(), field_name="units_kwh")
    assert crop_field.engine == "ensemble"
    assert crop_field.raw_text == "12 34"
    assert crop_field.is_low_confidence is False
    assert crop_field.is_handwritten is False
    assert crop_field.needs_review is True
    assert len(crop_field.char_confidences) == len("12 34")
    assert [c.char for c in crop_field.char_confidences] == ["1", "2", " ", "3", "4"]
    assert crop_field.char_confidences[3].char == "3"
    assert crop_field.char_confidences[3].confidence == 0.99
    assert crop_field.char_confidences[3].is_low_confidence is False
    assert crop_field.char_confidences[4].char == "4"
    assert crop_field.char_confidences[4].confidence == 0.35
    assert crop_field.char_confidences[4].is_low_confidence is True
    assert [c.char for c in crop_field.char_confidences if c.is_low_confidence] == ["4"]


def test_router_normalized_agreement_forces_review_when_char_alignment_ambiguous():
    """If TrOCR char_confidences cannot be aligned 1-to-1 with displayed text, force needs_review=True."""
    bbox = BoundingBox(x_min=10, y_min=10, x_max=150, y_max=40)
    mismatched_chars = [
        CharacterConfidence(char="1", confidence=0.98, is_low_confidence=False),
        CharacterConfidence(char="2", confidence=0.98, is_low_confidence=False),
    ]

    aligned, ambiguous = align_char_confidences_to_text(
        displayed_text="12 34",
        source_char_confidences=mismatched_chars,
        fallback_confidence=0.89,
        threshold=0.85,
    )
    assert ambiguous is True
    assert [c.char for c in aligned] == ["1", "2", " ", "3", "4"]

    router = DualEngineRouter(
        paddle=_StubPaddleEngine(
            tokens=[OCRToken(text="12 34", confidence=0.80, bounding_box=bbox)],
            crop_result=("12 34", 0.80),
        ),
        trocr=_StubTrOCREngine(result=("1234", 0.84, mismatched_chars)),
        confidence_threshold=0.85,
    )

    doc_field = router.route_document(_blank_image_array())[0]
    assert doc_field.engine == "ensemble"
    assert len(doc_field.char_confidences) == len("12 34")
    assert doc_field.needs_review is True

    crop_field = router.route_crop(_blank_image_array(), field_name="units_kwh")
    assert crop_field.engine == "ensemble"
    assert len(crop_field.char_confidences) == len("12 34")
    assert crop_field.needs_review is True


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
