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
    href: https://github.com/labdhiamitshah/rag
---

## The problem

Most “chat with your document” tools fail the same way. Ask about something the document never mentions and they answer anyway, fluently and wrongly. For anything you’d actually rely on, that’s worse than no answer.

So I set two requirements. Every claim has to trace back to a passage you can read. And the system needs a principled way to decide there isn’t enough evidence to answer, before the model gets the chance to improvise.

## What it does today

You upload a PDF, a Word file or a source file and ask questions about it. The text is split into chunks, each chunk is embedded, and a question is matched against them. If the best match is too weak, the system refuses without calling the model. Otherwise the model answers from the matched passages only, citing them as `[S1]`, `[S2]`, and every citation is checked against the passages it was actually given. It also handles follow-ups (“explain that in more detail”), summaries and two-sided comparisons.

None of that was the first version. Almost every stage was rebuilt at least once, usually because it failed on a real document or in production.

## How it got here: the trade-offs

### 1. Chunking, three times

**First:** fixed 500-character windows with a 50-character overlap. Simple, but windows cut words and sentences in half and left tiny leftover chunks, so a retrieved passage often started mid-thought.

**Second:** pack whole sentences into chunks of about 500 characters, splitting on words only when one sentence is too long, and merging tiny leftovers into the previous chunk. Each chunk records its page, section, character offsets and its neighbours.

**Then I tested an alternative:** a recursive-separator splitter, the common default in RAG libraries, against mine on the same questions with everything else held fixed. Mine put the right passage in the top three for one more question; both got it into the final context equally often. That isn’t a real difference, so I kept the chunker I already had and stopped tuning chunk shape.

### 2. Getting the whole answer into the context

**Problem:** on a finance PDF, “what do the variables mean?” was answered with “not available in the document”. The definitions were there, in the chunk right after the formula. Top-k similarity only returns chunks that *look like* the question, and a list of definitions doesn’t.

**Change:** after search, each hit pulls in its neighbouring chunks, merged in reading order within a size budget. Two refinements came from testing it:

- Without a similarity floor, an unanswerable question expanded around noise and dragged in almost the whole document. Expansion now only happens around real matches.
- Neighbours from the *next topic* crept in (“Simple Interest” pulled in “Present Value”). I tried expanding only around hits close to the best score; it fixed that, but dropped the worked example from “explain in detail”, so I turned it off. Limiting expansion to the same section fixed the original problem without that cost.

**Also tried:** retrieving five chunks instead of three answered one more question but sent about 50% more text to the model. Adding keyword search (BM25) next to vector search found nothing extra on my questions and was slower. Neither went in.

### 3. Reading real PDFs

My first section detection guessed structure from line length: a short line probably ends a paragraph, a short line on its own is probably a heading. It worked on the document I had generated myself. On real PDFs (two-column research papers, a 59-page NIST report) it produced hundreds of fake headings, attached a running page header to a large share of chunks, and left hyphenation splits like “impres- sive” everywhere.

The fix was to stop guessing: PyMuPDF already exposes text blocks, font sizes and bold flags, so headings come from those, and text repeated on many pages is dropped as a header or footer. **Lesson: a heuristic tested on one document I made isn’t tested.**

### 4. Deciding when to refuse

**First:** a fixed similarity of `0.35`, picked by feel, that only flagged “low confidence”. The model was still called every time.

**Then:** I wrote a labelled set of questions, some answerable from the documents and some whose answers are deliberately absent, and recorded the best match score for each. Absent questions scored clearly below answerable ones, so the refusal threshold sits in that gap. Below it, the system refuses and **no model call is made**. Just above it, it answers but marks the answer low-confidence.

**Why a threshold and not the prompt:** whether a model obeys “refuse if unsure” can’t be tested reliably. A threshold can.

**What changed later:**

- Scores from different embedding models aren’t comparable, so the thresholds were measured again for each new model and are stored per model.
- One absent question (“what is Acme’s stock price?”, asked of Acme’s financial report) scores like an answerable one under every model I tried. No threshold can catch it, so the prompt also carries a refusal rule. The gate is the first line, not the only one.
- On a resume, “what’s her email?” was refused even though the right chunk was found: the question names no one, so it scored just under the threshold. Questions that refer to the subject as “her” or “the candidate” now have the document’s title added before searching, without lowering the threshold.
- Misspelled questions also fell below it. When nothing passes, misspelled words are corrected towards words the document actually uses and the search runs once more. The corrected search still has to pass the same threshold on its own.

