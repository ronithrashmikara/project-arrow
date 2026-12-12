"""Small reproducible English text classifier trained from synthetic examples."""
import csv
from functools import lru_cache
from pathlib import Path

from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import FeatureUnion, Pipeline

from app.classifier.guards import review_reason

MODEL_VERSION = "arrow-tfidf-logreg-v2"
TRAINING_FILE = Path(__file__).with_name("training_examples.csv")
MIN_SCORE = 0.55
MIN_MARGIN = 0.15


def read_examples(path=TRAINING_FILE):
    with path.open(encoding="utf-8", newline="") as source:
        return [(row["description"], row["category"]) for row in csv.DictReader(source)]


@lru_cache(maxsize=1)
def train_model():
    examples = read_examples()
    model = Pipeline([
        ("features", FeatureUnion([
            ("words", TfidfVectorizer(ngram_range=(1, 2), sublinear_tf=True)),
            ("characters", TfidfVectorizer(analyzer="char_wb", ngram_range=(3, 5), sublinear_tf=True)),
        ])),
        ("classifier", LogisticRegression(C=12.0, random_state=42, max_iter=1000)),
    ])
    model.fit([text for text, _ in examples], [label for _, label in examples])
    return model


def predict_category(description: str):
    model = train_model()
    probabilities = model.predict_proba([description])[0]
    ranking = sorted(zip(model.classes_, probabilities), key=lambda item: float(item[1]), reverse=True)
    category, score = ranking[0]
    margin = float(score - ranking[1][1])
    guard = review_reason(description)
    accepted = guard is None and category != "unknown" and score >= MIN_SCORE and margin >= MIN_MARGIN
    return {
        "category": str(category) if accepted else None,
        "guard_reason": guard,
        "suggested_category": str(category),
        "confidence": round(float(score), 6),
        "margin": round(margin, 6),
        "alternatives": [{"category": str(label), "confidence": round(float(value), 6)} for label, value in ranking[:3]],
    }
