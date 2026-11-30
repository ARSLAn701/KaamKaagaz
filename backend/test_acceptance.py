"""End-to-end acceptance tests for KaamKaagaz (Flask test client).

Covers the exact acceptance scenario from the spec plus:
  * correction request -> worker revise -> re-confirm
  * missing prices -> clarification questions
  * conflicting totals flagged
  * unpaid job
  * duplicate submit / duplicate confirm rejected
  * confirmed receipt immutability
  * PDF generation (200 + %PDF header)
  * search finds the receipt

Run:  python test_acceptance.py
Exit code 0 = all checks passed.
"""
import os
import sys

# Fresh database for a deterministic run
DB = os.path.join(os.path.dirname(os.path.abspath(__file__)), "kaamkaagaz.db")
if os.path.exists(DB):
    os.remove(DB)

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from app import app, init_db  # noqa: E402

PASS = []
FAIL = []


def check(name, cond, detail=""):
    if cond:
        PASS.append(name)
        print(f"  PASS  {name}")
    else:
        FAIL.append(name)
        print(f"  FAIL  {name}  {detail}")


AC_TRANSCRIPT = (
    "Rahul Sharma ke ghar AC repair kiya. Gas refill 1200 rupaye ka, "
    "capacitor 450 rupaye ka, labour 500 rupaye. Total 2150 rupaye. "
    "30 din ki warranty hai. Cash payment mil gaya."
)


