"""Small reproducible English text classifier trained from synthetic examples."""
import csv
import re
import hashlib
import json
import os
import sys
import tempfile
import zipfile

import numpy as np
import scipy
import sklearn
from functools import lru_cache
from pathlib import Path

from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import FeatureUnion, Pipeline

from app.classifier.guards import review_reason
from app.classifier.expanded_vocabulary import FOOD_TERMS_V9

MODEL_VERSION = "arrow-tfidf-logreg-v9-sl"
TRAINING_FILE = Path(__file__).with_name("training_examples.csv")
MIN_SCORE = 0.55
MIN_MARGIN = 0.15


def read_examples(path=TRAINING_FILE):
    with path.open(encoding="utf-8", newline="") as source:
        return [(row["description"], row["category"]) for row in csv.DictReader(source)]


CACHE_FORMAT = "arrow-numeric-v1"
EXPECTED_CLASSES = tuple(sorted(("electricity", "diesel", "petrol", "lpg", "kerosene",
                                 "food", "waste", "laundry", "water", "unknown", "fuel")))
MAX_CACHE_BYTES = 128 * 1024 * 1024
MAX_FEATURES = 250_000
_CACHE_STATE = {"source": "not-loaded", "path": None}


def _new_model():
    return Pipeline([
        ("features", FeatureUnion([
            ("words", TfidfVectorizer(ngram_range=(1, 2), sublinear_tf=True, max_features=110000)),
            ("characters", TfidfVectorizer(analyzer="char_wb", ngram_range=(3, 5), sublinear_tf=True, max_features=110000)),
        ])),
        ("classifier", LogisticRegression(C=12.0, random_state=42, max_iter=1000)),
    ])


def _fit_model():
    examples = read_examples()
    model = _new_model()
    # Original V4 short-description weights, unchanged.
    scale = 2.0  # Retain the validated V5 short-text weighting scale.
    weights = [24.0 * scale if len(text.split()) == 1 else 5.0 * scale if len(text.split()) == 2 else 1.0
               for text, _ in examples]
    literal_food = set(FOOD_TERMS_V9)
    weights = [weight * 4.0 if label == "food" and text.strip().casefold() in literal_food else weight
               for (text, label), weight in zip(examples, weights)]
    model.fit([text for text, _ in examples], [label for _, label in examples],
              classifier__sample_weight=weights)
    return model


def _fingerprint():
    # Any source/training-data/dependency version change invalidates persisted state.
    hasher = hashlib.sha256()
    versions = (CACHE_FORMAT, MODEL_VERSION, sys.implementation.name,
                str(sys.version_info[:3]), sklearn.__version__, np.__version__, scipy.__version__)
    hasher.update(json.dumps(versions, separators=(",", ":")).encode("utf-8"))
    for path in (Path(__file__), TRAINING_FILE, Path(__file__).with_name("guards.py"), Path(__file__).with_name("expanded_vocabulary.py")):
        hasher.update(path.name.encode("utf-8") + b"\0")
        with path.open("rb") as handle:
            for block in iter(lambda: handle.read(1024 * 1024), b""):
                hasher.update(block)
    return hasher.hexdigest()


def _cache_path(fingerprint):
    override = os.environ.get("ARROW_CLASSIFIER_CACHE_DIR")
    if override:
        root = Path(override)
    elif os.name == "nt":
        root = Path(os.environ.get("LOCALAPPDATA") or (Path.home() / "AppData" / "Local"))
        root = root / "ProjectArrow" / "classifier-cache"
    else:
        root = Path(os.environ.get("XDG_CACHE_HOME") or (Path.home() / ".cache"))
        root = root / "project-arrow" / "classifier-cache"
    return root / (fingerprint + ".npz")


def _ordered_terms(vectorizer):
    terms = [None] * len(vectorizer.vocabulary_)
    for token, index in vectorizer.vocabulary_.items():
        terms[index] = token
    if any(not isinstance(token, str) for token in terms):
        raise ValueError("Invalid learned vocabulary")
    return terms


