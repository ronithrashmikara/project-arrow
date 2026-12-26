"""TrOCR engine wrapper for handwritten text and digit recognition.

Loads microsoft/trocr-base-handwritten using Hugging Face Transformers.
Weights are loaded lazily on first inference request to keep microservice
startup instantaneous.
"""

from typing import Any, List, Optional, Tuple, Union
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


def build_trocr_char_confidences(
    decoded_text: str,
    token_confidences: List[float],
    low_char_threshold: Optional[float] = None,
    digit_threshold: Optional[float] = None,
) -> Tuple[float, List[CharacterConfidence]]:
    """Map TrOCR sequence token probabilities onto per-character confidence items.

    Distributes token probabilities proportionally across characters so a single
    shaky handwritten digit retains its low-confidence flag rather than being
    washed out by the sequence mean.
    """
    low_threshold = (
        low_char_threshold
        if low_char_threshold is not None
        else settings.LOW_CONFIDENCE_CHAR_THRESHOLD
    )
    strict_digit_threshold = (
        digit_threshold if digit_threshold is not None else settings.CONFIDENCE_THRESHOLD
    )

    if token_confidences:
        sequence_confidence = float(np.mean(token_confidences))
    else:
        sequence_confidence = 0.5  # Neutral default if no generation steps occurred

    if not decoded_text:
        return round(sequence_confidence, 4), []

    text_len = len(decoded_text)
    if not token_confidences:
        char_scores = [sequence_confidence] * text_len
    elif len(token_confidences) >= text_len:
        char_scores = [float(s) for s in token_confidences[:text_len]]
    else:
        # Proportionally map multi-character token scores across character positions
        num_tokens = len(token_confidences)
        char_scores = [
            float(token_confidences[min(num_tokens - 1, (idx * num_tokens) // text_len)])
            for idx in range(text_len)
        ]

    char_confidences: List[CharacterConfidence] = []
    for char, score in zip(decoded_text, char_scores):
        is_low = (score < low_threshold) or (
            char.isdigit() and score < strict_digit_threshold
        )
        char_confidences.append(
            CharacterConfidence(
                char=char,
                confidence=round(score, 4),
                is_low_confidence=is_low,
            )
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

        # Decode generated token IDs to string
        generated_ids = outputs.sequences
        decoded_text = self._processor.batch_decode(
            generated_ids, skip_special_tokens=True
        )[0].strip()

        # Compute sequence and per-token confidence probabilities
        token_confidences: List[float] = []
        if outputs.scores:
            for score_tensor in outputs.scores:
                # Softmax over vocabulary dimension
                probs = torch.softmax(score_tensor, dim=-1)
                max_prob = float(torch.max(probs, dim=-1).values.squeeze().item())
                token_confidences.append(max_prob)

        sequence_confidence, char_confidences = build_trocr_char_confidences(
            decoded_text=decoded_text,
            token_confidences=token_confidences,
            low_char_threshold=settings.LOW_CONFIDENCE_CHAR_THRESHOLD,
            digit_threshold=settings.CONFIDENCE_THRESHOLD,
        )

        return decoded_text, sequence_confidence, char_confidences


# Global singleton instance
trocr_engine = TrOCREngine()
