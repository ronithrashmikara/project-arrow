"""OCR Engine Router coordinating PaddleOCR and TrOCR.

Routes detected text regions:
1. High-confidence printed text is handled by PaddleOCR.
2. Low-confidence or suspected handwritten regions are routed to TrOCR for refinement.
3. Missing heavy ML dependencies fail gracefully with structured diagnostics or
   cross-engine fallback rather than unhandled crashes.
4. Produces unified ExtractedField objects with confidence scores, char_confidences,
   and mandatory needs_review flags for handwritten / low-confidence fields.
"""

from importlib.util import find_spec
from typing import Any, Dict, List, Optional, Sequence, Tuple, Union
import numpy as np

try:
    import cv2
except ImportError:
    cv2 = None

try:
    from PIL import Image
except ImportError:
    Image = None

from app.config import settings
from app.engines.base_engine import OCREngineUnavailableError
from app.engines.paddle_engine import PaddleOCREngine, paddle_engine
from app.engines.trocr_engine import TrOCREngine, trocr_engine
from app.schemas.ocr import (
    BoundingBox,
    CharacterConfidence,
    ExtractedField,
    OCRToken,
)


def crop_bounding_box(
    image: np.ndarray,
    bbox: BoundingBox,
    padding: int = 4,
) -> np.ndarray:
    """Crop region from image with padding to avoid truncating stroke ascenders/descenders."""
    h, w = image.shape[:2]

    x1 = max(0, int(np.floor(bbox.x_min)) - padding)
    y1 = max(0, int(np.floor(bbox.y_min)) - padding)
    x2 = min(w, int(np.ceil(bbox.x_max)) + padding)
    y2 = min(h, int(np.ceil(bbox.y_max)) + padding)

    if x2 <= x1 or y2 <= y1:
        # Return a 10x10 empty fallback crop if coordinates are invalid
        return np.zeros((10, 10, 3 if len(image.shape) == 3 else 1), dtype=image.dtype)

    return image[y1:y2, x1:x2].copy()


def is_suspected_handwriting(
    token: OCRToken,
    confidence_threshold: float,
) -> bool:
    """Heuristic to determine if a detected text box is likely handwritten.

    Criteria:
    1. PaddleOCR confidence is below confidence_threshold.
    2. Empty recognition output on a detected box.
    3. Short digit/annotation tokens with borderline confidence (< 0.90).
    """
    if token.confidence < confidence_threshold:
        return True

    text = token.text.strip()
    if not text:
        return True

    # Short detections (handwritten meter digits / annotations) with borderline confidence
    if len(text) <= 3 and token.confidence < 0.90:
        return True

    return False


def build_char_confidences_from_token(
    text: str,
    base_confidence: float,
    threshold: float,
) -> List[CharacterConfidence]:
    """Generate per-character confidence scores for a token."""
    char_list: List[CharacterConfidence] = []
    for char in text:
        is_low = (base_confidence < threshold) or (
            char.isdigit() and base_confidence < settings.CONFIDENCE_THRESHOLD
        )
        char_list.append(
            CharacterConfidence(
                char=char,
                confidence=round(base_confidence, 4),
                is_low_confidence=is_low,
            )
        )
    return char_list


def _normalize_compare_text(text: str) -> str:
    return "".join(text.strip().lower().split())


