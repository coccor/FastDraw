# Data flow: a retrieval pipeline

## Request

Draw how askdocs works, both how documents get in and how a question gets answered. See docs/askdocs.md.

## Questions

1. Which component turns text into vectors, and where does it run?
   Answer: embedder (bge-m3), on gpu-pool.
2. How many chunks does the vector search return, and how many reach the model?
   Answer: 40 come back from vectors (Qdrant); the reranker keeps 6 for the model.
3. Where does answer-api get the chunk text and source links?
   Answer: from docstore.
4. Where do people ask questions and read the answers?
   Answer: in Slack, through askdocs-bot.
