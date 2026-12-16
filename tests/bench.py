"""Measure the complete pipeline, including rules and post-processing."""

from collections import Counter
import os
import time

from tests.cases import cases
from app.analysis import analyze, MODE, MODEL

print(MODE, MODEL if MODE != "rules" else "")
start = time.monotonic()
counts = Counter()
tokens = Counter()
for i, (text, expected) in enumerate(cases, 1):
    before = time.monotonic()
    try:
        f, _, _, usage = analyze(text)
        actual = (
            f.category,
            f.origin,
            f.destination,
            f.weight_kg,
            f.cargo,
            (f.departure or "").removeprefix("на ") or None,
        )
        target = expected + (None,) * (6 - len(expected))
        diff = {
            k: a
            for k, a, b in zip(
                ["category", "origin", "destination", "weight", "cargo", "date"],
                actual,
                target,
            )
            if a != b
        }
        counts["exact"] += int(not diff)
        counts["category"] += int(actual[0] == target[0])
        counts["parsed"] += 1
        for key in ["prompt_tokens", "completion_tokens"]:
            tokens[key] += usage.get(key, 0)
        print(i, round(time.monotonic() - before, 3), diff)
    except Exception as e:
        print(i, round(time.monotonic() - before, 3), "ERROR", type(e).__name__)
print(
    dict(counts),
    "out of",
    len(cases),
    "avg seconds",
    round((time.monotonic() - start) / len(cases), 3),
)
print(dict(tokens))
if (
    MODE in ("openai", "responses")
    and "INPUT_PRICE" in os.environ
    and "OUTPUT_PRICE" in os.environ
):
    estimate = (
        tokens["prompt_tokens"] * float(os.environ["INPUT_PRICE"])
        + tokens["completion_tokens"] * float(os.environ["OUTPUT_PRICE"])
    ) / 1000000
    print("Estimated USD / 1000 emails", round(estimate * 1000 / len(cases), 4))
