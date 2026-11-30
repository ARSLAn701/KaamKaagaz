"""KaamKaagaz backend — Flask REST API.

State machine (enforced here, server-side; the frontend can never change a
status directly):
    DRAFT -> WORKER_REVIEWED -> AWAITING_CUSTOMER_CONFIRMATION -> CONFIRMED
    AWAITING_CUSTOMER_CONFIRMATION -> CORRECTION_REQUESTED -> REVISED
        -> AWAITING_CUSTOMER_CONFIRMATION -> CONFIRMED
Confirmed versions are immutable. Every status change snapshots a new
ReceiptVersion with a timestamp and actor. Duplicate submissions are
rejected with 409.
"""
import io
import os
import re
import secrets
from datetime import date

from flask import Flask, jsonify, request, send_file
from flask_cors import CORS

from models import (db, utcnow, Worker, Customer, ServiceReceipt,
                    ReceiptVersion, ReceiptConfirmation,
                    STATUS_DRAFT, STATUS_WORKER_REVIEWED, STATUS_AWAITING,
                    STATUS_CONFIRMED, STATUS_CORRECTION_REQUESTED,
                    STATUS_REVISED, CATEGORIES, PAYMENT_STATUSES,
                    PAYMENT_METHODS)
from services import extraction as extraction_mod
from services.clarification import generate_questions
from services.llm import extract_with_llm
from services.pdf_service import build_receipt_pdf

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.path.join(BASE_DIR, "kaamkaagaz.db")

app = Flask(__name__)
app.config["SQLALCHEMY_DATABASE_URI"] = os.environ.get(
    "DATABASE_URL", f"sqlite:///{DB_PATH}")
app.config["SQLALCHEMY_TRACK_MODIFICATIONS"] = False
CORS(app, resources={r"/api/*": {"origins": "*"}})
db.init_app(app)


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def err(message, code=400):
    return jsonify({"error": message}), code


def get_demo_worker():
    worker = Worker.query.order_by(Worker.id).first()
    return worker


def snapshot_version(receipt, created_by):
    version = ReceiptVersion(
        receipt_id=receipt.id,
        version_number=receipt.current_version,
        receipt_snapshot=receipt.snapshot(),
        created_by=created_by,
    )
    db.session.add(version)
    db.session.flush()
    return version


def record_confirmation(receipt, version, confirmed_by, ctype, status, note=None):
    conf = ReceiptConfirmation(
        receipt_id=receipt.id,
        receipt_version_id=version.id if version else None,
        confirmed_by=confirmed_by,
        confirmation_type=ctype,
        confirmation_status=status,
        correction_note=note,
    )
    db.session.add(conf)
    return conf


def next_receipt_number():
    today = date.today().strftime("%Y%m%d")
    count = ServiceReceipt.query.count() + 1
    return f"KK-{today}-{count:04d}"


def _num(value, field):
    if value is None:
        return None
    try:
        v = float(value)
    except (TypeError, ValueError):
        raise ValueError(f"{field} must be a number")
    if v < 0:
        raise ValueError(f"{field} cannot be negative")
    return v


def compute_totals(materials, labour, additional):
    mat_sum = sum(float(m.get("price") or 0) for m in (materials or []))
    total = mat_sum + (labour or 0) + (additional or 0)
    return round(mat_sum, 2), round(total, 2)


