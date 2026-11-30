"""KaamKaagaz database models.

Relational schema per the product specification:
Worker, Customer, ServiceReceipt, ReceiptVersion, ReceiptConfirmation.
"""
from datetime import datetime, timezone
import secrets

from flask_sqlalchemy import SQLAlchemy

db = SQLAlchemy()


def utcnow():
    return datetime.now(timezone.utc)


# ---------------------------------------------------------------------------
# Receipt lifecycle states (enforced server-side in app.py)
# ---------------------------------------------------------------------------
STATUS_DRAFT = "DRAFT"
STATUS_WORKER_REVIEWED = "WORKER_REVIEWED"
STATUS_AWAITING = "AWAITING_CUSTOMER_CONFIRMATION"
STATUS_CONFIRMED = "CONFIRMED"
STATUS_CORRECTION_REQUESTED = "CORRECTION_REQUESTED"
STATUS_REVISED = "REVISED"

ALL_STATUSES = {
    STATUS_DRAFT,
    STATUS_WORKER_REVIEWED,
    STATUS_AWAITING,
    STATUS_CONFIRMED,
    STATUS_CORRECTION_REQUESTED,
    STATUS_REVISED,
}

PAYMENT_STATUSES = {"paid", "partially_paid", "unpaid", "unknown"}
PAYMENT_METHODS = {"cash", "upi", "online", "card", "unknown"}

CATEGORIES = ["Electrical", "Plumbing", "AC Repair", "Appliance Repair", "Other"]


class Worker(db.Model):
    __tablename__ = "workers"

    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(120), nullable=False)
    phone = db.Column(db.String(20), nullable=True)
    preferred_language = db.Column(db.String(10), nullable=False, default="hi")
    service_category = db.Column(db.String(50), nullable=False, default="Electrical")
    business_name = db.Column(db.String(120), nullable=True)
    created_at = db.Column(db.DateTime, nullable=False, default=utcnow)

    receipts = db.relationship("ServiceReceipt", back_populates="worker",
                               cascade="all, delete-orphan")

    def to_dict(self):
        return {
            "id": self.id,
            "name": self.name,
            "phone": self.phone,
            "preferred_language": self.preferred_language,
            "service_category": self.service_category,
            "business_name": self.business_name,
            "created_at": self.created_at.isoformat() if self.created_at else None,
        }


class Customer(db.Model):
    __tablename__ = "customers"

    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(120), nullable=False)
    phone = db.Column(db.String(20), nullable=True)
    created_at = db.Column(db.DateTime, nullable=False, default=utcnow)

    receipts = db.relationship("ServiceReceipt", back_populates="customer")

    def to_dict(self):
        return {
            "id": self.id,
            "name": self.name,
            "phone": self.phone,
        }


