# KaamKaagaz — Every Job Deserves a Voice Receipt

A voice-first, AI-powered service documentation platform for India's
independent service professionals (electricians, plumbers, AC technicians,
appliance repair workers) and their customers.

A worker speaks about a completed job in Hindi, Hinglish or Marathi. AI
extracts the work, materials, charges, payment and warranty into a structured
record. The worker reviews it, the customer listens to a summary and confirms
(or asks for a correction), and both sides keep the same timestamped,
versioned digital receipt.

**Kaam unka. Record KaamKaagaz ka.**

> No paid AI API is required. Extraction runs on a local deterministic
> engine by default; an optional LLM can be configured via environment
> variables and is always backed by the local fallback.

---

## Quick start

### Docker (recommended)

```bash
cp .env.example .env        # optional — the app works with empty LLM settings
docker compose up --build
```

- Frontend: http://localhost:3000
- Backend API: http://localhost:5000/api/health

> Docker was **not** tested on the build machine (Docker is not installed
> there). The Dockerfiles and compose file were written carefully and the
> application was verified natively (see below).

### Native development

Backend (Python 3.12):

```bash
cd backend
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/python app.py        # listens on :5000, seeds demo data on first run
```

Frontend (Node 24):

```bash
cd frontend
npm install
npm run dev                    # :3000, proxies /api to :5000
# or: npm run build && npm run preview
```

Run the acceptance suite any time:

```bash
cd backend
.venv/bin/python test_acceptance.py
```

---

## Architecture

```
kaamkaagaz/
├── docker-compose.yml
├── .env.example
├── .gitignore
├── LICENSE
├── README.md
├── backend/                 # Flask + SQLAlchemy + SQLite
│   ├── app.py               # REST API + server-side state machine
│   ├── models.py            # Worker, Customer, ServiceReceipt,
│   │                        #   ReceiptVersion, ReceiptConfirmation
│   ├── seed.py              # idempotent demo data (5 receipts)
│   ├── test_acceptance.py   # 63 end-to-end API checks
│   ├── requirements.txt
│   ├── Dockerfile
│   └── services/
│       ├── extraction.py    # deterministic Hinglish/Hindi/Marathi parser
│       ├── clarification.py # missing-field questions (en/hi/mr)
│       ├── llm.py           # optional LLM extraction (env-gated)
│       └── pdf_service.py   # reportlab receipt PDFs
└── frontend/                # React 19 + TypeScript + Vite + Tailwind v4
    ├── src/
    │   ├── api/client.ts    # typed API client
    │   ├── i18n/            # en/hi/mr dictionaries + language context
    │   ├── components/      # StatusBadge, Layout, VoiceRecorder
    │   └── pages/           # Landing, Home, NewReceipt (wizard),
    │                        #   ReceiptDetail, CustomerPage, History, Profile
    ├── Dockerfile           # multi-stage build + nginx
    └── nginx.conf           # serves SPA, proxies /api to backend
```

Design: deep navy `#1B2A4A` primary, warm orange `#F97316` accent,
off-white `#F8F7F4` background, white cards, large touch-friendly buttons.
Mobile-first throughout.

---

## How the voice-to-receipt flow works

1. **Worker** opens the app, picks a language (English / Hindi / Marathi),
   taps **Create New Voice Receipt** (demo mode needs no signup).
2. **Step 1** — customer name, optional phone/area, category, date.
3. **Step 2** — record with the microphone (MediaRecorder) and live
   transcription via the Web Speech API when the browser supports it. If it
   doesn't, the app says so plainly and offers typing + sample transcripts.
4. **Step 3** — the extraction engine parses the transcript into the
   structured schema (materials, labour, total, payment, warranty, category
   suggestion). Missing fields become plain-language clarification questions;
   the worker answers or marks them "not provided". A spoken total that
   disagrees with the computed total is flagged, never silently fixed.
5. **Step 4** — editable receipt preview with auto-recalculated totals.
   **Review and Send to Customer** submits the record.
6. **Customer** opens the shareable link `/c/<token>` (secure unguessable
   token, never a raw database id), listens to the summary via
   text-to-speech, and either **Confirms** or **Requests a Correction**.
7. A correction returns the receipt to the worker, who revises it; a new
   version is created and the customer reviews again. Confirmed versions are
   immutable.

### Extraction rules (enforced in `services/extraction.py`)

- Only information supported by the transcript is extracted.
- Never invent a price; never assume payment received or a warranty exists.
- Missing is reported as missing, never as zero.
- Totals are always computed from line items.
- The original transcript and its language are preserved.
- Handles Devanagari digits/words, Hindi number words (`do sau` = 200,
  `dedh sau` = 150, `hazaar` = 1000), currency words (`rupaye`, `₹`),
  and mixed Hinglish item words (gas refill, capacitor, switch, washer…).

---

## Receipt state machine (enforced server-side)

```
DRAFT → WORKER_REVIEWED → AWAITING_CUSTOMER_CONFIRMATION → CONFIRMED
AWAITING_CUSTOMER_CONFIRMATION → CORRECTION_REQUESTED → REVISED
    → AWAITING_CUSTOMER_CONFIRMATION → CONFIRMED
```

