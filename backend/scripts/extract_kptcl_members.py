"""Read only the four requested member columns from the association workbook."""

import datetime as dt
import json
import re
import sys

from openpyxl import load_workbook


def parse_dob(value):
    if isinstance(value, dt.datetime):
        value = value.date()
    elif not isinstance(value, dt.date):
        raw = str(value or "").strip()
        if not raw:
            return None, False
        for fmt in ("%d.%m.%Y", "%d/%m/%Y", "%d-%m-%Y", "%Y-%m-%d"):
            try:
                value = dt.datetime.strptime(raw, fmt).date()
                break
            except ValueError:
                pass
        else:
            return None, True
    if not dt.date(1920, 1, 1) <= value <= dt.date(2010, 12, 31):
        return None, True
    return value.isoformat(), False


sheet = load_workbook(sys.argv[1], read_only=True, data_only=True).active
header = [str(cell or "").strip().lower() for cell in next(sheet.iter_rows(min_row=9, max_row=9, values_only=True))]
assert all(label in header for label in ("name of the member", "d.o.b.", "design.", "l.m.no")), "Unexpected workbook headers"

records = []
seen = set()
invalid_date_rows = []
missing_date_rows = []
missing_designation_rows = []
for row_no, row in enumerate(sheet.iter_rows(min_row=10, values_only=True), 10):
    name, raw_dob, designation, raw_id = row[1], row[2], row[3], row[6]
    if raw_id is None or str(raw_id).strip() == "":
        continue
    member_no = str(int(raw_id)) if isinstance(raw_id, (int, float)) and float(raw_id).is_integer() else str(raw_id).strip()
    name = str(name or "").strip()
    designation = str(designation or "").strip()
    if not re.fullmatch(r"[0-9]{1,30}", member_no) or not name or len(name) > 100 or len(designation) > 100:
        raise ValueError(f"Invalid member ID, name, or designation at row {row_no}")
    if member_no in seen:
        raise ValueError(f"Duplicate L.M. number at row {row_no}")
    seen.add(member_no)
    dob, invalid = parse_dob(raw_dob)
    if invalid:
        invalid_date_rows.append(row_no)
    elif dob is None:
        missing_date_rows.append(row_no)
    if not designation:
        missing_designation_rows.append(row_no)
    records.append({"member_no": member_no, "full_name": name, "designation": designation, "date_of_birth": dob})

print(json.dumps({"records": records, "invalid_date_rows": invalid_date_rows,
                  "missing_date_count": len(missing_date_rows),
                  "missing_designation_count": len(missing_designation_rows)}))
