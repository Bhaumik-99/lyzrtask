# Tarnfield Commercial Insurance — Underwriting Intake & Triage Workbench

An operational commercial Property & General Liability underwriting workbench built for **Tarnfield Commercial Insurance** (mid-market US commercial lines, distributed through independent brokers).

**Core Principle:** Agents do the first read, extraction, reconciliation, PAS clearance, appetite scoring, and RFI drafting. **A credentialed human underwriter makes every Quote, Decline, or Refer decision.** Every source document, agent step, human edit, and decision rationale is recorded in an append-only, SHA-256 hash-chained regulatory audit ledger.

---

## What Is Built

### 1. Real 4-Agent Underwriting Pipeline (`src/lib/agents/`)
Each submission is processed by four specialized agents invoking real TypeScript tools over actual uploaded PDF applications, XLSX/CSV Statement of Values (SOV) spreadsheets, carrier loss runs, and broker cover emails:

1. **Intake & Extraction Agent (`intake-extractor`)**
   - Tools: `parse_submission_documents()`, `parse_sov_workbook()`, `extract_and_reconcile_fields()`
   - Extracts ACORD 125/140 fields, parses multi-row Excel/CSV SOV schedules into COPE records (Construction, Occupancy, Protection Class, Exposure/Year Built/Roof Year/Sprinklers/CAT Zone), parses carrier loss runs, attaches exact document provenance to each field, and cross-reconciles discrepancies (e.g., cover note TIV vs. summed SOV TIV; "no losses" claim vs. carrier loss runs).
2. **Appetite, PAS & Hazard Agent (`appetite-evaluator`)**
   - Tools: `query_policy_admin_system()`, `evaluate_appetite_and_authority()`
   - Queries Tarnfield's Policy Admin System (PAS) stand-in by FEIN and normalized insured name for **Broker Clearance conflicts**, active renewals, or prior declinations, then evaluates NAICS eligibility, TIV & single-location concentration limits, Tier 1 coastal / hail corridor exposure, and 5-year loss ratios against Tarnfield's live versioned Appetite Guide (`UW-GUIDE-2026.2`).
3. **Completeness & Broker RFI Agent (`completeness-checker`)**
   - Tools: `check_completeness_and_draft_rfi()`
   - Separates **Hard Blockers** (missing 5-year loss runs, missing COPE roof/sprinkler data, missing BOR letter, unresolved discrepancies) from **Binding Subjectivities** (unsigned ACORD 125), and drafts a tailored broker follow-up email for Underwriting Assistant review (never auto-sent).
4. **Underwriting Triage & Recommendation Agent (`triage-synthesizer`)**
   - Tools: `synthesize_underwriting_brief()`
   - Compiles a non-binding **Underwriting Decision Brief** (`QUOTE`, `REQUEST_INFO`, `REFER`, or `DECLINE`), authority tier routing (`UW` / `SENIOR_UW` / `CUO`), indicative terms/subjectivities, and rule citations.

**Live LLM & Deterministic Fallback Transparency:**
- Supports **Anthropic Claude**, **OpenAI GPT-4o**, and **Google Gemini** via multi-turn native tool-calling loops (`src/lib/agents/llm.ts`). Configure via `.env.local` or live in-memory inside the **Agent Runtime** view (`/agents`).
- When no API key is configured, the exact same 4 agents and real PDF/XLSX parsers execute in a transparent **Deterministic Fallback Mode** (explicitly labeled in the UI and audit records).

### 2. Daily Workbench for Assistants, Underwriters, CUO & Compliance
- **Inbox & Triage Queue (`/`)**: Filterable operational queue with real PDF/XLSX/CSV upload (`Ingest Submission`) that hashes attachments (SHA-256) and runs the 4-agent pipeline on ingest.
- **Submission Workspace (`/submissions/[id]`)**:
  - **Brief & Decision**: Cross-document discrepancy alerts, PAS clearance banner, non-binding agent recommendation, rule-by-rule appetite scorecard, and **Role-Enforced Human Decision Panel**.
  - **Extracted Data & SOV**: Inline document provenance citations, human field verification/editing (with mandatory audit reason), full COPE SOV schedule table, and 5-year loss run ledger.
  - **Documents & RFI**: Downloadable source files with SHA-256 digests, raw parsed text inspector, Hard Blockers vs. Subjectivities checklist, and editable Broker RFI composer.
  - **Agent Trace**: Glass-box view of all 4 agents, tool call inputs/outputs JSON, timing, model/engine ID, and token usage.
  - **Audit Record**: Submission-level chronological hash-chained ledger + one-click **Regulatory Audit Packet** export (PDF and JSON).
