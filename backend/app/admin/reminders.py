from datetime import date, timedelta


def registration_reminders(hotels, today: date, window_days: int = 30):
    reminders = []
    for hotel in hotels:
        if hotel["status"] not in {"PENDING", "APPROVED"}:
            continue

        expiry = hotel["registration_valid_to"]
        status = hotel["registration_verification_status"]
        if status != "VERIFIED":
            kind, message, severity, due_date = (
                "VERIFICATION", "Complete the registration verification", "ACTION", None
            )
        elif expiry is not None and expiry < today:
            kind, message, severity, due_date = (
                "EXPIRY", "Registration expired", "OVERDUE", expiry
            )
        elif expiry is not None and expiry <= today + timedelta(days=window_days):
            kind, message, severity, due_date = (
                "EXPIRY", f"Registration expires within {window_days} days", "UPCOMING", expiry
            )
        else:
            continue

        reminders.append({
            "id": f"{hotel['id']}-{kind}",
            "hotel_id": hotel["id"],
            "hotel_name": hotel["hotel_name"],
            "kind": kind,
            "message": message,
            "severity": severity,
            "due_date": due_date,
            "days_remaining": (due_date - today).days if due_date else None,
        })

    priority = {"OVERDUE": 0, "ACTION": 1, "UPCOMING": 2}
    return sorted(reminders, key=lambda row: (
        priority[row["severity"]], row["due_date"] or date.max, row["hotel_id"]
    ))