class ServiceReceipt(db.Model):
    __tablename__ = "service_receipts"

    id = db.Column(db.Integer, primary_key=True)
    receipt_number = db.Column(db.String(30), unique=True, nullable=False, index=True)
    worker_id = db.Column(db.Integer, db.ForeignKey("workers.id"), nullable=False, index=True)
    customer_id = db.Column(db.Integer, db.ForeignKey("customers.id"), nullable=False, index=True)

    category = db.Column(db.String(50), nullable=False, default="Other")
    service_date = db.Column(db.String(10), nullable=False)  # YYYY-MM-DD
    location = db.Column(db.String(200), nullable=True)

    original_transcript = db.Column(db.Text, nullable=True)
    reported_problem = db.Column(db.Text, nullable=True)
    work_performed = db.Column(db.JSON, nullable=False, default=list)
    material_details = db.Column(db.JSON, nullable=False, default=list)
    labour_charge = db.Column(db.Float, nullable=True)
    additional_charge = db.Column(db.Float, nullable=True)
    total_amount = db.Column(db.Float, nullable=True)
    spoken_total = db.Column(db.Float, nullable=True)

    payment_status = db.Column(db.String(20), nullable=False, default="unknown")
    payment_method = db.Column(db.String(20), nullable=False, default="unknown")
    amount_received = db.Column(db.Float, nullable=True)

    warranty_duration = db.Column(db.Integer, nullable=True)
    warranty_unit = db.Column(db.String(10), nullable=True)  # "days" | "months"
    warranty_terms = db.Column(db.Text, nullable=True)

    extraction_meta = db.Column(db.JSON, nullable=True)  # missing/uncertain fields

    current_status = db.Column(db.String(40), nullable=False, default=STATUS_DRAFT, index=True)
    current_version = db.Column(db.Integer, nullable=False, default=1)
    customer_token = db.Column(db.String(64), unique=True, nullable=False, index=True)

    worker_verified_at = db.Column(db.DateTime, nullable=True)
    customer_confirmed_at = db.Column(db.DateTime, nullable=True)

    created_at = db.Column(db.DateTime, nullable=False, default=utcnow)
    updated_at = db.Column(db.DateTime, nullable=False, default=utcnow, onupdate=utcnow)

    worker = db.relationship("Worker", back_populates="receipts")
    customer = db.relationship("Customer", back_populates="receipts")
    versions = db.relationship("ReceiptVersion", back_populates="receipt",
                               cascade="all, delete-orphan",
                               order_by="ReceiptVersion.version_number")
    confirmations = db.relationship("ReceiptConfirmation", back_populates="receipt",
                                    cascade="all, delete-orphan",
                                    order_by="ReceiptConfirmation.timestamp")

    def __init__(self, **kwargs):
        super().__init__(**kwargs)
        if not getattr(self, "customer_token", None):
            self.customer_token = secrets.token_urlsafe(24)

    # -- derived helpers -----------------------------------------------------
    @property
    def outstanding_amount(self):
        if self.total_amount is None:
            return None
        received = self.amount_received or 0
        return max(0.0, round(self.total_amount - received, 2))

    def snapshot(self):
        """Plain-dict snapshot of the receipt for versioning."""
        return {
            "receipt_number": self.receipt_number,
            "category": self.category,
            "service_date": self.service_date,
            "location": self.location,
            "customer": self.customer.to_dict() if self.customer else None,
            "worker": {"name": self.worker.name, "phone": self.worker.phone,
                       "business_name": self.worker.business_name} if self.worker else None,
            "original_transcript": self.original_transcript,
            "reported_problem": self.reported_problem,
            "work_performed": self.work_performed,
            "material_details": self.material_details,
            "labour_charge": self.labour_charge,
            "additional_charge": self.additional_charge,
            "total_amount": self.total_amount,
            "spoken_total": self.spoken_total,
            "payment_status": self.payment_status,
            "payment_method": self.payment_method,
            "amount_received": self.amount_received,
            "outstanding_amount": self.outstanding_amount,
            "warranty_duration": self.warranty_duration,
            "warranty_unit": self.warranty_unit,
            "warranty_terms": self.warranty_terms,
            "current_status": self.current_status,
            "current_version": self.current_version,
            "worker_verified_at": self.worker_verified_at.isoformat() if self.worker_verified_at else None,
            "customer_confirmed_at": self.customer_confirmed_at.isoformat() if self.customer_confirmed_at else None,
        }

    def to_dict(self, include_token=False):
        d = {
            "id": self.id,
            "receipt_number": self.receipt_number,
            "worker_id": self.worker_id,
            "customer_id": self.customer_id,
            "worker": self.worker.to_dict() if self.worker else None,
            "customer": self.customer.to_dict() if self.customer else None,
            "category": self.category,
            "service_date": self.service_date,
            "location": self.location,
            "original_transcript": self.original_transcript,
            "reported_problem": self.reported_problem,
            "work_performed": self.work_performed or [],
            "material_details": self.material_details or [],
            "labour_charge": self.labour_charge,
            "additional_charge": self.additional_charge,
            "total_amount": self.total_amount,
            "spoken_total": self.spoken_total,
            "payment_status": self.payment_status,
            "payment_method": self.payment_method,
            "amount_received": self.amount_received,
            "outstanding_amount": self.outstanding_amount,
            "warranty_duration": self.warranty_duration,
            "warranty_unit": self.warranty_unit,
            "warranty_terms": self.warranty_terms,
            "extraction_meta": self.extraction_meta,
            "current_status": self.current_status,
            "current_version": self.current_version,
            "worker_verified_at": self.worker_verified_at.isoformat() if self.worker_verified_at else None,
            "customer_confirmed_at": self.customer_confirmed_at.isoformat() if self.customer_confirmed_at else None,
            "created_at": self.created_at.isoformat() if self.created_at else None,
            "updated_at": self.updated_at.isoformat() if self.updated_at else None,
            "versions": [v.to_dict() for v in self.versions],
            "confirmations": [c.to_dict() for c in self.confirmations],
        }
        if include_token:
            d["customer_token"] = self.customer_token
        return d

    def public_dict(self):
        """Customer-facing view: no internal worker dashboard data, no raw ids
        beyond what the customer needs to understand the receipt."""
        return {
            "receipt_number": self.receipt_number,
            "worker_name": self.worker.name if self.worker else "",
            "worker_phone": self.worker.phone if self.worker else "",
            "business_name": self.worker.business_name if self.worker else "",
            "customer_name": self.customer.name if self.customer else "",
            "customer_phone": self.customer.phone if self.customer else "",
            "category": self.category,
            "service_date": self.service_date,
            "location": self.location,
            "reported_problem": self.reported_problem,
            "work_performed": self.work_performed or [],
            "material_details": self.material_details or [],
            "labour_charge": self.labour_charge,
            "additional_charge": self.additional_charge,
            "total_amount": self.total_amount,
            "payment_status": self.payment_status,
            "payment_method": self.payment_method,
            "amount_received": self.amount_received,
            "outstanding_amount": self.outstanding_amount,
            "warranty_duration": self.warranty_duration,
            "warranty_unit": self.warranty_unit,
            "warranty_terms": self.warranty_terms,
            "current_status": self.current_status,
            "current_version": self.current_version,
            "worker_verified_at": self.worker_verified_at.isoformat() if self.worker_verified_at else None,
            "customer_confirmed_at": self.customer_confirmed_at.isoformat() if self.customer_confirmed_at else None,
            "created_at": self.created_at.isoformat() if self.created_at else None,
        }


