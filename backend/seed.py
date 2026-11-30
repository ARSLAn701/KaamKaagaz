"""Idempotent seed data for KaamKaagaz.

Demo worker: Ramesh Kumar, Electrician, Hindi.
Scenario A — Rahul Sharma, switchboard, ₹750, 15-day warranty, cash paid (CONFIRMED)
Scenario B — Priya Patil, tap leakage, ₹380, 7-day warranty, unpaid (AWAITING)
Scenario C — Amit Verma, AC gas + capacitor, ₹2,150, 30-day warranty, UPI paid (CONFIRMED)
Plus: one incomplete-transcript DRAFT (missing prices) and one
CORRECTION_REQUESTED receipt with a customer note.
"""
from datetime import date, timedelta

from models import (db, utcnow, Worker, Customer, ServiceReceipt,
                    ReceiptVersion, ReceiptConfirmation,
                    STATUS_DRAFT, STATUS_AWAITING, STATUS_CONFIRMED,
                    STATUS_CORRECTION_REQUESTED)


def _get_or_create_worker():
    worker = Worker.query.filter_by(name="Ramesh Kumar").first()
    if not worker:
        worker = Worker(name="Ramesh Kumar", phone="98220 12345",
                        preferred_language="hi", service_category="Electrical",
                        business_name="Ramesh Electricals")
        db.session.add(worker)
        db.session.flush()
    return worker


def _customer(name, phone=None):
    c = Customer.query.filter_by(name=name).first()
    if not c:
        c = Customer(name=name, phone=phone)
        db.session.add(c)
        db.session.flush()
    return c


def _snapshot(receipt, created_by):
    v = ReceiptVersion(receipt_id=receipt.id,
                       version_number=receipt.current_version,
                       receipt_snapshot=receipt.snapshot(),
                       created_by=created_by)
    db.session.add(v)
    db.session.flush()
    return v


def _confirm(receipt, version, by, ctype, status, note=None):
    db.session.add(ReceiptConfirmation(
        receipt_id=receipt.id,
        receipt_version_id=version.id if version else None,
        confirmed_by=by, confirmation_type=ctype,
        confirmation_status=status, correction_note=note))


def _make(worker, customer, number, category, days_ago, **fields):
    existing = ServiceReceipt.query.filter_by(receipt_number=number).first()
    if existing:
        return existing
    receipt = ServiceReceipt(
        receipt_number=number,
        worker_id=worker.id,
        customer_id=customer.id,
        category=category,
        service_date=(date.today() - timedelta(days=days_ago)).isoformat(),
        current_status=STATUS_DRAFT,
        current_version=1,
    )
    for key, value in fields.items():
        setattr(receipt, key, value)
    db.session.add(receipt)
    db.session.flush()
    return receipt


