---
order: 1
project: "Knowledge Assistant"
title: "A document assistant that knows when it doesn’t know"
summary: "Upload a document and ask about it. Every answer cites the passage it came from, and when the document doesn’t contain the answer, the system refuses before the model is ever called."
kind: Personal project
period: "Aug – Dec 2026"
ownership: "Solo — design, build, evaluation, deployment"
status: Live
proof:
  - refuses before the model runs
  - every citation checked
  - rebuilt around what broke
tldr:
  - "Problem: “chat with your document” tools answer confidently even when the document doesn’t contain the answer."
  - "Decision: a deterministic evidence gate before generation, with thresholds measured per embedding model, and citation checks after."
  - "Journey: a Streamlit prototype that became a deployed FastAPI + Next.js service. Chunking, PDF reading, embeddings and refusal were each rebuilt when they failed on real documents or in production."
metrics:
  - value: "4 / 5"
    label: unanswerable test questions refused with no model call
  - value: "0 / 27"
    label: answerable test questions wrongly refused
  - value: "20 / 27"
    label: right passage in the top 3, held-out questions
pipeline:
  - { step: Extract, kind: step, note: PDF layout, DOCX, code }
  - { step: Chunk, kind: step, note: whole sentences }
  - { step: Retrieve, kind: step, note: + same-section neighbours }
  - { step: Evidence gate, kind: check, note: too weak → refuse }
  - { step: Generate, kind: model, note: GPT-5.5 or Gemini }
  - { step: Check citations, kind: check, note: invalid ones removed }
pipelineCaption: "The model is one stage. The checks around it decide whether it runs at all, and what of its answer survives."
decisions:
  - decision: Chunking
    alternatives: "Fixed 500-character windows (first version); a recursive-separator splitter (A/B)"
    chose: Whole sentences packed to ~500 characters, linked to their neighbours
    evidence: windows cut words and sentences; the A/B differed by one question, so I kept mine
  - decision: Missing context
    alternatives: "Raise top-k; expand only around hits close to the best score"
    chose: Add neighbouring chunks, but only within the same section
    evidence: the score rule dropped a worked example; top-5 added little for 50% more text
  - decision: Reading PDFs
    alternatives: Guess headings and line breaks from line length
    chose: Use the layout PyMuPDF already gives (blocks, font size, bold)
    evidence: the guess produced hundreds of fake headings on a real paper
  - decision: When to refuse
    alternatives: "A fixed 0.35 “low confidence” hint (first version); leave it to the prompt"
    chose: A gate before any model call, thresholds measured per embedding model
    evidence: testable; answerable and absent questions separate cleanly but for one
  - decision: Embeddings
    alternatives: "MiniLM → bge-small (local) → Gemini API → bge via Hugging Face"
    chose: OpenAI text-embedding-3-small, each chunk under its document title
    evidence: each move forced by quality, serverless, quotas or a dead provider
  - decision: Fallbacks
    alternatives: Switch provider silently whenever one fails
    chose: Embeddings fall back only when indexing; the answering model never does
    evidence: two models’ vectors can’t be compared; you always know who answered
  - decision: Running serverless
    alternatives: Keep Streamlit, FAISS and local PyTorch
    chose: FastAPI + Next.js, exact NumPy search, Postgres for state
    evidence: identical search results; no model weights in the function
stack:
  - Python
  - FastAPI
  - PyMuPDF
  - NumPy
  - PostgreSQL (Supabase)
  - Next.js
  - Vercel
  - OpenAI / Gemini APIs
links:
  - label: Live demo
    href: https://rag-ivory-phi.vercel.app
  - label: Code
    href: https://github.com/labdhiamitshah/knowledge-assistant
---

### The problem

Most “chat with your document” tools answer even when the document doesn’t have the answer. They sound sure, and they are wrong. I wanted two things: every answer shows its source, and no evidence means no answer.

Here is each step, what I tried, and what I kept.

### 1. Chunking

**Problem:** the AI can’t search a whole document at once, so it has to be cut up. A bad cut loses the meaning.

- **First:** fixed 500-character pieces. They cut words and sentences in half.
- **Also tried:** recursive splitting, the common default. Very close, but sentences found the right passage for one more question.
- **Now:** **whole sentences**, packed up to about 500 characters.

### 2. Embedding model

**Problem:** each chunk becomes a list of numbers (a vector) that captures its meaning. The model that does this must be accurate, small enough to deploy, and always available.

- **First:** MiniLM on my laptop, then bge-small, which was more accurate but too big to deploy.
- **Then:** Gemini’s API, which had a daily limit, and bge-small on Hugging Face, until the credits ran out.
- **Now:** **OpenAI**. Gemini scored higher in my test (24 of 27 against 20), but I chose the provider I expected to be steadier.

### 3. Storing it

**Problem:** the chunks and their vectors must still be there for the next question. Serverless hosting forgets everything in memory.

- **First:** FAISS, held in memory.
- **Considered:** pgvector, which searches inside the database. One document is small enough not to need it.
- **Now:** **Postgres** keeps the text, vectors, page and section of every chunk.

### 4. Retrieving the answer

**Problem:** the closest chunk doesn’t always hold the full answer, and sometimes there is no answer at all.

- **Similarity search:** the question becomes a vector too, and is compared with every chunk (cosine similarity). NumPy does this with the same results as FAISS.
- **First:** only the 3 best matches. A formula came back without the meaning of its letters.
- **Also tried:** 5 matches (50% more text for one more answer) and keyword search (slower, found nothing new).
- **Now:** usually 3 matches, plus **the chunks beside them**. If the best score is too low, it **refuses** without calling the AI.

### 5. Follow-up conversations

**Problem:** “explain it in more detail” means nothing on its own. Search doesn’t know what “it” is.

- **First:** past messages were shown on screen, but never used in the search.
- **Considered:** asking an AI to rewrite the question. It could change what you meant.
- **Now:** your **previous question is added to the search**, and the AI sees the last 3 exchanges. It still answers exactly what you asked.

> Refusing well is a retrieval problem before it’s a prompting problem.
