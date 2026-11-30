"""PDF receipt generation with reportlab.

Produces a printable, professional service receipt from a stored
ServiceReceipt. Unconfirmed drafts are clearly labelled DRAFT and are
never described as a mutually confirmed receipt.
"""
import io
from datetime import datetime

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.platypus import (SimpleDocTemplate, Paragraph, Spacer,
                                Table, TableStyle, HRFlowable)

NAVY = colors.HexColor("#1B2A4A")
ORANGE = colors.HexColor("#F97316")
LIGHT_BG = colors.HexColor("#F8F7F4")
GREY = colors.HexColor("#6B7280")
DARK = colors.HexColor("#111827")
GREEN = colors.HexColor("#15803D")
AMBER = colors.HexColor("#B45309")

STATUS_LABELS = {
    "DRAFT": ("DRAFT — not yet verified", AMBER),
    "WORKER_REVIEWED": ("WORKER REVIEWED", AMBER),
    "AWAITING_CUSTOMER_CONFIRMATION": ("AWAITING CUSTOMER CONFIRMATION", AMBER),
    "CONFIRMED": ("CONFIRMED — mutually verified", GREEN),
    "CORRECTION_REQUESTED": ("CORRECTION REQUESTED", colors.HexColor("#B91C1C")),
    "REVISED": ("REVISED — awaiting confirmation", AMBER),
}


def _money(value):
    if value is None:
        return "—"
    return f"₹{value:,.0f}"