def _checked_float(array, shape, positive=False):
    if array.shape != shape or array.dtype.kind != "f" or not np.all(np.isfinite(array)):
        raise ValueError("Invalid numeric cache array")
    if positive and not np.all(array > 0):
        raise ValueError("Invalid learned IDF")
    return array.astype(np.float64, copy=True)


def _save_numeric(model, path, fingerprint):
    words, characters = (vec for _, vec in model.named_steps["features"].transformer_list)
    lr = model.named_steps["classifier"]
    meta = {
        "format": CACHE_FORMAT, "fingerprint": fingerprint,
        "classes": [str(c) for c in lr.classes_],
        "words": _ordered_terms(words), "characters": _ordered_terms(characters)
    }
    metadata = np.frombuffer(json.dumps(meta, ensure_ascii=False, separators=(",", ":")).encode("utf-8"),
                             dtype=np.uint8)
    path.parent.mkdir(parents=True, exist_ok=True)
    temp_name = None
    try:
        with tempfile.NamedTemporaryFile(dir=path.parent, prefix=".model-", suffix=".npz",
                                         delete=False) as handle:
            temp_name = handle.name
            np.savez_compressed(handle, metadata=metadata, word_idf=words.idf_,
                                char_idf=characters.idf_, coef=lr.coef_, intercept=lr.intercept_,
                                iterations=lr.n_iter_)
        # Same-directory atomic replace: concurrent first starts never read a partial cache.
        os.replace(temp_name, path)
    finally:
        if temp_name is not None:
            Path(temp_name).unlink(missing_ok=True)


def _load_numeric(path, fingerprint):
    # No pickle/joblib deserialization. Read local numeric arrays and JSON only.
    expected = {"metadata", "word_idf", "char_idf", "coef", "intercept", "iterations"}
    with path.open("rb") as handle:
        if os.fstat(handle.fileno()).st_size > MAX_CACHE_BYTES:
            raise ValueError("Oversized cache")
        with zipfile.ZipFile(handle) as archive:
            infos = archive.infolist()
            if len(infos) != len(expected) or {i.filename for i in infos} != {n + ".npy" for n in expected}:
                raise ValueError("Unexpected cache members")
            if sum(i.file_size for i in infos) > MAX_CACHE_BYTES:
                raise ValueError("Oversized expanded cache")
        handle.seek(0)
        with np.load(handle, allow_pickle=False) as arrays:
            if set(arrays.files) != expected:
                raise ValueError("Unexpected cache arrays")
            metadata = arrays["metadata"]
            if metadata.dtype != np.uint8 or metadata.ndim != 1 or metadata.size > 16 * 1024 * 1024:
                raise ValueError("Invalid cache metadata")
            meta = json.loads(metadata.tobytes().decode("utf-8"))
            if meta["format"] != CACHE_FORMAT or meta["fingerprint"] != fingerprint:
                raise ValueError("Old or mismatched cache")
            if tuple(meta["classes"]) != EXPECTED_CLASSES:
                raise ValueError("Unexpected classifier categories")
            model = _new_model()
            lengths = []
            for (name, vec), array_name in zip(model.named_steps["features"].transformer_list,
                                              ("word_idf", "char_idf")):
                terms = meta[name]
                if (not isinstance(terms, list) or not 0 < len(terms) <= MAX_FEATURES or
                        any(not isinstance(t, str) or not t or len(t) > 512 for t in terms) or
                        len(set(terms)) != len(terms)):
                    raise ValueError("Invalid vocabulary metadata")
                idf = _checked_float(arrays[array_name], (len(terms),), positive=True)
                # Public vocabulary and idf_ interfaces re-create fitted TF-IDF state.
                vec.set_params(vocabulary={term: index for index, term in enumerate(terms)})
                vec.idf_ = idf
                lengths.append(len(terms))
            count = sum(lengths)
            if count > MAX_FEATURES:
                raise ValueError("Too many features")
            lr = model.named_steps["classifier"]
            lr.classes_ = np.array(EXPECTED_CLASSES)
            lr.coef_ = _checked_float(arrays["coef"], (len(EXPECTED_CLASSES), count))
            lr.intercept_ = _checked_float(arrays["intercept"], (len(EXPECTED_CLASSES),))
            lr.n_features_in_ = count
            iterations = arrays["iterations"]
            if iterations.ndim != 1 or not 1 <= iterations.size <= len(EXPECTED_CLASSES) or iterations.dtype.kind not in "iu":
                raise ValueError("Invalid iterations")
            lr.n_iter_ = iterations.astype(np.int32, copy=True)
    # Check fitted-interface compatibility before using loaded state.
    probe = model.predict_proba(["Gotukola", "CEB electricity", "Apple iPhone"])
    if probe.shape != (3, len(EXPECTED_CLASSES)) or not np.all(np.isfinite(probe)):
        raise ValueError("Invalid model restoration")
    return model