def apply_receipt_fields(receipt, data):
    """Apply editable fields from a worker update. Returns error string or None."""
    if "category" in data:
        if data["category"] not in CATEGORIES:
            return f"category must be one of {CATEGORIES}"
        receipt.category = data["category"]
    if "service_date" in data:
        if not re.match(r"^\d{4}-\d{2}-\d{2}$", str(data["service_date"])):
            return "service_date must be YYYY-MM-DD"
        receipt.service_date = data["service_date"]
    if "location" in data:
        receipt.location = (data.get("location") or "")[:200] or None
    if "reported_problem" in data:
        receipt.reported_problem = data.get("reported_problem")
    if "work_performed" in data:
        if not isinstance(data["work_performed"], list):
            return "work_performed must be a list"
        receipt.work_performed = [str(x)[:300] for x in data["work_performed"]]
    if "material_details" in data:
        mats = data["material_details"]
        if not isinstance(mats, list):
            return "material_details must be a list"
        cleaned = []
        for m in mats:
            if not isinstance(m, dict) or not m.get("name"):
                return "each material needs a name"
            price = m.get("price")
            if price is not None:
                try:
                    price = _num(price, "material price")
                except ValueError as e:
                    return str(e)
            cleaned.append({
                "name": str(m["name"])[:120],
                "quantity": m.get("quantity"),
                "unit": str(m.get("unit") or "")[:20],
                "price": price,
            })
        receipt.material_details = cleaned
    try:
        if "labour_charge" in data:
            receipt.labour_charge = _num(data.get("labour_charge"), "labour_charge")
        if "additional_charge" in data:
            receipt.additional_charge = _num(data.get("additional_charge"), "additional_charge")
        if "amount_received" in data:
            receipt.amount_received = _num(data.get("amount_received"), "amount_received")
    except ValueError as e:
        return str(e)
    if "payment_status" in data:
        if data["payment_status"] not in PAYMENT_STATUSES:
            return f"payment_status must be one of {sorted(PAYMENT_STATUSES)}"
        receipt.payment_status = data["payment_status"]
    if "payment_method" in data:
        if data["payment_method"] not in PAYMENT_METHODS:
            return f"payment_method must be one of {sorted(PAYMENT_METHODS)}"
        receipt.payment_method = data["payment_method"]
    if "warranty_duration" in data:
        wd = data.get("warranty_duration")
        if wd is not None:
            try:
                wd = int(wd)
            except (TypeError, ValueError):
                return "warranty_duration must be an integer"
            if wd < 0:
                return "warranty_duration cannot be negative"
        receipt.warranty_duration = wd
    if "warranty_unit" in data:
        if data.get("warranty_unit") not in (None, "days", "months"):
            return "warranty_unit must be days or months"
        receipt.warranty_unit = data.get("warranty_unit")
    if "warranty_terms" in data:
        receipt.warranty_terms = data.get("warranty_terms")
    if "original_transcript" in data:
        receipt.original_transcript = data.get("original_transcript")
    # totals always recomputed from line items; a total exists only when at
    # least one priced line item exists — never invent a total from nothing.
    _sub, total = compute_totals(receipt.material_details, receipt.labour_charge,
                                 receipt.additional_charge)
    has_priced = (any((m.get("price") is not None) for m in (receipt.material_details or []))
                  or receipt.labour_charge is not None
                  or receipt.additional_charge is not None)
    receipt.total_amount = total if has_priced else None
    return None


# ---------------------------------------------------------------------------
# Health / worker
# ---------------------------------------------------------------------------

@app.route("/api/health", methods=["GET"])
def health():
    return jsonify({"status": "ok", "service": "kaamkaagaz-backend"})


@app.route("/api/workers/me", methods=["GET"])
def get_me():
    worker = get_demo_worker()
    if not worker:
        return err("no worker found — run seed.py", 404)
    return jsonify(worker.to_dict())


@app.route("/api/workers/me", methods=["PUT"])
def update_me():
    worker = get_demo_worker()
    if not worker:
        return err("no worker found", 404)
    data = request.get_json(silent=True) or {}
    if "name" in data and data["name"]:
        worker.name = str(data["name"])[:120]
    if "phone" in data:
        worker.phone = str(data.get("phone") or "")[:20] or None
    if "preferred_language" in data:
        if data["preferred_language"] not in ("en", "hi", "mr"):
            return err("preferred_language must be en, hi or mr")
        worker.preferred_language = data["preferred_language"]
    if "service_category" in data:
        if data["service_category"] not in CATEGORIES:
            return err(f"service_category must be one of {CATEGORIES}")
        worker.service_category = data["service_category"]
    if "business_name" in data:
        worker.business_name = str(data.get("business_name") or "")[:120] or None
    db.session.commit()
    return jsonify(worker.to_dict())


# ---------------------------------------------------------------------------
# Receipts — worker side
# ---------------------------------------------------------------------------