- **Policy Admin System Stand-In (`/pas`)**: Active policies, open broker clearance filings, prior declinations, and one-click `Sync to PAS` integration from the workbench.
- **Appetite Guide & Authority Matrix (`/appetite`)**: Live rules evaluated by Agent 2, standardized declination reason codes (`DEC-01`–`DEC-07`), and CUO/Senior UW threshold editing (audited).
- **Audit & Compliance (`/audit`)**: Global SHA-256 hash-chain integrity verifier, override analytics, autonomous-decision invariant (`0`), and regulatory packet downloads.

### 3. Role-Based Authority Enforcement (Operator Switcher in Left Rail)
Switch between 5 realistic Tarnfield personas to verify governance:
- **Priya Patel (`UA`)**: Can verify/edit fields, resolve discrepancies, send Broker RFIs, sync to PAS, and route to UW — **cannot Quote/Decline/Refer**.
- **Elena Rostova (`UW` — $10M TIV Auth)**: Can directly Quote in-appetite files <= $10M TIV; **blocked by Authority Guardrail** on files exceeding $10M or triggering Senior UW rules (guided to Refer).
- **Marcus Vance (`SENIOR_UW` — $25M TIV Auth)**: Can decide referred files up to $25M TIV, restricted classes, and Tier 1 coastal risks.
- **Dana Whitfield (`CUO` — $100M TIV Auth)**: Full underwriting authority and Appetite Guide governance.
- **David Okonkwo (`COMPLIANCE`)**: Read-only compliance inspection, hash-chain verification, and regulatory audit packet export.

---

## Sample Submissions Included (`sample-data/`)

Real `.pdf` applications, `.pdf` carrier loss runs, `.xlsx` SOV workbooks, and broker cover emails are generated via `npm run generate:samples` and seeded automatically on first run:

| Submission ID | Insured | Key Scenario Demonstrated |
|---|---|---|
| `SUB-2026-0418` | Heartland Precision Machining LLC | Clean **Quote Candidate** (Preferred NAICS `332710`, $7.8M TIV, 100% sprinklered, 3.1% LR, Line UW authority). |
| `SUB-2026-0419` | Coastal Cold Storage Partners LP | **Refer (Authority + Discrepancy + Coastal CAT)**: Cover note says $18.5M TIV & "no losses over $25k", but Excel SOV sums to **$22.65M** and PDF loss run reveals a **$185K** open ammonia/spoilage claim. |
| `SUB-2026-0420` | Summit Hospitality Group Inc. | **Request Info (Broker RFI)**: Only 3 years of loss runs (5 required), Loc #4 missing roof year & sprinkler data, unsigned ACORD 125. |
| `SUB-2026-0421` | Apex Pyrotechnics & Event Staging Corp. | **Decline Candidate**: Prohibited explosives/pyrotechnics class (`APP-PROH-03`) + $620K open GL injury reserve. |
| `SUB-2026-0422` | Red Oak Logistics & Distribution LLC | **PAS Broker Clearance Conflict**: Lockton submission collides with an open Gallagher filing (`PAS-SUB-88391`) in Tarnfield PAS (`PAS-CLR-01`). |
| `SUB-2026-0423` | Great Lakes Specialty Foods Inc. | **Closed Quoted File**: Pre-completed end-to-end record (PAS sync `PAS-SUB-88412` + Senior UW Marcus Vance sign-off) for immediate Compliance inspection. |

---

## Quick Start

**Requirements:** Node.js `>= 22.5` (uses built-in `node:sqlite`, zero native C++ build dependencies).

```bash
# 1. Install dependencies
npm install

# 2. (Optional) Configure an LLM API key for live multi-turn tool-calling agents
cp .env.example .env.local
# Edit .env.local to set ANTHROPIC_API_KEY, OPENAI_API_KEY, or GEMINI_API_KEY

# 3. Run end-to-end automated pipeline & governance verification
npm run verify

# 4. Start the workbench
npm run dev
# Open http://localhost:3000
```