def seed_all():
    worker = _get_or_create_worker()

    # --- Scenario A: confirmed ----------------------------------------------
    c_a = _customer("Rahul Sharma", "98765 43210")
    a = _make(worker, c_a, "KK-SEED-A", "Electrical", 10,
              location="Kothrud, Pune",
              original_transcript=(
                  "Rahul Sharma ke ghar switchboard repair kiya. "
                  "Do switch badle 200 rupaye ke, wiring 150 rupaye ki, "
                  "labour 400 rupaye. Total 750 rupaye. "
                  "15 din ki warranty di hai. Cash payment mil gaya."),
              reported_problem="Switchboard problem",
              work_performed=["Switch replacement", "Wiring repair"],
              material_details=[
                  {"name": "Switch", "quantity": 2, "unit": "pc", "price": 200},
                  {"name": "Wiring", "quantity": 1, "unit": "pc", "price": 150},
              ],
              labour_charge=400.0, total_amount=750.0,
              payment_status="paid", payment_method="cash",
              amount_received=750.0,
              warranty_duration=15, warranty_unit="days",
              warranty_terms="15 day service warranty",
              current_status=STATUS_CONFIRMED,
              worker_verified_at=utcnow(), customer_confirmed_at=utcnow())
    if a.current_status == STATUS_CONFIRMED and not a.versions:
        v = _snapshot(a, "worker")
        _confirm(a, v, "worker", "submit", "submitted")
        _confirm(a, v, "customer", "confirm", "confirmed")

    # --- Scenario B: awaiting customer confirmation -------------------------
    c_b = _customer("Priya Patil", "98670 11223")
    b = _make(worker, c_b, "KK-SEED-B", "Plumbing", 3,
              location="Baner, Pune",
              original_transcript=(
                  "Priya Patil ke ghar kitchen tap leakage repair kiya. "
                  "Washer replace kiya 80 rupaye ka, labour 300 rupaye. "
                  "Total 380 rupaye. 7 din ki warranty. Payment abhi nahi mila."),
              reported_problem="Kitchen tap leakage",
              work_performed=["Washer replacement", "Tap leakage repair"],
              material_details=[
                  {"name": "Washer", "quantity": 1, "unit": "pc", "price": 80},
              ],
              labour_charge=300.0, total_amount=380.0,
              payment_status="unpaid", payment_method="unknown",
              amount_received=None,
              warranty_duration=7, warranty_unit="days",
              warranty_terms="7 day service warranty",
              current_status=STATUS_AWAITING,
              worker_verified_at=utcnow())
    if b.current_status == STATUS_AWAITING and not b.versions:
        v = _snapshot(b, "worker")
        _confirm(b, v, "worker", "submit", "submitted")

    # --- Scenario C: confirmed ----------------------------------------------
    c_c = _customer("Amit Verma", "98901 55667")
    c = _make(worker, c_c, "KK-SEED-C", "AC Repair", 6,
              location="Viman Nagar, Pune",
              original_transcript=(
                  "Amit Verma ke ghar AC repair kiya. Gas refill 1200 rupaye ka, "
                  "capacitor 450 rupaye ka, labour 500 rupaye. Total 2150 rupaye. "
                  "30 din ki warranty di hai. UPI se payment mil gaya."),
              reported_problem="AC required repair",
              work_performed=["Gas refill", "Capacitor replacement"],
              material_details=[
                  {"name": "Gas refill", "quantity": 1, "unit": "pc", "price": 1200},
                  {"name": "Capacitor", "quantity": 1, "unit": "pc", "price": 450},
              ],
              labour_charge=500.0, total_amount=2150.0,
              payment_status="paid", payment_method="upi",
              amount_received=2150.0,
              warranty_duration=30, warranty_unit="days",
              warranty_terms="30 day service warranty",
              current_status=STATUS_CONFIRMED,
              worker_verified_at=utcnow(), customer_confirmed_at=utcnow())
    if c.current_status == STATUS_CONFIRMED and not c.versions:
        v = _snapshot(c, "worker")
        _confirm(c, v, "worker", "submit", "submitted")
        _confirm(c, v, "customer", "confirm", "confirmed")

    # --- Incomplete draft: missing prices ------------------------------------
    c_d = _customer("Sunita Desai", "98220 99887")
    d = _make(worker, c_d, "KK-SEED-D", "Electrical", 1,
              location="Aundh, Pune",
              original_transcript=(
                  "Sunita Desai ke ghar fan repair kiya aur switch badla. "
                  "Price abhi confirm nahi kiya."),
              reported_problem="Fan not working",
              work_performed=["Fan repair", "Switch replacement"],
              material_details=[
                  {"name": "Switch", "quantity": 1, "unit": "pc", "price": None},
              ],
              labour_charge=None, total_amount=None,
              payment_status="unknown", payment_method="unknown",
              extraction_meta={
                  "missing_fields": ["material_price:Switch", "labour_charge",
                                     "warranty", "payment_status", "total"],
                  "uncertain_fields": [],
                  "needs_review": True},
              current_status=STATUS_DRAFT)
    if not d.versions:
        _snapshot(d, "worker")

    # --- Correction requested -------------------------------------------------
    c_e = _customer("Vikram Joshi", "97654 32109")
    e = _make(worker, c_e, "KK-SEED-E", "Plumbing", 2,
              location="Wakad, Pune",
              original_transcript=(
                  "Vikram Joshi ke ghar bathroom pipe leakage repair kiya. "
                  "Pipe 250 rupaye ka, labour 350 rupaye. Total 600 rupaye. "
                  "10 din ki warranty. Cash payment mil gaya."),
              reported_problem="Bathroom pipe leakage",
              work_performed=["Pipe replacement"],
              material_details=[
                  {"name": "Pipe", "quantity": 1, "unit": "pc", "price": 250},
              ],
              labour_charge=350.0, total_amount=600.0,
              payment_status="paid", payment_method="cash",
              amount_received=600.0,
              warranty_duration=10, warranty_unit="days",
              warranty_terms="10 day service warranty",
              current_status=STATUS_CORRECTION_REQUESTED,
              worker_verified_at=utcnow())
    if e.current_status == STATUS_CORRECTION_REQUESTED and not e.versions:
        v = _snapshot(e, "worker")
        _confirm(e, v, "worker", "submit", "submitted")
        _confirm(e, v, "customer", "correction", "correction_requested",
                 note="Labour charge 350 nahi, 300 tha — please correct karein.")

    db.session.commit()
