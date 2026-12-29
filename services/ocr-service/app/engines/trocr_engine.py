"""TrOCR engine wrapper for handwritten text and digit recognition.

Loads microsoft/trocr-base-handwritten using Hugging Face Transformers.
Weights are loaded lazily on first inference request to keep microservice
startup instantaneous.
"""

from typing import Any, Callable, Iterable, List, Optional, Sequence, Set, Tuple, Union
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
from app.engines.base_engine import BaseOCREngine, OCREngineUnavailableError
from app.schemas.ocr import CharacterConfidence


def _add_token_ids(target: Set[int], value: Any) -> None:
    """Collect single int or iterable of int token IDs into ``target``."""
    if value is None or isinstance(value, bool):
        return
    if isinstance(value, (int, np.integer)):
        target.add(int(value))
        return
    if isinstance(value, Iterable) and not isinstance(value, (str, bytes)):
        for item in value:
            if isinstance(item, (int, np.integer)) and not isinstance(item, bool):
                target.add(int(item))


def _collect_special_token_ids(processor: Any, model: Any) -> Tuple[Set[int], Set[int]]:
    """Extract configured special token IDs and EOS token IDs from tokenizer and model."""
    special_ids: Set[int] = set()
    eos_ids: Set[int] = set()

    tokenizer = getattr(processor, "tokenizer", processor)
    if tokenizer is not None:
        _add_token_ids(special_ids, getattr(tokenizer, "all_special_ids", None))
        for attr in (
            "bos_token_id",
            "eos_token_id",
            "pad_token_id",
            "sep_token_id",
            "cls_token_id",
            "mask_token_id",
        ):
            _add_token_ids(special_ids, getattr(tokenizer, attr, None))
        _add_token_ids(eos_ids, getattr(tokenizer, "eos_token_id", None))

    for cfg in (
        getattr(model, "config", None),
        getattr(model, "generation_config", None),
    ):
        if cfg is None:
            continue
        for attr in (
            "bos_token_id",
            "eos_token_id",
            "pad_token_id",
            "decoder_start_token_id",
        ):
            _add_token_ids(special_ids, getattr(cfg, attr, None))
        _add_token_ids(eos_ids, getattr(cfg, "eos_token_id", None))

    special_ids |= eos_ids
    return special_ids, eos_ids


def _sequence_row_to_ints(sequences: Any) -> List[int]:
    """Extract the first sequence row from a tensor/ndarray/nested list as Python ints."""
    row = sequences[0]
    if hasattr(row, "tolist"):
        row = row.tolist()
    return [int(tok) for tok in row]


def _score_tensor_selected_prob(score_tensor: Any, token_id: int, torch_module: Any) -> float:
    """Compute softmax probability of the selected ``token_id`` for one generation step."""
    if torch_module is not None and isinstance(score_tensor, torch_module.Tensor):
        probs = torch_module.softmax(score_tensor, dim=-1)
        if probs.ndim > 1:
            probs = probs[0]
        vocab_size = int(probs.shape[-1])
        if 0 <= token_id < vocab_size:
            return float(probs[token_id].item())
        return float(torch_module.max(probs).item())

    arr = np.asarray(score_tensor, dtype=np.float64)
    if arr.ndim > 1:
        arr = arr[0]
    shifted = arr - np.max(arr)
    exp_vals = np.exp(shifted)
    probs = exp_vals / np.sum(exp_vals)
    if 0 <= token_id < probs.shape[-1]:
        return float(probs[token_id])
    return float(np.max(probs))


def _extract_aligned_step_tokens_and_probs(
    generated_ids: Any,
    scores: Optional[Sequence[Any]],
    torch_module: Any,
) -> Tuple[List[int], List[float]]:
    """Align selected generated token IDs 1-to-1 with generation step scores.

    In Hugging Face ``model.generate(..., output_scores=True)``, ``sequences[0]``
    typically includes a leading ``decoder_start_token_id`` (prompt prefix) before
    the ``len(scores)`` generated steps. Slicing the trailing ``len(scores)`` IDs
    aligns each generated token ID directly with its exact step score tensor.
    """
    seq_ids = _sequence_row_to_ints(generated_ids)
    if not scores:
        return [], []

    num_steps = len(scores)
    if len(seq_ids) >= num_steps:
        step_token_ids = seq_ids[-num_steps:]
        step_scores = list(scores)
    else:
        step_token_ids = seq_ids
        step_scores = list(scores)[: len(seq_ids)]

    step_probs = [
        _score_tensor_selected_prob(score_tensor, tok_id, torch_module)
        for tok_id, score_tensor in zip(step_token_ids, step_scores)
    ]
    return step_token_ids, step_probs


