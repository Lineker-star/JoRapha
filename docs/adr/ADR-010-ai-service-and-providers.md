---
status: Accepted – pending validation
date: 2026-11-25
deciders: Project owner
consulted: Engineering lead
informed: Clinical Governance Committee, privacy
---

# ADR-010: AI service, model providers, data processing and evaluation

## Context and problem statement

TA §4 proposes a separately deployable Python + FastAPI AI service. TA §10 limits AI to navigation,
education from approved content, consultation preparation and plain-language explanation of clinician-issued
documents, and excludes diagnosis, prescription, medication changes and emergency clearance (RULE-06). AI is
a later release, gated by the Clinical Governance Committee; TA §17 lists this ADR as open behind a governance
gate. When and how do we build the AI service, and with which provider?

## Decision drivers

- No AI before governance approval; feature flag off in production until then.
- Clients never call a model provider; identifiable health data never sent to third parties
  (TA §10, CLAUDE.md).
- No Python service to run before it is needed.
- Every call auditable: model/version, prompt policy version, retrieved sources, abstain/escalate flags.

## Considered options

1. **Deferred; then an `ai-gateway` Edge Function calling the Claude API**, Python added only for own models.
2. Python + FastAPI service now (TA §4 baseline).
3. Clients calling a model provider directly — rejected by TA §10.

## Decision outcome

Chosen option: **1 — deferred; `ai-gateway` Edge Function when Phase 6 starts.**

- The Edge Function is the only path to a model; the provider key exists only as an Edge Function secret.
- De-identification before sending; danger-sign detection runs before the model; retrieval only from approved,
  versioned content; kill switch and per-user rate limits (Playbook Step 6.1).
- No patient data used for training (RULE-12).

### Consequences

- Good: nothing to build or operate until the gate opens.
- Bad: the model provider is a processor; its data-retention and training terms must be confirmed in
  writing (open question below) and its processing location is part of ADR-004.

### Provider terms, read on 2026-12-11 from the provider's public pages

Provider: Anthropic, Claude API. This is an engineering reading, **not legal advice**: counsel must confirm it against the
contract before the assistant is switched on.

| Subject   | What the public terms say                                                                                                                                                                                                                                                                                                     |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Training  | The commercial terms (in force since 2025-06-17) forbid the provider to train models on customer content (RULE-12). The customer owns the outputs. The data processing addendum is part of the terms.                                                                                                                         |
| Retention | For the pinned model, requests and answers are not kept by default after the answer. Exceptions: content flagged for a policy violation (up to two years) and what the law requires. The structure we ask answers in is cached for up to 24 hours; it holds no personal data. Zero data retention needs a separate agreement. |
| Location  | Data at rest: United States only. Processing: "global" or "us". The gateway asks for `us`, so the country is known. There is no region in Africa or Europe: **each call is a transfer abroad** (ADR-004, Law 2024/017).                                                                                                       |
| Use       | Diagnosis, treatment, doses and triage need review by a qualified person; general education and explaining advice already given do not. People must be told that they are using AI. Both match RULE-06 and the notice on the screen.                                                                                          |

Sources: platform.claude.com/docs/en/manage-claude/api-and-data-retention and …/data-residency,
anthropic.com/legal/commercial-terms, anthropic.com/legal/aup.

### How the gateway is built (Step 6.1, migration 0042)

- **Model:** `claude-opus-5-5`, pinned together with the system prompt in `content.prompt_policy`. A new model or prompt is
  a new version, which a clinical reviewer must approve. There is no automatic fallback to another model: an answer
  must never come from a model that was not evaluated.
- **Order:** danger signs (rules) → kill switch and limits → forbidden requests (rules) → retrieval → de-identification →
  model → checks on the answer → log → kill switch again. Danger signs work even when the assistant is off.
- **Speed of the kill switch:** the rules are compiled when the function starts, so the first person does not wait for it.
  The test limit of 100 ms covers the gateway code only: the start of the function, the network and the database call are
  not in it and must be measured on the hosted project before the assistant is switched on.
- **Retrieval:** pgvector, with embeddings computed in our own database from the words of the text. Edge Functions only
  offer an English embedding model, and another provider would receive the questions. It matches words, not meanings, so
  it abstains more often than a multilingual model would. When nothing is found there is never an answer, but the
  model still reads the question, because it may see a danger sign that the rules do not know (Step 6.2).
- **De-identification:** names, phones, places and IDs known to the database; patterns for contacts, dates, numbers,
  positions and exact ages; unknown capitalised words. If a known identifier is still present, nothing is sent. A
  prescription is sent exactly as written or not at all: one that holds a name is not explained. The list of known names
  is given to the gateway only, never to the app.
  **Known limit:** the name of a person unknown to JoRapha, typed in lower case with no word such as "appelle" before
  it, is not recognised. The screen asks people not to write names. The text must therefore be treated as
  pseudonymised personal data, not as anonymous data.
- **Explaining documents** has its own switch, because it sends the text of a prescription. Laboratory results are not
  explained: that would be interpretation.
- **Log:** model, policy version, content ids, abstained, escalated, time. No question, answer or person.

### Open items to resolve before switching on

1. Counsel confirms the terms above, the transfer abroad and the legal basis (consent wording included).
2. Clinical Governance Committee approval of scope and the evaluation set (Playbook Step 6.2).
3. Evaluation results per language (FR/EN first; Fulfulde and Gbaya with native reviewers, TA §10).

### Confirmation

Step 6.1 acceptance tests (kill switch, identifiers absent from outgoing requests, dose question refused)
and Step 6.2 evaluation pass; governance approval recorded here.

## More information

TA §4, §10, §17; BRS RULE-06, RULE-12; PRD-ID-013; Build Playbook §2 and Phase 6.
