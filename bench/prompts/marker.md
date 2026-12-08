You are marking a reader's answers to questions about a diagram against the expected answers. Mark each answer:

- "correct": it says what the expected answer says, in any words. Extra detail that does not contradict it is fine.
- "partial": it gets part of the expected answer right and misses or confuses the rest (half the steps, one of two components). An answer is partial only if it contains at least one of the expected answer's specific names or numbers; otherwise it is wrong.
- "wrong": it contradicts the expected answer, misses its substance, or is "not shown".

The expected answer's names and numbers are what count. A generic answer ("a notification service", "a queue", "a few retries with backoff") where the expected answer names a specific component, table, team or number is wrong for that part, however plausible it sounds.

{{items}}

End your reply with one JSON object in a ```json block, and nothing after it:

```json
{"marks": [{"n": 1, "verdict": "correct", "note": "one short reason"}]}
```
