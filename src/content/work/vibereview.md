---
order: 2
project: "VibeReview · AI pull request reviewer"
title: "A code reviewer that comments on the exact line, or not at all"
summary: "A GitHub App that reviews every pull request: inline comments on the changed lines, secrets kept away from the model, one review per commit even when things crash, and a record of which comments developers acted on."
kind: Personal project
period: "Dec 2026"
ownership: "Solo — design, build, evaluation, deployment"
status: Live
proof:
  - comments only on real lines
  - one review per commit
  - 6 / 6 planted bugs caught
tldr:
  - "Problem: an AI reviewer is only worth installing if it is trustworthy: right line, little noise, no leaked secrets, no duplicate reviews."
  - "Decision: the model only writes comments; code checks every line number, strips secrets before the model sees them, and guarantees one posted review per commit."
  - "Journey: started as a GitHub Action posting one summary; became a GitHub App with a Postgres job queue, inline comments, incremental re-reviews and a planted-bug evaluation."
metrics:
  - value: "6 / 6"
    label: planted bugs caught in the evaluation
  - value: "0"
    label: comments on the two clean diffs
pipeline:
  - { step: Webhook, kind: step, note: verify, reply at once }
  - { step: Job queue, kind: step, note: a Postgres row }
  - { step: Diff + usages, kind: step, note: git grep }
  - { step: Redact secrets, kind: check }
  - { step: Review, kind: model, note: free-tier LLM }
  - { step: Validate lines, kind: check, note: invented ones dropped }
  - { step: Post once, kind: check, note: one review per commit }
pipelineCaption: "The model writes comments and nothing else. Code decides what it sees, which comments are real, and whether anything is posted."
decisions:
  - decision: How it runs
    alternatives: A GitHub Action in each repo (first version)
    chose: A GitHub App with a web service and a worker
    evidence: one key, one prompt, one dashboard; the Action copied all three into every repo
  - decision: Comment format
    alternatives: One summary comment per PR (first version)
    chose: Inline comments, each line number checked against the diff
    evidence: a comment on the wrong line is worse than none
  - decision: Slow work
    alternatives: Review inside the webhook request; Redis + Celery
    chose: Reply at once, queue the job as a Postgres row
    evidence: GitHub waits ~10 s, a review takes 30 s+; one fewer service to run
  - decision: Model
    alternatives: "GLM-5.3 free (first pick); OpenRouter’s random free router"
    chose: Nemotron 3 Ultra, free tier
    evidence: GLM was rate-limited upstream; a random model can’t be measured
  - decision: Request budget
    alternatives: One model request per file
    chose: Several files per request, riskiest first
    evidence: the free tier allows 50 requests a day
  - decision: Context
    alternatives: Diff only; a code index or tree-sitter
    chose: git grep for usages of changed functions
    evidence: catches a broken caller, any language, no build step
  - decision: Re-reviews
    alternatives: Review the whole PR on every push
    chose: Review only lines new since the last review
    evidence: never repeats itself; an empty push costs no model call
stack:
  - Python
  - FastAPI
  - PostgreSQL (Supabase)
  - GitHub App API
  - OpenRouter
  - Railway
  - GitHub Actions
links:
  - label: Live service
    href: https://vibereview-production.up.railway.app/
  - label: See it review a PR
    href: https://github.com/labdhiamitshah/VibeReview/pull/1
  - label: Code
    href: https://github.com/labdhiamitshah/VibeReview
---

### The problem

Reviewers spend time on basic mistakes: a leaked key, a loop that stops too early, a change that breaks another file. AI can catch many of these, but a bot that comments on the wrong line, or posts the same thing twice, gets switched off.

So the AI writes the comments, and ordinary code makes sure they can be trusted.

### 1. Getting the pull request

**Problem:** GitHub waits about 10 seconds for a reply. A review can take 30 or more.

- **First:** a GitHub Action, copied into every repository with its own key and prompt.
- **Considered:** Redis and Celery for the waiting jobs.
- **Now:** **one GitHub App**. It saves the job in Postgres, replies at once, and a worker does the review.

### 2. Preparing the code

**Problem:** the changed lines alone don’t show what breaks elsewhere, and they may contain passwords.

- **Considered:** building a full index of the code.
- **Now:** **a simple search** (git grep) finds where each changed function is used. Known types of secrets are hidden before anything is sent.

### 3. Choosing the AI model

**Problem:** I had 50 free requests a day, so the model had to be free, good and available.

- **First:** GLM-5.3. Good on paper, but its free version was too busy both times I tried it.
- **Rejected:** a free router that picks a random model. You can’t measure that.
- **Now:** **Nemotron 3 Ultra**, which caught all 6 planted bugs. Several files share one request.

### 4. Checking the comments

**Problem:** AI models invent line numbers.

- **First:** one summary comment, with no lines at all.
- **Now:** the AI sees the **real line numbers**, and code drops any comment on a line that isn’t in the change.

### 5. Posting, and reviewing again

**Problem:** if the worker crashes halfway, a second one could post the same review twice.

- **First:** every push reviewed everything again and repeated old comments.
- **Now:** **one review per commit**. Before posting again, it looks for its own earlier review. After a new push, it reviews only the new lines.

> The model writes the comments. Everything that makes them trustworthy is ordinary code around it.
