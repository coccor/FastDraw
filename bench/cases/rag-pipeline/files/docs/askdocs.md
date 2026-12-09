# askdocs

askdocs answers questions about our internal documentation in Slack, with links to the pages it used.

## Loading documents (nightly, 02:00)

1. **crawler** pulls every page changed since the last run from Confluence and the `docs/` folders of our Git repositories.
2. **splitter** cuts each page into chunks of 800 tokens with 100 tokens of overlap.
3. **embedder** (bge-m3, running on **gpu-pool**) turns each chunk into a vector.
4. The vectors go to **vectors** (Qdrant), and the chunk text with its source URL goes to **docstore** (Postgres), under the same chunk id.

## Answering a question

1. Someone asks **askdocs-bot** in Slack. The bot passes the question to **answer-api**.
2. answer-api sends the question to the same **embedder** and searches **vectors** for the 40 nearest chunks.
3. **reranker** (a cross-encoder) scores those 40 against the question and keeps the best 6.
4. answer-api fetches the text and source URLs of the 6 chunks from **docstore**, builds the prompt and calls **Claude**.
5. The answer, with the source links as citations, goes back to the Slack thread through askdocs-bot. A thumbs up or down on it is saved in docstore's `feedback` table.