def _build_char_confidence_items(
    char_score_pairs: Sequence[Tuple[str, float]],
    low_threshold: float,
    strict_digit_threshold: float,
) -> List[CharacterConfidence]:
    """Build ``CharacterConfidence`` objects from aligned ``(char, score)`` pairs."""
    items: List[CharacterConfidence] = []
    for char, score in char_score_pairs:
        score_val = float(score)
        is_low = (score_val < low_threshold) or (
            char.isdigit() and score_val < strict_digit_threshold
        )
        items.append(
            CharacterConfidence(
                char=char,
                confidence=round(score_val, 4),
                is_low_confidence=is_low,
            )
        )
    return items


def _strip_char_score_pairs(
    char_score_pairs: Sequence[Tuple[str, float]],
) -> List[Tuple[str, float]]:
    """Trim leading and trailing whitespace while keeping char/score indices aligned."""
    start = 0
    end = len(char_score_pairs)
    while start < end and char_score_pairs[start][0].isspace():
        start += 1
    while end > start and char_score_pairs[end - 1][0].isspace():
        end -= 1
    return list(char_score_pairs[start:end])


def align_trocr_token_spans(
    token_ids: Sequence[int],
    token_scores: Sequence[float],
    decode_fn: Callable[[List[int]], str],
    special_token_ids: Optional[Set[int]] = None,
    eos_token_ids: Optional[Set[int]] = None,
    low_char_threshold: Optional[float] = None,
    digit_threshold: Optional[float] = None,
) -> Tuple[str, float, List[CharacterConfidence]]:
    """Align token IDs, generation scores, special-token filtering, and decoded spans.

    1. Pairs each selected token ID 1-to-1 with its step score.
    2. Stops at the first EOS token and strips all special tokens (EOS/BOS/PAD/tokenizer
       specials) from BOTH token IDs and scores together.
    3. Decodes each remaining token to its actual character span via cumulative prefix
       decoding so multi-character tokens map their score strictly to the exact
       characters they produced (never distributing evenly by total text length).
    """
    if len(token_ids) != len(token_scores):
        raise ValueError(
            f"token_ids ({len(token_ids)}) and token_scores ({len(token_scores)}) must align 1-to-1."
        )

    low_threshold = (
        low_char_threshold
        if low_char_threshold is not None
        else settings.LOW_CONFIDENCE_CHAR_THRESHOLD
    )
    strict_digit_threshold = (
        digit_threshold if digit_threshold is not None else settings.CONFIDENCE_THRESHOLD
    )

    eos_ids: Set[int] = {int(tid) for tid in (eos_token_ids or ())}
    specials: Set[int] = {int(tid) for tid in (special_token_ids or ())} | eos_ids

    kept_pairs: List[Tuple[int, float]] = []
    for tok_id, score in zip(token_ids, token_scores):
        tid = int(tok_id)
        if tid in eos_ids:
            break
        if tid in specials:
            continue
        kept_pairs.append((tid, float(score)))

    if not kept_pairs:
        return "", 0.0, []

    kept_ids = [tid for tid, _ in kept_pairs]
    kept_scores = [score for _, score in kept_pairs]

    char_score_pairs: List[Tuple[str, float]] = []
    contributing_scores: List[float] = []
    prev_decoded = ""

    for idx in range(len(kept_ids)):
        curr_decoded = decode_fn(kept_ids[: idx + 1])
        score = kept_scores[idx]

        if curr_decoded.startswith(prev_decoded):
            delta = curr_decoded[len(prev_decoded) :]
            if delta:
                contributing_scores.append(score)
                for ch in delta:
                    char_score_pairs.append((ch, score))
        else:
            # Rare subword normalization / multi-byte UTF-8 boundary rewrite:
            # preserve the unchanged prefix and score newly rewritten chars conservatively.
            common_len = 0
            limit = min(len(prev_decoded), len(curr_decoded))
            while common_len < limit and prev_decoded[common_len] == curr_decoded[common_len]:
                common_len += 1
            replaced = char_score_pairs[common_len:]
            char_score_pairs = char_score_pairs[:common_len]
            effective_score = (
                min([score, *(s for _, s in replaced)]) if replaced else score
            )
            contributing_scores.append(score)
            for ch in curr_decoded[common_len:]:
                char_score_pairs.append((ch, effective_score))

        prev_decoded = curr_decoded

    trimmed_pairs = _strip_char_score_pairs(char_score_pairs)
    decoded_text = "".join(ch for ch, _ in trimmed_pairs)
    if not decoded_text:
        return "", 0.0, []

    effective_seq_scores = contributing_scores or kept_scores
    sequence_confidence = round(float(np.mean(effective_seq_scores)), 4)
    char_confidences = _build_char_confidence_items(
        trimmed_pairs,
        low_threshold=low_threshold,
        strict_digit_threshold=strict_digit_threshold,
    )
    return decoded_text, sequence_confidence, char_confidences