@app.route("/api/receipts", methods=["POST"])
def create_receipt():
    data = request.get_json(silent=True) or {}
    worker = get_demo_worker()
    if not worker:
        return err("no worker found — run seed.py", 404)
    customer_name = (data.get("customer_name") or "").strip()
    if not customer_name:
        return err("customer_name is required")
    category = data.get("category") or worker.service_category or "Other"
    if category not in CATEGORIES:
        return err(f"category must be one of {CATEGORIES}")
    service_date = data.get("service_date") or date.today().isoformat()
    if not re.match(r"^\d{4}-\d{2}-\d{2}$", str(service_date)):
        return err("service_date must be YYYY-MM-DD")

    customer = Customer.query.filter_by(name=customer_name).first()
    if not customer:
        customer = Customer(name=customer_name,
                            phone=(data.get("customer_phone") or "")[:20] or None)
        db.session.add(customer)
        db.session.flush()

    receipt = ServiceReceipt(
        receipt_number=next_receipt_number(),
        worker_id=worker.id,
        customer_id=customer.id,
        category=category,
        service_date=service_date,
        location=(data.get("location") or "")[:200] or None,
        original_transcript=data.get("original_transcript"),
        reported_problem=data.get("reported_problem"),
        work_performed=data.get("work_performed") or [],
        material_details=data.get("material_details") or [],
        current_status=STATUS_DRAFT,
        current_version=1,
    )
    problem = apply_receipt_fields(receipt, data)
    if problem:
        db.session.rollback()
        return err(problem)
    db.session.add(receipt)
    db.session.commit()
    snapshot_version(receipt, "worker")
    db.session.commit()
    return jsonify(receipt.to_dict(include_token=True)), 201


@app.route("/api/receipts", methods=["GET"])
def list_receipts():
    status = request.args.get("status")
    q = request.args.get("q", "").strip()
    query = ServiceReceipt.query.order_by(ServiceReceipt.created_at.desc())
    if status:
        if status not in ("DRAFT", "WORKER_REVIEWED", "AWAITING_CUSTOMER_CONFIRMATION",
                          "CONFIRMED", "CORRECTION_REQUESTED", "REVISED"):
            return err("invalid status filter")
        query = query.filter_by(current_status=status)
    if q:
        like = f"%{q}%"
        query = query.join(Customer).filter(
            (Customer.name.ilike(like)) |
            (ServiceReceipt.receipt_number.ilike(like)) |
            (ServiceReceipt.category.ilike(like)))
    receipts = query.all()
    return jsonify([r.to_dict(include_token=True) for r in receipts])


@app.route("/api/receipts/search", methods=["GET"])
def search_receipts():
    q = (request.args.get("q") or "").strip().lower()
    if not q:
        return jsonify([])
    receipts = ServiceReceipt.query.order_by(ServiceReceipt.created_at.desc()).all()
    status_words = {
        "pending": {"AWAITING_CUSTOMER_CONFIRMATION", "CORRECTION_REQUESTED", "REVISED"},
        "awaiting": {"AWAITING_CUSTOMER_CONFIRMATION"},
        "unpaid": None,  # handled by payment status below
        "confirmed": {"CONFIRMED"},
        "draft": {"DRAFT"},
        "correction": {"CORRECTION_REQUESTED"},
    }
    results = []
    for r in receipts:
        hay = " ".join([
            r.receipt_number.lower(),
            (r.customer.name or "").lower(),
            r.category.lower(),
            r.service_date,
            (r.reported_problem or "").lower(),
            " ".join(r.work_performed or []).lower(),
            r.current_status.lower(),
        ])
        match = False
        if q in hay:
            match = True
        # status phrases
        for word, statuses in status_words.items():
            if word in q and statuses and r.current_status in statuses:
                match = True
        if "unpaid" in q and r.payment_status == "unpaid":
            match = True
        if "paid" in q and "unpaid" not in q and r.payment_status == "paid":
            match = True
        # category words
        for cat in CATEGORIES:
            if cat.lower() in q and r.category == cat:
                match = True
        # "last month" / "this month" date phrases
        if "last month" in q:
            from datetime import datetime as _dt
            now = _dt.now()
            prev_month = now.month - 1 or 12
            prev_year = now.year if now.month > 1 else now.year - 1
            if r.service_date.startswith(f"{prev_year}-{prev_month:02d}"):
                match = True
        if match:
            results.append(r)
    return jsonify([r.to_dict(include_token=True) for r in results])


@app.route("/api/receipts/<int:receipt_id>", methods=["GET"])
def get_receipt(receipt_id):
    receipt = db.session.get(ServiceReceipt, receipt_id)
    if not receipt:
        return err("receipt not found", 404)
    return jsonify(receipt.to_dict(include_token=True))


@app.route("/api/receipts/<int:receipt_id>", methods=["PUT"])
def update_receipt(receipt_id):
    receipt = db.session.get(ServiceReceipt, receipt_id)
    if not receipt:
        return err("receipt not found", 404)
    if receipt.current_status == STATUS_CONFIRMED:
        return err("confirmed receipts are immutable", 409)
    if receipt.current_status not in (STATUS_DRAFT, STATUS_WORKER_REVIEWED,
                                      STATUS_CORRECTION_REQUESTED, STATUS_REVISED):
        return err(f"cannot edit a receipt in status {receipt.current_status}", 409)
    data = request.get_json(silent=True) or {}
    problem = apply_receipt_fields(receipt, data)
    if problem:
        return err(problem)
    db.session.commit()
    return jsonify(receipt.to_dict(include_token=True))


