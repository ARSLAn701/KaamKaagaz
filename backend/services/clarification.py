"""Smart clarification engine.

Turns extraction.missing_fields into plain-language questions in the
worker's language. The worker answers by voice/text or marks a field
"not provided" — the app never pesters for information that is not needed
for an understandable, accurate receipt.
"""

QUESTIONS = {
    "hi": {
        "material_price:{name}": "{name} ka charge kitna tha?",
        "labour_charge": "Labour charge kitna liya?",
        "warranty": "Kya koi warranty di hai? Agar haan, kitne din ki?",
        "payment_status": "Payment mil gaya hai ya baaki hai?",
        "total": "Total amount kitna hua?",
        "customer_name": "Customer ka naam kya hai?",
    },
    "en": {
        "material_price:{name}": "What was the charge for {name}?",
        "labour_charge": "What was the labour charge?",
        "warranty": "Was any warranty given? If yes, for how many days?",
        "payment_status": "Has the payment been received or is it pending?",
        "total": "What was the total amount?",
        "customer_name": "What is the customer's name?",
    },
    "mr": {
        "material_price:{name}": "{name} चा चार्ज किती होता?",
        "labour_charge": "मजुरी किती घेतली?",
        "warranty": "कोणतीही वॉरंटी दिली आहे का? असल्यास, किती दिवसांची?",
        "payment_status": "पेमेंट मिळाले आहे की बाकी आहे?",
        "total": "एकूण रक्कम किती झाली?",
        "customer_name": "ग्राहकाचे नाव काय आहे?",
    },
}


def generate_questions(missing_fields, language="hi"):
    """Return a list of {field, question} for each missing field."""
    lang = language if language in QUESTIONS else "hi"
    table = QUESTIONS[lang]
    out = []
    for field in missing_fields or []:
        if field.startswith("material_price:"):
            name = field.split(":", 1)[1]
            out.append({
                "field": field,
                "question": table["material_price:{name}"].format(name=name),
            })
        elif field in table:
            out.append({"field": field, "question": table[field]})
    return out