def build_trocr_char_confidences(
    decoded_text: str,
    token_confidences: Sequence[float],
    low_char_threshold: Optional[float] = None,
    digit_threshold: Optional[float] = None,
    token_spans: Optional[Sequence[Tuple[str, float]]] = None,
) -> Tuple[float, List[CharacterConfidence]]:
    """Map TrOCR token probabilities onto per-character confidence items.

    When ``token_spans`` (exact ``(decoded_token_text, token_score)`` pairs) are
    provided, each token's score is applied strictly to its actual decoded span.
    When raw ``token_confidences`` are passed without span boundaries:
    - If ``len(token_confidences) == len(decoded_text)``, maps 1-to-1 per character.
    - If lengths differ, never guesses character boundaries by proportional division;
      conservatively applies ``min(token_confidences)`` so low-confidence tokens
      always trigger review rather than flagging the wrong digit.
    """
    low_threshold = (
        low_char_threshold
        if low_char_threshold is not None
        else settings.LOW_CONFIDENCE_CHAR_THRESHOLD
    )
    strict_digit_threshold = (
        digit_threshold if digit_threshold is not None else settings.CONFIDENCE_THRESHOLD
    )

    if token_spans is not None:
        raw_pairs: List[Tuple[str, float]] = []
        span_scores: List[float] = []
        for span_text, span_score in token_spans:
            if not span_text:
                continue
            score_val = float(span_score)
            span_scores.append(score_val)
            for ch in span_text:
                raw_pairs.append((ch, score_val))

        trimmed_pairs = _strip_char_score_pairs(raw_pairs)
        if not trimmed_pairs:
            seq_conf = round(float(np.mean(span_scores)), 4) if span_scores else 0.0
            return seq_conf, []

        seq_conf = round(float(np.mean(span_scores)), 4)
        char_confidences = _build_char_confidence_items(
            trimmed_pairs,
            low_threshold=low_threshold,
            strict_digit_threshold=strict_digit_threshold,
        )
        return seq_conf, char_confidences

    if token_confidences:
        sequence_confidence = float(np.mean(token_confidences))
    else:
        sequence_confidence = 0.5  # Neutral default if no generation steps occurred

    if not decoded_text:
        return round(sequence_confidence, 4), []

    text_len = len(decoded_text)
    if not token_confidences:
        char_scores = [sequence_confidence] * text_len
    elif len(token_confidences) == text_len:
        char_scores = [float(s) for s in token_confidences]
    else:
        # Without exact token span boundaries, never distribute scores proportionally
        # across total text length (which can shift a low score onto the wrong digit).
        # Conservatively apply the minimum token score so human review is guaranteed.
        conservative_score = float(min(token_confidences))
        char_scores = [conservative_score] * text_len

    char_confidences = _build_char_confidence_items(
        list(zip(decoded_text, char_scores)),
        low_threshold=low_threshold,
        strict_digit_threshold=strict_digit_threshold,
    )
    return round(sequence_confidence, 4), char_confidences


