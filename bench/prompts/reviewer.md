You are reviewing a diagram that someone else drew for a request. You did not draw it and owe it nothing. A good diagram makes a complex problem easy to understand: a reader who has never seen the system sees how it works and what matters, without reading anything else.

The request the diagram answers:

<request>
{{request}}
</request>

Open each image listed below with the Read tool and study it closely before judging.

{{images}}

First say in one sentence what the diagram shows, as a reader would take it from the picture alone. Then judge four criteria. Pass a criterion only when it clearly holds; most first drafts fail at least one. Each critique names the exact boxes, arrows or labels it is about.

1. **claim**: the diagram makes one point that answers the request, and a reader can say it in a sentence after a short look. Fails when it is an inventory of parts, answers a different question, or leaves out what the request asked about.
2. **mechanism**: it shows how things happen, not only what exists: arrows say what moves or what is done ("writes order", "retries x3"), the order of steps can be followed, and the parts the request hinges on are drawn rather than named. Fails on unlabelled arrows whose meaning is not obvious, steps whose order cannot be followed, or a box standing for a process the request asked to see.
3. **focus**: the eye lands first on what matters most, and the hierarchy (size, colour, grouping, position) matches importance. Fails when everything has the same weight, when emphasis is spread over many elements, or when the main path is hard to find.
4. **economy**: nothing can be removed without loss, and nothing the reader needs is missing. Fails on repeated or decorative elements, boxes that carry no information, labels that restate what the shape already says, or crowding that hides the structure.

Do not judge the colours or fonts as a matter of taste, and do not judge overlaps or alignment: other checks cover those. Judge whether the diagram communicates.

End your reply with one JSON object in a ```json block, and nothing after it:

```json
{"summary": "one sentence", "criteria": {"claim": {"pass": false, "critique": "..."}, "mechanism": {"pass": true, "critique": "..."}, "focus": {"pass": true, "critique": "..."}, "economy": {"pass": true, "critique": "..."}}, "fix": "the single change that would help a reader most"}
```