def align_char_confidences_to_text(
    displayed_text: str,
    source_char_confidences: Sequence[CharacterConfidence],
    fallback_confidence: float,
    threshold: float,
) -> Tuple[List[CharacterConfidence], bool]:
    """Align per-character confidences to ``displayed_text`` preserving character positions.

    Returns ``(aligned_char_confidences, alignment_ambiguous)``.
    - If ``source_char_confidences`` is empty, builds token-level confidences for
      ``displayed_text`` with ``alignment_ambiguous = False``.
    - If ``source_char_confidences`` matches ``displayed_text`` 1-to-1, preserves
      every character's confidence and review flag.
    - If the texts agreed under whitespace/case normalization (e.g., Paddle ``'12 34'``
      vs TrOCR ``'1234'``), maps each non-whitespace confidence strictly to its exact
      non-whitespace position in ``displayed_text`` and inserts explicit entries at
      whitespace positions so indices match ``displayed_text[i]``.
    - If alignment is ambiguous or mismatched, never attaches an unaligned list;
      falls back to conservative token-level confidences (using the minimum score)
      and sets ``alignment_ambiguous = True`` so callers force ``needs_review = True``.
    """
    if not displayed_text:
        return [], bool(source_char_confidences)

    if not source_char_confidences:
        return (
            build_char_confidences_from_token(
                displayed_text, fallback_confidence, threshold
            ),
            False,
        )

    low_char_threshold = settings.LOW_CONFIDENCE_CHAR_THRESHOLD

    def _make_aligned(char: str, src: CharacterConfidence) -> CharacterConfidence:
        score = float(src.confidence)
        is_low = (
            bool(src.is_low_confidence)
            or (score < low_char_threshold)
            or (char.isdigit() and score < threshold)
        )
        return CharacterConfidence(
            char=char,
            confidence=round(score, 4),
            is_low_confidence=is_low,
        )

    # 1. Exact character-by-character match
    if len(source_char_confidences) == len(displayed_text) and all(
        src.char == ch for src, ch in zip(source_char_confidences, displayed_text)
    ):
        return (
            [
                _make_aligned(ch, src)
                for ch, src in zip(displayed_text, source_char_confidences)
            ],
            False,
        )

    # 2. Normalized agreement (ignoring whitespace and case) -> exact position mapping
    source_non_ws = [cc for cc in source_char_confidences if not cc.char.isspace()]
    displayed_non_ws = [ch for ch in displayed_text if not ch.isspace()]

    if len(source_non_ws) == len(displayed_non_ws) and all(
        src.char.lower() == disp.lower()
        for src, disp in zip(source_non_ws, displayed_non_ws)
    ):
        aligned: List[CharacterConfidence] = []
        src_idx = 0
        ws_conf = round(float(fallback_confidence), 4)
        ws_low = float(fallback_confidence) < low_char_threshold
        for ch in displayed_text:
            if ch.isspace():
                aligned.append(
                    CharacterConfidence(
                        char=ch,
                        confidence=ws_conf,
                        is_low_confidence=ws_low,
                    )
                )
            else:
                aligned.append(_make_aligned(ch, source_non_ws[src_idx]))
                src_idx += 1
        return aligned, False

    # 3. Ambiguous/mismatched alignment -> conservative fallback + force needs_review
    conservative_conf = min(
        [float(fallback_confidence), *(float(c.confidence) for c in source_char_confidences)]
    )
    return (
        build_char_confidences_from_token(displayed_text, conservative_conf, threshold),
        True,
    )


