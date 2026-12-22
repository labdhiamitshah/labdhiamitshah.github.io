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

## The problem

Code review spends senior attention on basic issues: a hardcoded credential, an unguarded `None`, a function signature change that breaks a caller somewhere else. A model can catch many of these first. But a bot reviewer only earns its place if people can trust it: comments on the right line, little noise, no secrets sent to a third party, no duplicate reviews when something retries, and some evidence that its comments actually help.

## What it does

Install the GitHub App on a repository and open a pull request. Within about a minute it posts one review: inline comments marked high, medium or low, each with a category (bug, security, performance, maintainability), and a summary that says plainly which files it did not review and why. When the PR closes, it records which comments developers acted on: the commented line was edited before merge, or the comment got a 👍.

It runs on Railway as two services, a web service for GitHub’s events and a worker for the reviews, with Postgres on Supabase. The [live service](https://vibereview-production.up.railway.app/) shows public totals only: reviews posted, tokens used and the acted-on rate. A token-protected live view shows each review as it happens.

The [demo pull request](https://github.com/labdhiamitshah/VibeReview/pull/1) shows a real run. Its first two reviews honestly say “model unavailable” for both files, because the free model was down. The third caught the planted bugs: a hardcoded key, SQL injection, an off-by-one loop and a call that passes an argument the function no longer takes.

## How it got here: the trade-offs

### 1. From a script in every repo to one service

**First:** a GitHub Action. It fetched the PR’s diff, called the model and posted a single summary comment. It works, needs no server, and is still in the repository for single-repo use.

**Problem:** every repository needs its own copy of the API key, the prompt and the model choice, and an Action can’t keep anything between runs, so there’s nowhere to record whether comments helped.

**Change:** a GitHub App. One web service receives GitHub’s events, one worker does the reviews, and repositories only install the app. One key, one prompt, one place for metrics.

### 2. From a summary to comments on the exact line

A summary comment makes the developer hunt for what it means. Inline comments are better, but only if the line is right: models invent line numbers, and GitHub rejects a comment on a line that isn’t in the diff.

So the diff is shown to the model as `L12 + code`, with the real line numbers written in, and every comment that comes back is checked against the parsed diff. A comment on a path or line that isn’t in the diff is dropped before posting. If GitHub still rejects the inline comments (for example, the PR moved on mid-review), the findings go into the summary instead of being lost.

### 3. Don’t do slow work inside the webhook

GitHub waits about 10 seconds for a reply to an event; a review takes 30 seconds or more. So the webhook only checks GitHub’s signature, saves a job and replies immediately. A separate worker does the review.

**Why Postgres as the queue, not Redis and Celery:** at a few reviews a minute, a job can just be a database row. A unique key on (repo, PR, commit) makes a duplicate event a no-op, and `FOR UPDATE SKIP LOCKED` hands each job to exactly one worker. The trade-off is far lower throughput than a real message broker, which doesn’t matter at this scale, in exchange for one fewer service to run and pay for.

### 4. Choosing a model I could actually use

I’m on free tiers, which allow 50 model requests a day.

- **First pick: GLM-5.3**, chosen for coding benchmarks and its JSON mode, which guarantees well-formed replies. Its free tier was rate-limited upstream both times I tried it, and a model that isn’t available reviews nothing.
- **Rejected: OpenRouter’s free auto-router.** It sends each request to a random model, so quality can’t be measured or compared.
- **Now: Nemotron 3 Ultra (free).** It caught all six planted bugs in my evaluation with no comments on the clean cases. It has no JSON mode, so every reply is validated, and a malformed one is reported as “not reviewed” rather than posted.

Because requests are the scarce resource, several files share one request: files are ordered by risk (source before tests and docs, bigger changes first) and packed into batches. **The cost:** one malformed reply loses a whole batch, and the summary says so.

### 5. Context beyond the diff

A diff alone can’t show that a changed function signature breaks a caller in another file. I considered building a code index or using tree-sitter, but chose something simpler: for each function the PR changes, `git grep` finds its usages in a shallow checkout of the PR’s commit, and short excerpts go to the model as read-only evidence. It works for any language with no build step. The trade-off is that matching by name can pick up unrelated code with the same name. The model mostly filters those out.

### 6. Re-reviews that don’t repeat themselves

**First:** every push re-reviewed the whole PR, so the same findings could be posted again on every push.

**Change:** only lines added since the last reviewed commit are marked as new; everything else is shown as context. A push that adds nothing costs no model call.

**What that broke, and the fix:** if a review only partly succeeded (the model failed on some files), the next review treated that commit as fully reviewed and skipped the files that were never looked at. Now a partial review isn’t posted while retries remain, and files a posted review didn’t cover are carried into the next review in full.

### 7. One review per commit, even when things crash

A worker can die halfway through a review, and a second worker then picks the job up. Without care, that posts the same review twice. Each guard covers a different failure:

- Each job has a time-limited lease. A worker renews it before every model call and before posting, and stops if its job has been taken over.
- The GitHub review id is saved right after posting, so a job that is picked up again knows it’s already done.
- If the worker crashed between posting and saving that id, the retry looks for its own review on that commit and adopts it instead of posting again.

### 8. Treating the diff as untrusted

- **Secrets never reach the model.** Anything that looks like a credential is redacted from everything sent. If the PR adds a secret, a fixed rule comments on it, and the model’s own comment on that line is dropped.
- **Prompt injection.** A PR can contain text written to manipulate the model. The model has no tools, and its output is only ever parsed into comments. Mentions, links, images and HTML are neutralised before posting, so a crafted PR can’t make the bot ping people or post links under its name.
- **Provider errors stay private.** They go to logs, never onto a PR.

## How I check it

- **A planted-bug evaluation:** eight small diffs, six with a known bug (a removed parameter with a live caller, SQL injection, a hardcoded secret, an off-by-one, a `None` dereference, a mutable default argument) and two clean ones. A bug counts as caught if a comment lands within one line of it. A model or prompt change only ships if it doesn’t make these results worse.
- **Tests never call a model or the live database.** A scripted fake stands in for the model, GitHub is faked, and queue behaviour (duplicates, locking, lease recovery, retries, migrations) runs against a throwaway local Postgres. CI runs all of it on every push.
- **In production, the number that matters is how many comments developers acted on**, not cost per review. A cheap reviewer nobody listens to is worthless.

## What’s limited

- Eight evaluation cases catch regressions; they don’t prove accuracy on real code.
- So far it has reviewed my own demo PRs, so there is no real acted-on data yet.
- Finding usages by name can match unrelated code with a common name.
- On the free tier, prompts may be logged by the model provider, so it shouldn’t be installed on private or company code without switching to a paid, no-retention model.

## What I took from it

> The model writes the comments. Everything that makes them trustworthy is ordinary code around it.
