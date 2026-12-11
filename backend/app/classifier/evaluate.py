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
    challenge = read_examples(HOLDOUT.with_name("classifier_challenge.csv"))
    reviewed = [predict_category(text)["category"] for text, label in challenge if label == "review"]
    noisy = [(predict_category(text)["category"], label) for text, label in challenge if label != "review"]
    print("Development challenge (used during improvement; not independent)")
    print(f"Review-required cases withheld: {sum(value is None for value in reviewed)}/{len(reviewed)}")
    print(f"Noisy activity cases correctly accepted: {sum(actual == label for actual, label in noisy)}/{len(noisy)}")
    print(f"Wrong accepted noisy cases: {sum(actual is not None and actual != label for actual, label in noisy)}")


if __name__ == "__main__":
    main()
