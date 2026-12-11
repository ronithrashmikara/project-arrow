"""Reproduce the fixture evaluation; run from backend with python -m app.classifier.evaluate."""
from pathlib import Path

from sklearn.metrics import accuracy_score, classification_report

from app.classifier.model import predict_category, read_examples

HOLDOUT = Path(__file__).resolve().parents[2] / "tests" / "fixtures" / "classifier_holdout.csv"


def main():
    cases = read_examples(HOLDOUT)
    labels = [label for _, label in cases]
    predictions = [predict_category(text) for text, _ in cases]
    top = [p["suggested_category"] for p in predictions]
    accepted = [(p["category"], label) for p, label in zip(predictions, labels) if p["category"]]
    print("Synthetic holdout only (not real-world accuracy)")
    print(f"Top-1 accuracy: {accuracy_score(labels, top):.1%} ({sum(a == b for a, b in zip(labels, top))}/{len(cases)})")
    print(f"Accepted category suggestions: {len(accepted)}/{len(cases)}")
    print(f"Correct among accepted: {sum(a == b for a, b in accepted)}/{len(accepted)}")
    print(f"Manual review / abstained: {len(cases) - len(accepted)}")
    print(classification_report(labels, top, digits=3, zero_division=0))


if __name__ == "__main__":
    main()