@app.route("/api/receipts/<int:receipt_id>/extract", methods=["POST"])
def extract_receipt(receipt_id):
    receipt = db.session.get(ServiceReceipt, receipt_id)
    if not receipt:
        return err("receipt not found", 404)
    data = request.get_json(silent=True) or {}
    transcript = (data.get("transcript") or receipt.original_transcript or "").strip()
    if not transcript:
        return err("transcript is required")
    if receipt.current_status == STATUS_CONFIRMED:
        return err("confirmed receipts are immutable", 409)

    existing = {
        "customer_name": receipt.customer.name if receipt.customer else "",
        "customer_phone": receipt.customer.phone if receipt.customer else "",
        "category": receipt.category,
    }
    # Optional LLM first, local deterministic engine as fallback.
    result = extract_with_llm(transcript, existing)
    engine = "llm"
    if result is None:
        result = extraction_mod.extract(transcript, existing)
        engine = "local"
    else:
        # Normalise LLM output through the same safety rules: totals are
        # always recomputed from line items, never trusted blindly.
        mats = result.get("materials") or []
        labour = (result.get("charges") or {}).get("labour")
        _sub, total = compute_totals(mats, labour,
                                     (result.get("charges") or {}).get("additional"))
        has_priced = (any(m.get("price") is not None for m in mats)
                      or labour is not None
                      or (result.get("charges") or {}).get("additional") is not None)
        result.setdefault("charges", {})["subtotal"] = _sub if has_priced else None
        result["charges"]["total"] = total if has_priced else None
        result.setdefault("extraction", {})["needs_review"] = True

    # Persist extracted fields onto the draft (never inventing anything the
    # transcript did not support — the engine already enforces that).
    receipt.original_transcript = transcript
    svc = result.get("service", {})
    if svc.get("category"):
        receipt.category = svc["category"]
    if svc.get("reported_problem"):
        receipt.reported_problem = svc["reported_problem"]
    if svc.get("work_performed"):
        receipt.work_performed = svc["work_performed"]
    receipt.material_details = result.get("materials") or []
    charges = result.get("charges") or {}
    receipt.labour_charge = charges.get("labour")
    receipt.additional_charge = charges.get("additional")
    receipt.total_amount = charges.get("total")
    receipt.spoken_total = result.get("spoken_total")
    pay = result.get("payment") or {}
    if pay.get("status") in ("paid", "partially_paid", "unpaid", "unknown"):
        receipt.payment_status = pay["status"]
    if pay.get("method") in ("cash", "upi", "online", "card", "unknown"):
        receipt.payment_method = pay["method"]
    receipt.amount_received = pay.get("amount_received")
    warr = result.get("warranty") or {}
    receipt.warranty_duration = warr.get("duration")
    receipt.warranty_unit = warr.get("unit")
    receipt.warranty_terms = warr.get("terms")
    receipt.extraction_meta = result.get("extraction")
    db.session.commit()

    worker = get_demo_worker()
    lang = worker.preferred_language if worker else "hi"
    questions = generate_questions(
        (result.get("extraction") or {}).get("missing_fields"), lang)
    return jsonify({
        "receipt": receipt.to_dict(include_token=True),
        "extraction": result,
        "engine": engine,
        "clarification_questions": questions,
    })


@app.route("/api/receipts/<int:receipt_id>/submit", methods=["POST"])
def submit_receipt(receipt_id):
    receipt = db.session.get(ServiceReceipt, receipt_id)
    if not receipt:
        return err("receipt not found", 404)
    if receipt.current_status == STATUS_CONFIRMED:
        return err("receipt is already confirmed", 409)
    if receipt.current_status == STATUS_AWAITING:
        return err("receipt already submitted — duplicate submission rejected", 409)
    if receipt.current_status not in (STATUS_DRAFT, STATUS_WORKER_REVIEWED):
        return err(f"cannot submit a receipt in status {receipt.current_status}", 409)
    if receipt.total_amount is None:
        return err("total amount is required before submitting — add charges first", 422)
    if not receipt.customer or not receipt.customer.name:
        return err("customer name is required before submitting", 422)

    receipt.current_status = STATUS_WORKER_REVIEWED
    receipt.worker_verified_at = utcnow()
    receipt.current_version += 1
    version = snapshot_version(receipt, "worker")
    record_confirmation(receipt, version, "worker", "submit", "submitted")
    # Worker review is immediately followed by sending to the customer.
    receipt.current_status = STATUS_AWAITING
    db.session.commit()
    return jsonify(receipt.to_dict(include_token=True))