### 5. Five embedding models, each for a reason

1. **all-MiniLM-L6-v2, run locally.** The starting point.
2. **bge-small, run locally.** Same vector size, measured on my questions: it found the right passage in the top three noticeably more often. The biggest single improvement in the project.
3. **Gemini’s embedding API.** Deploying serverless meant I couldn’t ship PyTorch and a model (about 650 MB). Calling an API removed that and made cold starts much faster. But the free tier caps embeddings per day.
4. **bge-small through Hugging Face’s API.** The same model as before, so the thresholds still held, with Gemini as a fallback. Then the Hugging Face credits ran out.
5. **OpenAI text-embedding-3-small**, today. When Hugging Face and my Claude key both stopped working, the health check still said everything was fine, because it only checked that keys existed. I made it actually call each provider, and moved to OpenAI.

That last move had a cost. On the held-out questions, Gemini found the right passage in the top three for 24 of 27 and OpenAI for 20. I accepted lower retrieval for a provider I could rely on, then won a little back by embedding each chunk under its document’s title. (Adding the section heading as well made ranking worse on long papers, so only the title stayed.)

### 6. Fallbacks: one rule for embeddings, the opposite for answers

If the main embedding provider is down, a document can be indexed with the fallback. But the choice is made **only when indexing**, and recorded on the document, because vectors from two models are different coordinate systems: searching one model’s vectors with another model’s query gives meaningless scores.

The answering model never falls back. You pick GPT-5.5 or Gemini, and if it’s unavailable you get an error that names it. Silently answering with a different model would label the answer with a model that didn’t write it. Both models read the same evidence, so this rule protects the user’s choice rather than correctness.

### 7. From prototype to a deployed service

The prototype was a Streamlit app with FAISS and local models. To deploy it on Vercel’s serverless functions:

- **FAISS → NumPy.** The index I used was already brute-force search, which is one matrix multiplication. NumPy gave identical results at one-document scale and dropped a compiled dependency.
- **Memory → Postgres.** Serverless instances don’t keep state, so documents, vectors, sessions and conversation history moved to Postgres.
- **Streamlit → FastAPI + Next.js**, with the backend not publicly reachable. The browser talks only to the Next.js server, which adds the API key, so the key never reaches the browser.
- **Rate limits in Postgres, not memory.** Many short-lived instances each counting in their own memory would allow far more requests than the limit.

Deploying also surfaced bugs no local run showed: every upload returned 404 because the proxy built `/api/api/...` paths, settings were read before the `.env` file was loaded, and Supabase’s connection string carried a parameter Postgres rejects.

### 8. Questions that aren’t lookups

“Summarize this” returned the three chunks most similar to the word “summary”. No search can return “the whole document”, so summaries now walk the document in reading order, taking the opening of every section. For “compare A and B”, one search returned mostly whichever subject the document discussed more. Each side now gets its own search, and citations are labelled `[A1]` and `[B1]` so a claim about A can’t cite B’s evidence.

## A mistake worth admitting

Midway through, I deleted the tests and the evaluation scripts to make the repository look simpler. The next day I changed the embedding model and had no way to check whether retrieval had got worse, or what the new thresholds should be. I restored them, and the evaluation set has stayed in the repository since.

## How I check it

- **A labelled question set**, with the correct answer stored as a snippet of text rather than a chunk ID, so re-chunking doesn’t invalidate it.
- **Separate tuning and held-out questions.** Decisions are made on the tuning set; the held-out set is run once per final configuration.
- **No model calls in the retrieval evaluation**, so it’s cheap to re-run on every change.

## What’s limited

- The question sets are small (dozens of questions over five documents). Most of my comparisons differ by one or two questions; only the bge-vs-MiniLM change was clearly bigger than that.
- One document per session. Multi-document support is on an unmerged branch.
- Exact search is linear in the number of chunks: right for one document, wrong for a library.
- No OCR, so scanned PDFs are rejected.

## What I took from it

> Refusing well is a retrieval problem before it’s a prompting problem.
