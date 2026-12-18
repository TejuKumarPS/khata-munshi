"""Demo shop seed data and reset logic for Sharma General Store."""

import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Tuple

from shared import db

# (customer_id, name, name_hi, description, description_hi, target_balance, last_days_ago, entries)
# Each entry tuple: (days_ago, type, amount, note, transcript)
SEED_CUSTOMERS: List[Tuple[str, str, str, str, str, int, int, List[Tuple[int, str, int, str, str]]]] = [
    (
        "c001", "Ramesh", "रमेश", "dairy wala", "डेयरी वाला", 450, 9,
        [
            (18, "credit", 350, "atta, tel", "Ramesh dairy wala 350 udhaar"),
            (13, "credit", 250, "cheeni, chai", "Ramesh dairy wala 250 udhaar"),
            (9, "payment", 150, "cash", "Ramesh dairy wala ne 150 diye"),
        ],
    ),
    (
        "c002", "Ramesh", "रमेश", "bhaiya, B-block", "भैया, बी-ब्लॉक", 1200, 15,
        [
            (25, "credit", 800, "monthly rashan", "Ramesh bhaiya 800 udhaar"),
            (15, "credit", 400, "dal, chawal", "Ramesh bhaiya B-block 400 udhaar"),
        ],
    ),
    (
        "c003", "Sunita", "सुनीता", "aunty, 2nd floor", "आंटी, दूसरी मंज़िल", 300, 3,
        [
            (10, "credit", 400, "doodh, bread", "Sunita aunty 400 udhaar"),
            (3, "payment", 100, "part payment", "Sunita aunty ne 100 wapas kiye"),
        ],
    ),
    (
        "c004", "Mohan", "मोहन", "chacha, tailor", "चाचा, दर्जी", 0, 6,
        [
            (14, "credit", 200, "chai, biscuit", "Mohan chacha 200 udhaar"),
            (6, "payment", 200, "settled", "Mohan chacha ne 200 chukta kiye"),
        ],
    ),
    (
        "c005", "Priya", "प्रिया", "hostel student", "हॉस्टल वाली", 180, 1,
        [
            (6, "credit", 120, "maggi, coffee", "Priya hostel 120 udhaar"),
            (1, "credit", 60, "snacks", "Priya ne 60 ka samaan liya"),
        ],
    ),
    (
        "c006", "Aslam", "असलम", "rickshaw wala", "रिक्शा वाला", 640, 11,
        [
            (20, "credit", 500, "rashan", "Aslam rickshaw wala 500 udhaar"),
            (15, "payment", 160, "cash", "Aslam ne 160 diye"),
            (11, "credit", 300, "tel, sabzi", "Aslam 300 udhaar"),
        ],
    ),
    (
        "c007", "Geeta", "गीता", "maid, Mehta ji ke ghar", "मेहता जी के घर की कामवाली", 0, 12,
        [
            (19, "credit", 150, "sabun, surf", "Geeta 150 udhaar"),
            (12, "payment", 150, "paid full", "Geeta ne 150 wapas kiye"),
        ],
    ),
    (
        "c008", "Vikram", "विक्रम", "gym trainer", "जिम ट्रेनर", 950, 8,
        [
            (18, "credit", 650, "eggs, oats, peanut butter", "Vikram gym trainer 650 udhaar"),
            (8, "credit", 300, "doodh, paneer", "Vikram 300 udhaar"),
        ],
    ),
    (
        "c009", "Kamla", "कमला", "sabzi wali", "सब्ज़ी वाली", 220, 2,
        [
            (8, "credit", 300, "masala, namak", "Kamla sabzi wali 300 udhaar"),
            (2, "payment", 80, "cash", "Kamla ne 80 diye"),
        ],
    ),
    (
        "c010", "Imran", "इमरान", "electrician", "इलेक्ट्रीशियन", 0, 3,
        [
            (10, "credit", 250, "cold drink, chips", "Imran electrician 250 udhaar"),
            (3, "payment", 250, "UPI", "Imran ne 250 wapas kiye"),
        ],
    ),
    (
        "c011", "Pooja", "पूजा", "school teacher", "स्कूल की टीचर", 500, 20,
        [
            (30, "credit", 350, "stationery, biscuits", "Pooja teacher 350 udhaar"),
            (20, "credit", 150, "chai patti, doodh", "Pooja 150 udhaar"),
        ],
    ),
    (
        "c012", "Deepak", "दीपक", "paas wali dukaan", "बगल की दुकान", 75, 4,
        [
            (11, "credit", 175, "matchbox, paani", "Deepak 175 udhaar"),
            (4, "payment", 100, "cash", "Deepak ne 100 wapas kiye"),
        ],
    ),
]


def _clear_table(table_name: str, key_names: List[str]) -> None:
    tbl = db.table(table_name)
    expr_names = {f"#k{i}": k for i, k in enumerate(key_names)}
    proj = ",".join(expr_names.keys())
    items = db._scan_all(tbl, ProjectionExpression=proj, ExpressionAttributeNames=expr_names)
    if not items:
        return
    with tbl.batch_writer() as batch:
        for item in items:
            batch.delete_item(Key={k: item[k] for k in key_names})


def seed_all() -> Dict[str, Any]:
    """Clear all four DynamoDB tables and insert the 12 demo shop customers and entries."""
    now = datetime.now(timezone.utc)

    _clear_table(db.CUSTOMERS_TABLE, ["customer_id"])
    _clear_table(db.ENTRIES_TABLE, ["customer_id", "ts"])
    _clear_table(db.REMINDERS_TABLE, ["customer_id"])
    _clear_table(db.SUMMARIES_TABLE, ["date"])

    cust_tbl = db.table(db.CUSTOMERS_TABLE)
    entry_tbl = db.table(db.ENTRIES_TABLE)

    created_at = (now - timedelta(days=35)).isoformat(timespec="milliseconds").replace("+00:00", "Z")
    total_entries = 0

    with cust_tbl.batch_writer() as c_batch:
        for cid, name, name_hi, desc, desc_hi, _, _, _ in SEED_CUSTOMERS:
            c_batch.put_item(
                Item={
                    "customer_id": cid,
                    "name": name,
                    "name_hi": name_hi,
                    "description": desc,
                    "description_hi": desc_hi,
                    "created_at": created_at,
                }
            )

    with entry_tbl.batch_writer() as e_batch:
        for cid, _, _, _, _, _, _, entries in SEED_CUSTOMERS:
            for idx, (days_ago, kind, amount, note, transcript) in enumerate(entries):
                # Subtract 5 extra minutes so days_since_last_entry never drops by 1 due to sub-second drift
                dt = now - timedelta(days=days_ago, minutes=5, seconds=idx)
                ts = dt.isoformat(timespec="milliseconds").replace("+00:00", "Z")
                e_batch.put_item(
                    Item={
                        "customer_id": cid,
                        "ts": ts,
                        "entry_id": str(uuid.uuid4()),
                        "type": kind,
                        "amount": amount,
                        "note": note,
                        "transcript": transcript,
                        "day": db.ist_day(ts),
                        "voided": False,
                        "voided_reason": "",
                        "corrects_entry_id": "",
                    }
                )
                total_entries += 1

    return {"customers": len(SEED_CUSTOMERS), "entries": total_entries}
