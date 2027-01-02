"""Pure notification rules. No credentials, network, or database side effects."""
from email.headerregistry import Address
from email.errors import HeaderParseError
from uuid import UUID

def safe_email(value):
    if not isinstance(value, str) or not value or len(value)>254 or any(c in value for c in "\r\n"):
        return None
    try:
        address=Address(addr_spec=value.strip())
        return address.addr_spec if address.username and "." in address.domain else None
    except (ValueError, TypeError, HeaderParseError):
        return None

def login_key(user_id, timestamp):
    if not isinstance(timestamp,int) or isinstance(timestamp,bool) or timestamp<=0:
        raise ValueError("Verified MFA timestamp required")
    return f"login:{UUID(str(user_id))}:{timestamp}"

def reminder_bucket(hotel, today):
    if hotel["status"] not in {"PENDING","APPROVED"}:
        return None
    if hotel["registration_verification_status"]!="VERIFIED":
        year,week,_=today.isocalendar()
        return f"verification:{year}-{week}", "VERIFICATION"
    expiry=hotel["registration_valid_to"]
    if not expiry: return None
    days=(expiry-today).days
    if days<0: bucket="OVERDUE"
    elif days==0: bucket="TODAY"
    elif days<=1: bucket="1"
    elif days<=7: bucket="7"
    elif days<=30: bucket="30"
    else: return None
    return f"{expiry.isoformat()}:{bucket}",bucket

def reminder_events(hotel, users, today):
    result=reminder_bucket(hotel,today)
    if result is None: return []
    key,detail=result
    prefix=f"reminder:{hotel['id']}:{key}"
    rows=[(prefix+":admin","ADMIN",None,hotel["id"],detail),
          (prefix+":hotel","HOTEL",None,hotel["id"],detail)]
    for user in users:
        uid=str(UUID(str(user)))
        rows.append((prefix+":user:"+uid,"USER",uid,hotel["id"],detail))
    return rows

def email_content(event_type, detail):
    # Generic wording deliberately excludes hotel names, account IDs and sensitive data.
    subjects={
        "HOTEL_REGISTERED":("Hotel registration received","A hotel registration was received and is pending review."),
        "HOTEL_STATUS":("Hotel registration status updated","Hotel registration status has changed. Please sign in to view details."),
        "ROLE_ASSIGNED":("Project Arrow access assigned","A Project Arrow access assignment was created for your account."),
        "ROLE_UPDATED":("Project Arrow access updated","Your Project Arrow access assignment was updated."),
        "LOGIN":("Successful administrator sign-in","An administrator sign-in was verified with MFA. If you did not sign in, review your account security."),
        "REMINDER":("Registration reminder","A hotel registration action or expiry review requires attention. Please contact your authorized administrator or sign in to review."),
    }
    title,body=subjects[event_type]
    if event_type=="REMINDER":
        body+= {"VERIFICATION":" Registration verification is pending.","OVERDUE":" Registration is overdue.","TODAY":" Registration expires today.","1":" Registration is due within one day.","7":" Registration is due within seven days.","30":" Registration is due within thirty days."}.get(detail,"")
    return "Project Arrow - "+title,body+"\n\nProject Arrow Notifications"