class ReceiptVersion(db.Model):
    __tablename__ = "receipt_versions"

    id = db.Column(db.Integer, primary_key=True)
    receipt_id = db.Column(db.Integer, db.ForeignKey("service_receipts.id"),
                           nullable=False, index=True)
    version_number = db.Column(db.Integer, nullable=False)
    receipt_snapshot = db.Column(db.JSON, nullable=False)
    created_at = db.Column(db.DateTime, nullable=False, default=utcnow)
    created_by = db.Column(db.String(20), nullable=False, default="worker")  # worker|customer

    receipt = db.relationship("ServiceReceipt", back_populates="versions")

    __table_args__ = (
        db.UniqueConstraint("receipt_id", "version_number", name="uq_receipt_version"),
    )

    def to_dict(self):
        return {
            "id": self.id,
            "receipt_id": self.receipt_id,
            "version_number": self.version_number,
            "created_at": self.created_at.isoformat() if self.created_at else None,
            "created_by": self.created_by,
            "snapshot": self.receipt_snapshot,
        }


class ReceiptConfirmation(db.Model):
    __tablename__ = "receipt_confirmations"

    id = db.Column(db.Integer, primary_key=True)
    receipt_id = db.Column(db.Integer, db.ForeignKey("service_receipts.id"),
                           nullable=False, index=True)
    receipt_version_id = db.Column(db.Integer, db.ForeignKey("receipt_versions.id"),
                                   nullable=True)
    confirmed_by = db.Column(db.String(20), nullable=False)  # worker|customer
    confirmation_type = db.Column(db.String(20), nullable=False)  # submit|confirm|correction|revise
    confirmation_status = db.Column(db.String(20), nullable=False)  # confirmed|correction_requested|submitted|revised
    correction_note = db.Column(db.Text, nullable=True)
    timestamp = db.Column(db.DateTime, nullable=False, default=utcnow)

    receipt = db.relationship("ServiceReceipt", back_populates="confirmations")

    def to_dict(self):
        return {
            "id": self.id,
            "receipt_id": self.receipt_id,
            "receipt_version_id": self.receipt_version_id,
            "confirmed_by": self.confirmed_by,
            "confirmation_type": self.confirmation_type,
            "confirmation_status": self.confirmation_status,
            "correction_note": self.correction_note,
            "timestamp": self.timestamp.isoformat() if self.timestamp else None,
        }