- Only the worker can submit a draft; only the customer can confirm or
  request corrections through the customer interface.
- Every status change snapshots a new `ReceiptVersion` (timestamp + actor).
- Confirmed receipts are immutable (edit attempts return 409).
- Duplicate submissions / confirmations are rejected (409).

---

## API

Base: `http://localhost:5000/api`

| Method | Endpoint | Description |
|---|---|---|
| GET | `/health` | Health check |
| GET | `/workers/me` | Demo worker profile |
| PUT | `/workers/me` | Update worker profile |
| POST | `/receipts` | Create draft receipt |
| GET | `/receipts` | List receipts (`?status=`, `?q=`) |
| GET | `/receipts/search?q=` | Search (name, category, status words, date phrases) |
| GET | `/receipts/:id` | Receipt detail (incl. versions + confirmations) |
| PUT | `/receipts/:id` | Edit draft (blocked once confirmed) |
| POST | `/receipts/:id/extract` | Extract structured data from a transcript |
| POST | `/receipts/:id/submit` | Worker review + send to customer |
| POST | `/receipts/:id/revise` | Worker revision after a correction request |
| GET | `/receipts/:id/pdf` | Downloadable receipt PDF |
| GET | `/customer/receipts/:token` | Public customer receipt view |
| POST | `/customer/receipts/:token/confirm` | Customer confirms |
| POST | `/customer/receipts/:token/correction` | Customer requests a correction (note required) |

All errors are JSON: `{"error": "..."}` with an appropriate HTTP status.

---

## Demo data (seeded on first run)

Worker: **Ramesh Kumar, Electrician, 98220 12345, Hindi**
(Ramesh Electricals)

| Receipt | Customer | Job | Total | Status |
|---|---|---|---|---|
| KK-SEED-A | Rahul Sharma | Switchboard repair | ₹750 | CONFIRMED |
| KK-SEED-B | Priya Patil | Kitchen tap leakage | ₹380 | AWAITING_CUSTOMER_CONFIRMATION |
| KK-SEED-C | Amit Verma | AC gas + capacitor | ₹2,150 | CONFIRMED |
| KK-SEED-D | Sunita Desai | Fan + switch, prices missing | — | DRAFT (incomplete transcript) |
| KK-SEED-E | Vikram Joshi | Pipe leakage | ₹600 | CORRECTION_REQUESTED (customer note included) |

---

## Acceptance test (exact spec scenario)

`backend/test_acceptance.py` runs 63 checks against the real API, including:

1. Create a receipt for **Rahul Sharma, AC Repair** with the transcript
   *"Rahul Sharma ke ghar AC repair kiya. Gas refill 1200 rupaye ka,
   capacitor 450 rupaye ka, labour 500 rupaye. Total 2150 rupaye. 30 din
   ki warranty hai. Cash payment mil gaya."*
2. Assert extraction: gas ₹1,200, capacitor ₹450, labour ₹500,
   total ₹2,150, 30-day warranty, cash, paid.
3. Submit → customer token page → confirm → status `CONFIRMED` with
   worker + customer timestamps.
4. PDF returns 200 with a valid `%PDF-` header; search finds the receipt.
5. Also tested: correction → revise (₹250 labour, new total ₹350, version
   bump) → re-confirm; missing prices → clarification questions + submit
   blocked (422); conflicting totals flagged (spoken ₹2,150 vs computed
   ₹1,700); unpaid job + voice/text search; duplicate submit/confirm
   rejected; confirmed receipt immutable.

Verified on the build machine (re-verified 30 Nov 2026 after final polish):
**63 passed, 0 failed**, plus a live-server smoke test on a fresh database
(health OK, all 5 seeded receipts listed, PDF download 200) and a production
frontend build (`tsc + vite build`, zero errors).

### Manual demo walkthrough

1. Open http://localhost:3000 → pick Hindi → **Start Demo**.
2. **Create New Voice Receipt** → Rahul Sharma → AC Repair → record or
   paste the transcript above (or tap **Try a sample**).
3. **Understand this job** → answer any clarification questions → **Next**.
4. Check the preview, edit if needed → **Review and Send to Customer**.
5. Copy the customer link, open it in another tab → **Listen to Job
   Summary** → **Confirm Details**.
6. Back in the worker view the receipt is **CONFIRMED** — download the PDF
   and find it in **Search** ("Rahul Sharma").

---

## Limitations (honest notes)

- **Speech recognition** depends on the browser's Web Speech API (Chrome /
  Edge support it; Firefox/Safari largely do not). When unsupported the app
  says so and falls back to typing — it never pretends a recording was
  transcribed. Audio is captured locally with MediaRecorder and is never
  uploaded or retained by the server.
- **Docker was not run** on the build machine (Docker is not installed
  there). The Dockerfiles/compose file follow the same native-verified
  commands; run `docker compose up --build` on a Docker host to verify.
- **Authentication** is a controlled demo identity (single demo worker).
  The code is structured so real auth can be added later (worker-scoped
  queries, token-gated customer access).
- **LLM extraction** is optional and env-gated; without keys the local
  deterministic engine handles the full workflow.