def main():
    init_db()
    client = app.test_client()

    print("== 1. Health + demo worker ==")
    r = client.get("/api/health")
    check("health 200", r.status_code == 200, r.status_code)
    r = client.get("/api/workers/me")
    check("demo worker is Ramesh Kumar",
          r.status_code == 200 and r.get_json()["name"] == "Ramesh Kumar", r.data[:200])

    print("== 2. Acceptance scenario: create + extract ==")
    r = client.post("/api/receipts", json={
        "customer_name": "Rahul Sharma", "customer_phone": "98765 00001",
        "category": "AC Repair", "service_date": "2026-11-27",
        "location": "Kothrud, Pune",
    })
    check("create receipt 201", r.status_code == 201, r.status_code)
    rid = r.get_json()["id"]

    r = client.post(f"/api/receipts/{rid}/extract", json={"transcript": AC_TRANSCRIPT})
    check("extract 200", r.status_code == 200, r.status_code)
    body = r.get_json()
    ex = body["extraction"]
    mats = {m["name"]: m["price"] for m in ex["materials"]}
    check("gas refill = 1200", mats.get("Gas refill") == 1200, str(mats))
    check("capacitor = 450", mats.get("Capacitor") == 450, str(mats))
    check("labour = 500", ex["charges"]["labour"] == 500, str(ex["charges"]))
    check("total = 2150", ex["charges"]["total"] == 2150, str(ex["charges"]))
    check("warranty 30 days", ex["warranty"]["duration"] == 30
          and ex["warranty"]["unit"] == "days", str(ex["warranty"]))
    check("payment cash + paid", ex["payment"]["method"] == "cash"
          and ex["payment"]["status"] == "paid", str(ex["payment"]))
    check("category AC Repair", ex["service"]["category"] == "AC Repair")
    check("work performed has gas + capacitor",
          any("Gas" in w for w in ex["service"]["work_performed"])
          and any("Capacitor" in w for w in ex["service"]["work_performed"]),
          str(ex["service"]["work_performed"]))
    check("local engine used (no keys)", body["engine"] == "local", body["engine"])
    check("no missing fields for full transcript",
          ex["extraction"]["missing_fields"] == [], str(ex["extraction"]))

    print("== 3. Submit -> customer view -> confirm ==")
    r = client.post(f"/api/receipts/{rid}/submit")
    check("submit 200", r.status_code == 200, r.status_code)
    check("status AWAITING", r.get_json()["current_status"]
          == "AWAITING_CUSTOMER_CONFIRMATION", r.get_json().get("current_status"))
    check("worker_verified_at set", bool(r.get_json().get("worker_verified_at")))
    token = r.get_json()["customer_token"]
    check("customer token present", bool(token))

    r = client.post(f"/api/receipts/{rid}/submit")
    check("duplicate submit rejected 409", r.status_code == 409, r.status_code)

    r = client.get(f"/api/customer/receipts/{token}")
    check("customer page 200", r.status_code == 200, r.status_code)
    check("customer view shows total 2150", r.get_json()["total_amount"] == 2150)
    check("customer view hides internal ids", "customer_token" not in r.get_json()
          and "id" not in r.get_json())

    r = client.post(f"/api/customer/receipts/{token}/confirm")
    check("customer confirm 200", r.status_code == 200, r.status_code)
    check("status CONFIRMED", r.get_json()["current_status"] == "CONFIRMED")
    check("customer_confirmed_at set", bool(r.get_json().get("customer_confirmed_at")))

    r = client.post(f"/api/customer/receipts/{token}/confirm")
    check("duplicate confirm rejected 409", r.status_code == 409, r.status_code)

    r = client.get(f"/api/receipts/{rid}")
    check("version history has >= 2 versions (draft v1 + submitted v2)",
          len(r.get_json()["versions"]) >= 2, str(len(r.get_json()["versions"])))

    print("== 4. Confirmed receipt is immutable ==")
    r = client.put(f"/api/receipts/{rid}", json={"labour_charge": 999})
    check("edit confirmed -> 409", r.status_code == 409, r.status_code)

    print("== 5. PDF ==")
    r = client.get(f"/api/receipts/{rid}/pdf")
    check("PDF 200", r.status_code == 200, r.status_code)
    check("PDF content-type", "application/pdf" in r.headers.get("Content-Type", ""))
    check("PDF header present", r.data[:5] == b"%PDF-", r.data[:20])
    check("PDF non-trivial size", len(r.data) > 2000, str(len(r.data)))

    print("== 6. Search finds it ==")
    r = client.get("/api/receipts/search", query_string={"q": "Rahul Sharma"})
    check("search by customer name", any(x["id"] == rid for x in r.get_json()))
    r = client.get("/api/receipts/search", query_string={"q": "AC Repair"})
    check("search by category", any(x["id"] == rid for x in r.get_json()))
    r = client.get("/api/receipts/search", query_string={"q": "zzzz no match"})
    check("no-match search returns empty", r.get_json() == [])

    print("== 7. Correction flow: request -> revise -> re-confirm ==")
    r = client.post("/api/receipts", json={
        "customer_name": "Neha Kulkarni", "category": "Plumbing",
        "service_date": "2026-11-27"})
    rid2 = r.get_json()["id"]
    client.post(f"/api/receipts/{rid2}/extract", json={
        "transcript": "Neha Kulkarni ke ghar tap repair kiya. Washer 100 rupaye ka, "
                      "labour 300 rupaye. Total 400 rupaye. Cash payment mil gaya."})
    r = client.post(f"/api/receipts/{rid2}/submit")
    token2 = r.get_json()["customer_token"]
    check("second receipt submitted", r.status_code == 200, r.status_code)

    r = client.post(f"/api/customer/receipts/{token2}/correction",
                    json={"note": "Labour 300 nahi, 250 tha."})
    check("correction request 200", r.status_code == 200, r.status_code)
    check("status CORRECTION_REQUESTED",
          r.get_json()["current_status"] == "CORRECTION_REQUESTED")

    r = client.post(f"/api/customer/receipts/{token2}/confirm")
    check("confirm blocked while correction requested (409)", r.status_code == 409)

    r = client.post(f"/api/receipts/{rid2}/revise",
                    json={"labour_charge": 250})
    check("worker revise 200", r.status_code == 200, r.status_code)
    body2 = r.get_json()
    check("revised total = 350", body2["total_amount"] == 350, str(body2["total_amount"]))
    check("version bumped to 3 (draft v1, submitted v2, revised v3)",
          body2["current_version"] == 3, str(body2["current_version"]))
    check("back to AWAITING", body2["current_status"]
          == "AWAITING_CUSTOMER_CONFIRMATION")

    r = client.post(f"/api/customer/receipts/{token2}/confirm")
    check("re-confirm after revision -> CONFIRMED",
          r.status_code == 200 and r.get_json()["current_status"] == "CONFIRMED",
          r.status_code)

    print("== 8. Missing prices -> clarification questions ==")
    r = client.post("/api/receipts", json={
        "customer_name": "Sunita Rao", "category": "Electrical",
        "service_date": "2026-11-27"})
    rid3 = r.get_json()["id"]
    r = client.post(f"/api/receipts/{rid3}/extract", json={
        "transcript": "Sunita Rao ke ghar fan repair kiya aur switch badla."})
    body3 = r.get_json()
    qs = [q["question"] for q in body3["clarification_questions"]]
    check("clarification questions generated", len(qs) >= 2, str(qs))
    check("asks switch price", any("Switch" in q for q in qs), str(qs))
    check("asks labour charge", any("Labour" in q for q in qs), str(qs))
    check("asks warranty", any("warranty" in q.lower() for q in qs), str(qs))
    check("total is None (not invented)",
          body3["receipt"]["total_amount"] is None)
    check("submit blocked without total (422)",
          client.post(f"/api/receipts/{rid3}/submit").status_code == 422)

    print("== 9. Conflicting totals flagged ==")
    r = client.post("/api/receipts", json={
        "customer_name": "Amit Shah", "category": "AC Repair",
        "service_date": "2026-11-27"})
    rid4 = r.get_json()["id"]
    r = client.post(f"/api/receipts/{rid4}/extract", json={
        "transcript": "Amit Shah ke ghar AC repair kiya. Gas refill 1200 rupaye ka, "
                      "labour 500 rupaye. Total 2150 rupaye. Cash payment mil gaya."})
    unc = r.get_json()["extraction"]["extraction"]["uncertain_fields"]
    check("spoken-vs-calculated conflict flagged",
          any("2,150" in u and "1,700" in u for u in unc), str(unc))

    print("== 10. Unpaid job ==")
    r = client.post("/api/receipts", json={
        "customer_name": "Priya Patil", "category": "Plumbing",
        "service_date": "2026-11-27"})
    rid5 = r.get_json()["id"]
    r = client.post(f"/api/receipts/{rid5}/extract", json={
        "transcript": "Priya Patil ke ghar kitchen tap leakage repair kiya. "
                      "Washer 80 rupaye ka, labour 300 rupaye. Total 380 rupaye. "
                      "7 din ki warranty. Payment abhi nahi mila."})
    ex5 = r.get_json()["extraction"]
    check("unpaid detected", ex5["payment"]["status"] == "unpaid", str(ex5["payment"]))
    check("unpaid total 380", ex5["charges"]["total"] == 380)
    check("warranty 7 days", ex5["warranty"]["duration"] == 7)
    r = client.get("/api/receipts/search", query_string={"q": "unpaid"})
    check("search 'unpaid' finds it", any(x["id"] == rid5 for x in r.get_json()))

    print("== 11. Seed data present ==")
    r = client.get("/api/receipts")
    nums = [x["receipt_number"] for x in r.get_json()]
    check("seed A present", "KK-SEED-A" in nums, str(nums))
    check("seed B present", "KK-SEED-B" in nums)
    check("seed C present", "KK-SEED-C" in nums)
    check("seed D draft present", "KK-SEED-D" in nums)
    check("seed E correction present", "KK-SEED-E" in nums)
    statuses = {x["receipt_number"]: x["current_status"] for x in r.get_json()}
    check("seed A confirmed", statuses.get("KK-SEED-A") == "CONFIRMED")
    check("seed B awaiting", statuses.get("KK-SEED-B")
          == "AWAITING_CUSTOMER_CONFIRMATION")
    check("seed E correction requested",
          statuses.get("KK-SEED-E") == "CORRECTION_REQUESTED")

    print()
    print(f"RESULT: {len(PASS)} passed, {len(FAIL)} failed")
    if FAIL:
        print("FAILED:", FAIL)
        sys.exit(1)
    print("ALL ACCEPTANCE CHECKS PASSED")


if __name__ == "__main__":
    main()