@app.route("/api/receipts/<int:receipt_id>/revise", methods=["POST"])
def revise_receipt(receipt_id):
    receipt = db.session.get(ServiceReceipt, receipt_id)
    if not receipt:
        return err("receipt not found", 404)
    if receipt.current_status != STATUS_CORRECTION_REQUESTED:
        return err("only a correction-requested receipt can be revised", 409)
    data = request.get_json(silent=True) or {}
    problem = apply_receipt_fields(receipt, data)
    if problem:
        return err(problem)
    receipt.current_version += 1
    receipt.current_status = STATUS_REVISED
    version = snapshot_version(receipt, "worker")
    record_confirmation(receipt, version, "worker", "revise", "revised")
    receipt.current_status = STATUS_AWAITING
    db.session.commit()
    return jsonify(receipt.to_dict(include_token=True))


@app.route("/api/receipts/<int:receipt_id>/pdf", methods=["GET"])
def receipt_pdf(receipt_id):
    receipt = db.session.get(ServiceReceipt, receipt_id)
    if not receipt:
        return err("receipt not found", 404)
    pdf_bytes = build_receipt_pdf(receipt)
    return send_file(
        io.BytesIO(pdf_bytes),
        mimetype="application/pdf",
        as_attachment=True,
        download_name=f"{receipt.receipt_number}.pdf",
    )


# ---------------------------------------------------------------------------
# Customer side (token-gated, no worker dashboard data)
# ---------------------------------------------------------------------------

def _receipt_by_token(token):
    return ServiceReceipt.query.filter_by(customer_token=token).first()


@app.route("/api/customer/receipts/<token>", methods=["GET"])
def customer_get(token):
    receipt = _receipt_by_token(token)
    if not receipt:
        return err("receipt not found", 404)
    return jsonify(receipt.public_dict())


@app.route("/api/customer/receipts/<token>/confirm", methods=["POST"])
def customer_confirm(token):
    receipt = _receipt_by_token(token)
    if not receipt:
        return err("receipt not found", 404)
    if receipt.current_status == STATUS_CONFIRMED:
        return err("receipt already confirmed — duplicate confirmation rejected", 409)
    if receipt.current_status != STATUS_AWAITING:
        return err(f"cannot confirm a receipt in status {receipt.current_status}", 409)
    receipt.current_status = STATUS_CONFIRMED
    receipt.customer_confirmed_at = utcnow()
    # Confirmation is recorded against the version being confirmed; the
    # confirmed content itself does not get a new version number.
    version = (ReceiptVersion.query
               .filter_by(receipt_id=receipt.id)
               .order_by(ReceiptVersion.version_number.desc()).first())
    record_confirmation(receipt, version, "customer", "confirm", "confirmed")
    db.session.commit()
    return jsonify(receipt.public_dict())


@app.route("/api/customer/receipts/<token>/correction", methods=["POST"])
def customer_correction(token):
    receipt = _receipt_by_token(token)
    if not receipt:
        return err("receipt not found", 404)
    if receipt.current_status != STATUS_AWAITING:
        return err(f"cannot request a correction in status {receipt.current_status}", 409)
    data = request.get_json(silent=True) or {}
    note = (data.get("note") or "").strip()
    if not note:
        return err("correction note is required")
    receipt.current_status = STATUS_CORRECTION_REQUESTED
    version = (ReceiptVersion.query
               .filter_by(receipt_id=receipt.id)
               .order_by(ReceiptVersion.version_number.desc()).first())
    record_confirmation(receipt, version, "customer", "correction",
                        "correction_requested", note=note)
    db.session.commit()
    return jsonify(receipt.public_dict())


# ---------------------------------------------------------------------------
# Startup
# ---------------------------------------------------------------------------

def init_db():
    with app.app_context():
        db.create_all()
        from seed import seed_all
        seed_all()


if __name__ == "__main__":
    init_db()
    port = int(os.environ.get("PORT", "5000"))
    app.run(host="0.0.0.0", port=port, debug=os.environ.get("FLASK_DEBUG") == "1")
