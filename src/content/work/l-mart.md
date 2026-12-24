---
order: 3
project: "L-Mart · AI loyalty operations"
title: "An AI analyst that can investigate and propose, but never decide"
summary: "A model investigates why a loyalty programme is slipping and drafts a campaign. Deterministic policy code checks it twice, a person approves the exact content, and everything lands in an audit log."
kind: Personal project
period: "Sep 2026 – present"
ownership: "Personal project — design, build, evaluation"
status: Live
proof:
  - policy checked twice
  - hash-bound approvals
  - 216 tests
tldr:
  - "Problem: once a model can act, not just answer, the real question is what it should be allowed to do on its own."
  - "Decision: the model only asks questions and interprets answers; typed tools, policy code and a human approval decide everything else."
  - "Result: a working agent loop with approvals and audit; graded against causes I planted and measured first — 14/22 on its first scored run."
metrics:
  - value: "+18.7 pp"
    label: largest planted cause, measured by ablation
  - value: "14 / 22"
    label: agent’s first scored run — a baseline
  - value: "0.955"
    label: recall@3, date-aware policy retrieval
  - value: "216"
    label: automated tests, none calls a model
pipeline:
  - { step: Plan, kind: model }
  - { step: Typed tools, kind: step, note: 11 SQL metrics }
  - { step: Findings, kind: model }
  - { step: Policy check, kind: check, note: runs twice }
  - { step: Human approval, kind: check, note: bound to content }
  - { step: Execute, kind: check, note: idempotent }
  - { step: Audit log, kind: check, note: append-only }
pipelineCaption: "The model works in the dashed steps. Everything after its findings is code or a person."
decisions:
  - decision: Data access
    alternatives: Let the model write SQL
    chose: One registry of 10 typed tools over 11 hand-written SQL metrics
    evidence: every number traces to a query I can test
  - decision: Business rules
    alternatives: Put the rules in the prompt
    chose: Rules in one code module, checked at proposal and again at execution
    evidence: unit-tested; policy docs generated from the same module
  - decision: Approval
    alternatives: Approve a request id
    chose: Approve a hash of the proposal’s content
    evidence: editing after approval invalidates it
  - decision: Serverless runs
    alternatives: One long request per investigation
    chose: One model turn per request, state rebuilt from Postgres
    evidence: fits the 60 s limit; runs resume and replay
  - decision: Ground truth
    alternatives: Trust the causes I designed
    chose: Measure each planted cause by counterfactual ablation
    evidence: points expiry measured as noise → red herring
  - decision: Policy retrieval
    alternatives: Plain vector search
    chose: Filter by country and dates first, then fuse full-text and vector
    evidence: recall@3 0.955 on 22 questions
stack:
  - Python
  - FastAPI
  - PostgreSQL + pgvector (Supabase)
  - Supabase Auth
  - Model Context Protocol
  - Next.js
  - Claude and OpenAI-compatible APIs
links:
  - label: Live demo
    href: https://ai-loyalty-chi.vercel.app
linkNote: "The code is in a private repository."
---

### The problem

An AI that only answers can be wrong. An AI that also acts can send the wrong offer to thousands of customers. So the real question is: what should it be allowed to do on its own?

L-Mart is a made-up retailer I built to work that out. My rule: the AI asks questions and explains the answers. Code and people decide the rest.

### 1. Tool calling

**Problem:** an AI writing its own SQL can join tables wrongly and return a number that looks right.

- **Considered:** letting it write SQL.
- **First:** strict mode, where the AI provider forces the inputs to be valid. It rejected my tools as too complex.
- **Now:** **10 fixed tools**, and my own code checks every input. If one is wrong, the AI is told which field to fix and tries again. Only one tool can write anything, and it only saves a draft.

### 2. Reading the policies

**Problem:** an old policy looks almost the same as the new one, so a normal search can pick the wrong one.

- **First:** the right policy was in the top 3 for 16 of 22 questions.
- **Now:** **country and date are filtered first**, then keyword and meaning-based search are combined. That found 21 of 22.

### 3. Running the agent

**Problem:** an investigation takes many steps, but the hosting stops any request after 60 seconds.

- **Considered:** one long loop, or a framework like LangGraph.
- **Now:** **one step per request**, saved in Postgres. If something crashes, it continues from the last step.

### 4. Checking the campaign

**Problem:** rules in a prompt are suggestions. The AI can ignore them.

- **Considered:** writing the rules in the prompt.
- **Now:** **rules in code**: discount limits by tier, 2 contacts a week, audience size and a control group. They run when the draft is made and again before sending.

### 5. Human approval

**Problem:** someone approves a 10% offer, then it is changed to 20%. Is it still approved?

- **Considered:** approving the request itself.
- **Now:** the approval is **locked to the exact content**. Change the offer and it no longer counts. A retry can’t send it twice.

> The useful question isn’t whether the model is smart enough. It’s which decisions it should never be the one making.