class DualEngineRouter:
    """Orchestrates PaddleOCR for layout/printed text and TrOCR for handwriting."""

    def __init__(
        self,
        paddle: PaddleOCREngine = None,
        trocr: TrOCREngine = None,
        confidence_threshold: float = None,
    ):
        self.paddle = paddle or paddle_engine
        self.trocr = trocr or trocr_engine
        self.confidence_threshold = (
            confidence_threshold
            if confidence_threshold is not None
            else settings.CONFIDENCE_THRESHOLD
        )

    def get_engine_diagnostics(self) -> Dict[str, Any]:
        """Inspect ML engine availability without triggering heavyweight weight loads."""
        paddle_installed = find_spec("paddleocr") is not None
        torch_installed = find_spec("torch") is not None
        transformers_installed = find_spec("transformers") is not None
        return {
            "paddleocr": {
                "installed": paddle_installed,
                "loaded": getattr(self.paddle, "is_loaded", False),
            },
            "trocr": {
                "installed": torch_installed and transformers_installed,
                "loaded": getattr(self.trocr, "is_loaded", False),
            },
        }

    def route_document(
        self,
        image: np.ndarray,
        field_labels: Optional[Dict[int, str]] = None,
    ) -> List[ExtractedField]:
        """Perform dual-engine OCR across the full document image.

        1. PaddleOCR detects all text boxes and extracts initial predictions.
        2. If PaddleOCR is unavailable, falls back to whole-image TrOCR handwriting
           inference; if both engines are unavailable, raises OCREngineUnavailableError.
        3. Regions with low confidence or suspected handwriting are cropped and
           re-evaluated with TrOCR.
        4. Returns unified ExtractedField objects with confidence, char_confidences,
           is_handwritten, and needs_review flags.
        """
        # Step 1: Detect and recognize with PaddleOCR (with graceful fallback to TrOCR)
        try:
            tokens = self.paddle.detect_and_recognize(image)
        except (ImportError, OCREngineUnavailableError) as paddle_err:
            # PaddleOCR unavailable -> fall back to TrOCR whole-image recognition
            try:
                t_text, t_conf, t_chars = self.trocr.recognize_crop(image)
            except (ImportError, OCREngineUnavailableError) as trocr_err:
                raise OCREngineUnavailableError(
                    "Neither PaddleOCR nor TrOCR ML dependencies are installed. "
                    "Install paddleocr or torch+transformers to run live OCR inference.",
                    missing_dependencies=["paddleocr", "torch", "transformers"],
                ) from (trocr_err or paddle_err)

            if not t_text:
                return []

            has_uncertain_char = any(cc.is_low_confidence for cc in t_chars)
            is_low = t_conf < self.confidence_threshold
            return [
                ExtractedField(
                    field_name=(field_labels.get(0) if field_labels else "field_1"),
                    raw_text=t_text,
                    normalized_value=None,
                    confidence=round(t_conf, 4),
                    is_low_confidence=is_low,
                    needs_review=True,  # Fallback handwriting always requires human review
                    is_handwritten=True,
                    engine="trocr",
                    char_confidences=t_chars
                    or build_char_confidences_from_token(
                        t_text, t_conf, self.confidence_threshold
                    ),
                )
            ]

        extracted_fields: List[ExtractedField] = []

        for idx, token in enumerate(tokens):
            field_name = (
                field_labels.get(idx)
                if field_labels and idx in field_labels
                else f"field_{idx + 1}"
            )

            # Step 2: Route evaluation
            needs_trocr_refinement = is_suspected_handwriting(
                token, self.confidence_threshold
            )
            alignment_ambiguous = False

            if needs_trocr_refinement and token.bounding_box is not None:
                crop = crop_bounding_box(image, token.bounding_box)
                try:
                    trocr_text, trocr_conf, trocr_chars = self.trocr.recognize_crop(crop)
                except Exception:
                    # If TrOCR inference fails or model is unavailable, fall back cleanly to PaddleOCR
                    trocr_text, trocr_conf, trocr_chars = "", 0.0, []

                agreed = bool(
                    trocr_text
                    and token.text
                    and _normalize_compare_text(trocr_text)
                    == _normalize_compare_text(token.text)
                )

                # Ensemble decision logic
                if agreed:
                    chosen_text = token.text
                    chosen_conf = min(1.0, max(token.confidence, trocr_conf) + 0.05)
                    chosen_engine = "ensemble"
                    is_handwritten = token.confidence < 0.75
                    char_confs, alignment_ambiguous = align_char_confidences_to_text(
                        displayed_text=chosen_text,
                        source_char_confidences=trocr_chars,
                        fallback_confidence=chosen_conf,
                        threshold=self.confidence_threshold,
                    )
                elif trocr_text and (
                    trocr_conf > token.confidence or token.confidence < 0.60
                ):
                    chosen_text = trocr_text
                    chosen_conf = trocr_conf
                    chosen_engine = "trocr"
                    is_handwritten = True
                    char_confs = trocr_chars or build_char_confidences_from_token(
                        chosen_text, chosen_conf, self.confidence_threshold
                    )
                else:
                    chosen_text = token.text
                    chosen_conf = token.confidence
                    chosen_engine = "paddleocr"
                    is_handwritten = False
                    char_confs = build_char_confidences_from_token(
                        chosen_text, chosen_conf, self.confidence_threshold
                    )
            else:
                # High-confidence printed text from PaddleOCR
                chosen_text = token.text
                chosen_conf = token.confidence
                chosen_engine = "paddleocr"
                is_handwritten = False
                char_confs = build_char_confidences_from_token(
                    chosen_text, chosen_conf, self.confidence_threshold
                )

            has_uncertain_char = any(cc.is_low_confidence for cc in char_confs)
            is_low = chosen_conf < self.confidence_threshold
            needs_review = (
                is_low or is_handwritten or has_uncertain_char or alignment_ambiguous
            )

            field = ExtractedField(
                field_name=field_name,
                raw_text=chosen_text,
                normalized_value=None,  # Downstream parser populates normalized value
                confidence=round(chosen_conf, 4),
                is_low_confidence=is_low,
                needs_review=needs_review,
                is_handwritten=is_handwritten,
                engine=chosen_engine,
                bounding_box=token.bounding_box,
                char_confidences=char_confs,
            )
            extracted_fields.append(field)

        return extracted_fields

    def route_crop(
        self,
        crop_image: Union[np.ndarray, "Image.Image"],
        field_name: str = "cropped_field",
        force_handwriting: bool = False,
    ) -> ExtractedField:
        """Route a single isolated image crop (e.g. handwritten meter reading or slip).

        Args:
            crop_image: OpenCV BGR array or PIL Image.
            field_name: Semantic name for the field.
            force_handwriting: If True, prioritize TrOCR directly.

        Returns:
            ExtractedField instance with confidence, char_confidences, and needs_review set.
        """
        if force_handwriting:
            try:
                text, conf, chars = self.trocr.recognize_crop(crop_image)
                char_confs = chars or build_char_confidences_from_token(
                    text, conf, self.confidence_threshold
                )
                is_low = conf < self.confidence_threshold
                return ExtractedField(
                    field_name=field_name,
                    raw_text=text,
                    confidence=round(conf, 4),
                    is_low_confidence=is_low,
                    needs_review=True,  # Handwritten crops always flagged for review
                    is_handwritten=True,
                    engine="trocr",
                    char_confidences=char_confs,
                )
            except (ImportError, OCREngineUnavailableError) as trocr_err:
                try:
                    p_text, p_conf = self.paddle.recognize_crop(crop_image)
                except (ImportError, OCREngineUnavailableError) as paddle_err:
                    raise OCREngineUnavailableError(
                        "Neither TrOCR nor PaddleOCR ML dependencies are installed.",
                        missing_dependencies=["torch", "transformers", "paddleocr"],
                    ) from (paddle_err or trocr_err)

                is_low = p_conf < self.confidence_threshold
                return ExtractedField(
                    field_name=field_name,
                    raw_text=p_text,
                    confidence=round(p_conf, 4),
                    is_low_confidence=is_low,
                    needs_review=True,
                    is_handwritten=True,
                    engine="paddleocr",
                    char_confidences=build_char_confidences_from_token(
                        p_text, p_conf, self.confidence_threshold
                    ),
                )

        # Attempt PaddleOCR first, falling back cleanly to TrOCR if PaddleOCR is unavailable
        try:
            p_text, p_conf = self.paddle.recognize_crop(crop_image)
        except (ImportError, OCREngineUnavailableError) as paddle_err:
            try:
                t_text, t_conf, t_chars = self.trocr.recognize_crop(crop_image)
            except (ImportError, OCREngineUnavailableError) as trocr_err:
                raise OCREngineUnavailableError(
                    "Neither PaddleOCR nor TrOCR ML dependencies are installed.",
                    missing_dependencies=["paddleocr", "torch", "transformers"],
                ) from (trocr_err or paddle_err)

            char_confs = t_chars or build_char_confidences_from_token(
                t_text, t_conf, self.confidence_threshold
            )
            is_low = t_conf < self.confidence_threshold
            return ExtractedField(
                field_name=field_name,
                raw_text=t_text,
                confidence=round(t_conf, 4),
                is_low_confidence=is_low,
                needs_review=True,
                is_handwritten=True,
                engine="trocr",
                char_confidences=char_confs,
            )

        if p_conf < self.confidence_threshold or not p_text:
            try:
                t_text, t_conf, t_chars = self.trocr.recognize_crop(crop_image)
            except Exception:
                t_text, t_conf, t_chars = "", 0.0, []

            if t_text and p_text and _normalize_compare_text(t_text) == _normalize_compare_text(p_text):
                boosted = min(1.0, max(p_conf, t_conf) + 0.05)
                char_confs, alignment_ambiguous = align_char_confidences_to_text(
                    displayed_text=p_text,
                    source_char_confidences=t_chars,
                    fallback_confidence=boosted,
                    threshold=self.confidence_threshold,
                )
                is_low = boosted < self.confidence_threshold
                is_hw = p_conf < 0.75
                has_uncertain_char = any(c.is_low_confidence for c in char_confs)
                return ExtractedField(
                    field_name=field_name,
                    raw_text=p_text,
                    confidence=round(boosted, 4),
                    is_low_confidence=is_low,
                    needs_review=is_low or is_hw or has_uncertain_char or alignment_ambiguous,
                    is_handwritten=is_hw,
                    engine="ensemble",
                    char_confidences=char_confs,
                )

            if t_text and (t_conf > p_conf or p_conf < 0.60):
                char_confs = t_chars or build_char_confidences_from_token(
                    t_text, t_conf, self.confidence_threshold
                )
                is_low = t_conf < self.confidence_threshold
                return ExtractedField(
                    field_name=field_name,
                    raw_text=t_text,
                    confidence=round(t_conf, 4),
                    is_low_confidence=is_low,
                    needs_review=True,
                    is_handwritten=True,
                    engine="trocr",
                    char_confidences=char_confs,
                )

        char_confs = build_char_confidences_from_token(
            p_text, p_conf, self.confidence_threshold
        )
        is_low = p_conf < self.confidence_threshold
        return ExtractedField(
            field_name=field_name,
            raw_text=p_text,
            confidence=round(p_conf, 4),
            is_low_confidence=is_low,
            needs_review=is_low or any(c.is_low_confidence for c in char_confs),
            is_handwritten=False,
            engine="paddleocr",
            char_confidences=char_confs,
        )


# Global singleton router instance
ocr_router = DualEngineRouter()