---

## Deploying to Vercel or Render

### Deploy on Vercel
This repository includes [vercel.json](vercel.json), `"engines": { "node": "22.x" }`, and `outputFileTracingIncludes` in [next.config.ts](next.config.ts) so `sample-data/**` PDFs and XLSX workbooks are bundled into serverless API functions automatically.

1. Import `https://github.com/Bhaumik-99/lyzrtask` in the Vercel Dashboard.
2. Keep the detected **Next.js** framework preset (Node.js `22.x` is picked up automatically from `package.json`).
3. *(Optional)* Add one LLM provider key under **Environment Variables** (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, or `GEMINI_API_KEY`) to run live multi-turn LLM tool-calling loops. Without a key, the app runs out-of-the-box in Deterministic Fallback mode.
4. Click **Deploy**.
   - *Note on Vercel serverless storage:* SQLite runs in `/tmp/tarnfield-data/tarnfield.sqlite` and auto-seeds on cold start from bundled `sample-data/`. For permanent multi-instance persistence across cold starts, point `src/lib/db.ts` at Postgres/Turso or deploy on Render with a Persistent Disk.

### Deploy on Render (Blueprint)
This repository includes [render.yaml](render.yaml), [.node-version](.node-version) (`22`), and a `/api/health` readiness endpoint.

1. In the Render Dashboard, choose **New → Blueprint** and connect `https://github.com/Bhaumik-99/lyzrtask`.
2. Render automatically reads `render.yaml` (`npm ci && npm run build`, `npm run start:render`, Node `22.17.1`, health check `/api/health`).
3. *(Optional)* Supply `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, or `GEMINI_API_KEY` when prompted for env vars.
4. *(Optional persistent disk on paid plans)* Uncomment the `disk:` block and `TARNFIELD_DB_PATH=/var/data/tarnfield.sqlite` in `render.yaml` to retain all decisions, uploaded files, and audit events across deploys.

---

## Assumptions & Design Decisions

1. **Coexistence with Existing PAS:** Tarnfield operates an existing Policy Admin System; rather than replacing it, this workbench sits between the shared broker inbox and the PAS — querying PAS during intake for clearance/history and pushing verified intake + decision data via an explicit human-triggered `Sync to PAS` action.
2. **Human Decisioning Invariant:** Agents cannot transition a submission to `QUOTED` or `DECLINED`, and cannot email brokers autonomously. Every quote/decline/refer decision requires a named credentialed persona, written rationale (>= 12 chars), authority-matrix validation, and explicit override justification whenever the human departs from the agent's recommendation.
3. **Structured Appetite Guide Governance:** Appetite rules, NAICS tiers, COPE/CAT thresholds, and authority limits live in versioned structured configuration (`UW-GUIDE-2026.2`) rather than inside unstructured prompts, so deterministic rule checks and citations remain repeatable and auditable across model upgrades.
4. **Document Extraction & Provenance:** Sample and uploaded PDFs are parsed via `unpdf` and Excel/CSV SOVs via `xlsx` (SheetJS). In production with scanned/faxed ACORD PDFs, an OCR/vision layer (e.g., AWS Textract / Gemini multimodal) would sit ahead of `extractTextFromPdfBuffer` while keeping the same SHA-256 provenance schema.
5. **Persistence & Deployment:** Uses built-in `node:sqlite` (`data/tarnfield.sqlite` locally, falling back to `/tmp/tarnfield.sqlite` on read-only serverless filesystems). For multi-instance production deployment, the narrow repository layer in `src/lib/db.ts` swaps cleanly to PostgreSQL + S3 object storage for raw attachments.
6. **Authentication Stand-In:** The left-rail operator switcher stands in for SSO/RBAC (e.g., Okta/Entra ID mapped to underwriting authority grants) so evaluators can test UA, Line UW, Senior UW, CUO, and Compliance workflows without logging in and out.
7. **Target Premium & Loss Ratio Proxy:** When 5-year historical expiring premiums are not separately attached on loss runs, 5-year loss ratio is computed conservatively as `Total Incurred / (Target Annual Premium × Years Provided)` and flagged transparently in the scorecard.