class TrOCREngine(BaseOCREngine):
    """Hugging Face VisionEncoderDecoder wrapper for TrOCR handwriting recognition."""

    def __init__(
        self,
        model_name: str = None,
        device: str = None,
    ):
        self.model_name = model_name or settings.TROCR_MODEL_NAME
        self.device = device or settings.DEVICE
        self._processor: Optional[Any] = None
        self._model: Optional[Any] = None
        self._torch: Optional[Any] = None

    # ------------------------------------------------------------------
    # BaseOCREngine contract
    # ------------------------------------------------------------------

    @property
    def engine_name(self) -> str:
        return "trocr"

    @property
    def is_loaded(self) -> bool:
        return self._model is not None and self._processor is not None

    def _load_model(self) -> None:
        """Lazy-load TrOCR processor and model weights on demand."""
        if self._model is None or self._processor is None:
            try:
                import torch
                from transformers import TrOCRProcessor, VisionEncoderDecoderModel
            except ImportError as err:
                raise OCREngineUnavailableError(
                    "torch and transformers are required to run TrOCR handwriting inference. "
                    "Install ML requirements or mock the OCR engine in lightweight environments.",
                    missing_dependencies=["torch", "transformers"],
                ) from err

            self._torch = torch
            self._processor = TrOCRProcessor.from_pretrained(self.model_name)
            self._model = VisionEncoderDecoderModel.from_pretrained(self.model_name)

            # Route to target compute device (CPU or GPU)
            if self.device == "cuda" and torch.cuda.is_available():
                self._model.to("cuda")
            else:
                self._model.to("cpu")

            self._model.eval()

    def recognize_crop(
        self,
        crop_image: Union[np.ndarray, "Image.Image"],
    ) -> Tuple[str, float, List[CharacterConfidence]]:
        """Recognize handwritten text in a cropped region and compute confidence scores.

        Args:
            crop_image: Cropped bounding box region as OpenCV BGR array or PIL Image.

        Returns:
            Tuple of:
                - decoded_text (str): Recognized text/digits.
                - confidence (float): Sequence confidence score between 0.0 and 1.0.
                - char_confidences (List[CharacterConfidence]): Per-character confidence breakdown.
        """
        self._load_model()
        torch = self._torch

        # Ensure image is in RGB PIL format required by TrOCRProcessor
        if Image is not None and isinstance(crop_image, Image.Image):
            pil_img = crop_image.convert("RGB")
        elif isinstance(crop_image, np.ndarray):
            if len(crop_image.shape) == 2:
                # Grayscale to RGB
                rgb = cv2.cvtColor(crop_image, cv2.COLOR_GRAY2RGB) if cv2 else np.stack([crop_image] * 3, axis=-1)
            else:
                # BGR to RGB
                rgb = cv2.cvtColor(crop_image, cv2.COLOR_BGR2RGB) if cv2 else crop_image
            pil_img = Image.fromarray(rgb) if Image else None
        else:
            raise TypeError(f"Unsupported crop image type: {type(crop_image)}")

        if pil_img is None:
            return "", 0.0, []

        # Check for empty or degenerate crops
        if pil_img.width < 5 or pil_img.height < 5:
            return "", 0.0, []

        # Preprocess crop to vision encoder pixel values
        pixel_values = self._processor(images=pil_img, return_tensors="pt").pixel_values
        target_device = self._model.device
        pixel_values = pixel_values.to(target_device)

        with torch.no_grad():
            outputs = self._model.generate(
                pixel_values,
                return_dict_in_generate=True,
                output_scores=True,
                max_new_tokens=64,
            )

        # Align generated token IDs with step scores 1-to-1, filter special tokens
        # from both IDs and scores together, and map each token to its decoded span.
        generated_ids = outputs.sequences
        step_token_ids, step_token_probs = _extract_aligned_step_tokens_and_probs(
            generated_ids=generated_ids,
            scores=outputs.scores,
            torch_module=torch,
        )

        if step_token_ids and step_token_probs:
            special_ids, eos_ids = _collect_special_token_ids(
                self._processor, self._model
            )
            tokenizer = getattr(self._processor, "tokenizer", None)
            if tokenizer is not None and hasattr(tokenizer, "decode"):
                decode_fn: Callable[[List[int]], str] = lambda ids: tokenizer.decode(
                    ids, skip_special_tokens=True
                )
            else:
                decode_fn = lambda ids: self._processor.batch_decode(
                    [ids], skip_special_tokens=True
                )[0]

            decoded_text, sequence_confidence, char_confidences = align_trocr_token_spans(
                token_ids=step_token_ids,
                token_scores=step_token_probs,
                decode_fn=decode_fn,
                special_token_ids=special_ids,
                eos_token_ids=eos_ids,
                low_char_threshold=settings.LOW_CONFIDENCE_CHAR_THRESHOLD,
                digit_threshold=settings.CONFIDENCE_THRESHOLD,
            )
            return decoded_text, sequence_confidence, char_confidences

        # Fallback when model returned sequences without step scores
        decoded_text = self._processor.batch_decode(
            generated_ids, skip_special_tokens=True
        )[0].strip()
        sequence_confidence, char_confidences = build_trocr_char_confidences(
            decoded_text=decoded_text,
            token_confidences=[],
            low_char_threshold=settings.LOW_CONFIDENCE_CHAR_THRESHOLD,
            digit_threshold=settings.CONFIDENCE_THRESHOLD,
        )

        return decoded_text, sequence_confidence, char_confidences


# Global singleton instance
trocr_engine = TrOCREngine()