def build_receipt_pdf(receipt) -> bytes:
    buf = io.BytesIO()
    doc = SimpleDocTemplate(
        buf, pagesize=A4,
        leftMargin=18 * mm, rightMargin=18 * mm,
        topMargin=14 * mm, bottomMargin=14 * mm,
        title=f"KaamKaagaz Receipt {receipt.receipt_number}",
    )
    title = ParagraphStyle("title", fontName="Helvetica-Bold", fontSize=22,
                           textColor=NAVY, leading=26)
    tagline = ParagraphStyle("tagline", fontName="Helvetica", fontSize=10,
                             textColor=GREY, leading=13)
    h2 = ParagraphStyle("h2", fontName="Helvetica-Bold", fontSize=12,
                        textColor=NAVY, leading=15, spaceBefore=10, spaceAfter=4)
    body = ParagraphStyle("body", fontName="Helvetica", fontSize=10.5,
                          textColor=DARK, leading=14)
    small = ParagraphStyle("small", fontName="Helvetica", fontSize=9,
                           textColor=GREY, leading=12)
    bold = ParagraphStyle("bold", fontName="Helvetica-Bold", fontSize=10.5,
                          textColor=DARK, leading=14)

    story = []
    story.append(Paragraph("KaamKaagaz", title))
    story.append(Paragraph("Every Job Deserves a Voice Receipt", tagline))
    story.append(Spacer(1, 4))
    story.append(HRFlowable(width="100%", thickness=2, color=ORANGE))
    story.append(Spacer(1, 6))

    label, colour = STATUS_LABELS.get(receipt.current_status, (receipt.current_status, GREY))
    header_data = [
        [Paragraph(f"<b>Receipt ID:</b> {receipt.receipt_number}", body),
         Paragraph(f"<b>Version:</b> {receipt.current_version}", body)],
        [Paragraph(f"<b>Date:</b> {receipt.service_date}", body),
         Paragraph(f"<b>Status:</b> {label}", ParagraphStyle(
             "st", parent=body, textColor=colour))],
    ]
    t = Table(header_data, colWidths=[85 * mm, 85 * mm])
    t.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"),
                           ("LEFTPADDING", (0, 0), (-1, -1), 0)]))
    story.append(t)
    story.append(Spacer(1, 4))

    story.append(Paragraph("Worker", h2))
    w = receipt.worker
    story.append(Paragraph(
        f"{w.name if w else ''}"
        + (f" — {w.business_name}" if w and w.business_name else "")
        + (f" &nbsp;|&nbsp; {w.phone}" if w and w.phone else ""), body))
    story.append(Paragraph("Customer", h2))
    c = receipt.customer
    story.append(Paragraph(
        f"{c.name if c else ''}"
        + (f" &nbsp;|&nbsp; {c.phone}" if c and c.phone else ""), body))
    if receipt.location:
        story.append(Paragraph(f"Location: {receipt.location}", body))

    story.append(Paragraph("Service Details", h2))
    story.append(Paragraph(f"<b>Category:</b> {receipt.category}", body))
    if receipt.reported_problem:
        story.append(Paragraph(f"<b>Problem reported:</b> {receipt.reported_problem}", body))
    if receipt.work_performed:
        story.append(Paragraph("<b>Work completed:</b>", body))
        for item in receipt.work_performed:
            story.append(Paragraph(f"• {item}", body))

    story.append(Paragraph("Cost Breakdown", h2))
    rows = [[Paragraph("<b>Item</b>", body), Paragraph("<b>Amount</b>", body)]]
    for mat in (receipt.material_details or []):
        qty = f" × {mat.get('quantity')}" if mat.get("quantity") else ""
        price = _money(mat.get("price"))
        rows.append([Paragraph(f"{mat.get('name', '')}{qty}", body),
                     Paragraph(price, body)])
    if receipt.labour_charge is not None:
        rows.append([Paragraph("Labour", body), Paragraph(_money(receipt.labour_charge), body)])
    if receipt.additional_charge:
        rows.append([Paragraph("Additional charges", body),
                     Paragraph(_money(receipt.additional_charge), body)])
    rows.append([Paragraph("<b>Total</b>", bold), Paragraph(f"<b>{_money(receipt.total_amount)}</b>", bold)])
    ct = Table(rows, colWidths=[120 * mm, 50 * mm])
    ct.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), LIGHT_BG),
        ("LINEBELOW", (0, 0), (-1, 0), 1, NAVY),
        ("LINEABOVE", (0, -1), (-1, -1), 1, NAVY),
        ("LEFTPADDING", (0, 0), (-1, -1), 6),
        ("RIGHTPADDING", (0, 0), (-1, -1), 6),
        ("TOPPADDING", (0, 0), (-1, -1), 4),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
    ]))
    story.append(ct)

    story.append(Paragraph("Payment", h2))
    pay_text = f"Status: <b>{receipt.payment_status.replace('_', ' ').title()}</b>"
    if receipt.payment_method and receipt.payment_method != "unknown":
        pay_text += f" &nbsp;|&nbsp; Method: {receipt.payment_method.title()}"
    if receipt.amount_received is not None:
        pay_text += f" &nbsp;|&nbsp; Received: {_money(receipt.amount_received)}"
    if receipt.outstanding_amount:
        pay_text += f" &nbsp;|&nbsp; Outstanding: {_money(receipt.outstanding_amount)}"
    story.append(Paragraph(pay_text, body))

    story.append(Paragraph("Warranty", h2))
    if receipt.warranty_duration:
        story.append(Paragraph(
            f"{receipt.warranty_duration} {receipt.warranty_unit or 'days'}"
            + (f" — {receipt.warranty_terms}" if receipt.warranty_terms else ""), body))
    elif receipt.warranty_terms:
        story.append(Paragraph(receipt.warranty_terms, body))
    else:
        story.append(Paragraph("No warranty details were provided.", body))

    story.append(Paragraph("Verification", h2))
    if receipt.worker_verified_at:
        story.append(Paragraph(
            f"Worker verified: {receipt.worker_verified_at.strftime('%d %b %Y, %H:%M')}", body))
    if receipt.customer_confirmed_at:
        story.append(Paragraph(
            f"Customer confirmed: {receipt.customer_confirmed_at.strftime('%d %b %Y, %H:%M')}", body))
    story.append(Paragraph(f"Receipt version: {receipt.current_version}", body))

    story.append(Spacer(1, 10))
    story.append(HRFlowable(width="100%", thickness=1, color=GREY))
    story.append(Paragraph(
        "This receipt is a record of the service details agreed by the worker and "
        "the customer. It is a shared service record, not independent proof of "
        "payment or a legal warranty guarantee. "
        f"Generated by KaamKaagaz on {datetime.now().strftime('%d %b %Y')}.",
        small))
    doc.build(story)
    return buf.getvalue()