def model_cache_status():
    """Local diagnostic; no cache information is exposed via a new HTTP endpoint."""
    return dict(_CACHE_STATE)


@lru_cache(maxsize=1)
def train_model():
    fingerprint = _fingerprint()
    path = _cache_path(fingerprint)
    _CACHE_STATE.update(source="not-loaded", path=str(path))
    try:
        cached = _load_numeric(path, fingerprint)
    except (KeyboardInterrupt, SystemExit):
        raise
    except Exception:
        # Missing, incompatible, corrupt or unreadable local cache: fit safely.
        cached = None
    if cached is not None:
        _CACHE_STATE["source"] = "disk-cache"
        return cached
    model = _fit_model()
    try:
        _save_numeric(model, path, fingerprint)
    except Exception:
        # A permission/disk failure must not prevent local classification.
        _CACHE_STATE["source"] = "trained-memory-only"
    else:
        _CACHE_STATE["source"] = "trained-and-saved"
    return model


def has_lexical_evidence(model, description: str):
    # Ignore digits and punctuation when testing whether the learned vocabulary
    # has any meaningful evidence; numeric invoice codes must not be classified
    # from the model intercept alone.
    lexical = " ".join(re.findall(r"[a-z]{2,}", description.casefold()))
    vectorizers = dict(model.named_steps["features"].transformer_list)
    words = vectorizers["words"]
    if any(token in words.vocabulary_ for token in words.build_analyzer()(lexical)):
        return True
    characters = vectorizers["characters"]
    known = {gram for gram in characters.build_analyzer()(lexical)
             if gram.isalpha() and len(gram) >= 3 and gram in characters.vocabulary_}
    return len(known) >= 2


def predict_category(description: str):
    # V9.1: narrowly repair observed OCR segmentation of the Sri Lankan water board.
    # This does not change training, probabilities, or acceptance thresholds.
    description = re.sub(r"\bn\s+w\s+s\s+d\s+b\b", "NWSDB", description, flags=re.IGNORECASE)
    if re.search(r"\bnwsdb\b", description, flags=re.IGNORECASE):
        description = re.sub(r"\bw\s+ater\b", "water", description, flags=re.IGNORECASE)
    model = train_model()
    probabilities = model.predict_proba([description])[0]
    ranking = sorted(zip(model.classes_, probabilities), key=lambda item: float(item[1]), reverse=True)
    category, score = ranking[0]
    margin = float(score - ranking[1][1])
    guard = review_reason(description)
    if guard is None and re.search(r"\bnwsdb\b", description, flags=re.IGNORECASE) and category != "water":
        guard = "Model suggestion conflicts with explicit NWSDB water utility evidence. Review manually."
    if guard is None and not has_lexical_evidence(model, description):
        guard = "Insufficient known lexical evidence. Review manually."
    accepted = guard is None and category != "unknown" and score >= MIN_SCORE and margin >= MIN_MARGIN
    return {
        "category": str(category) if accepted else None,
        "guard_reason": guard,
        "suggested_category": str(category),
        "confidence": round(float(score), 6),
        "margin": round(margin, 6),
        "alternatives": [{"category": str(label), "confidence": round(float(value), 6)} for label, value in ranking[:3]],
    }
