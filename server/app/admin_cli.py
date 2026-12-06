"""Staff accounts from the server shell (prompt §12.1, Appendix B #17). The password is never taken from argv.

    python -m app.admin_cli create-admin --email you@example.org --role admin [--name "..."]
    python -m app.admin_cli set-password --email you@example.org

At a terminal the password is asked twice with getpass; when stdin is not a terminal (deploy scripts) it is read from
the first stdin line.
"""
import argparse
import getpass
import sys

from sqlalchemy import select

from .auth import ROLES, end_sessions, hash_password, password_problem
from .db import SessionLocal
from .models import AuditLog, StaffUser


def read_password() -> str:
    if not sys.stdin.isatty():
        return sys.stdin.readline().rstrip("\r\n")
    pw = getpass.getpass("Password: ")
    if pw != getpass.getpass("Repeat password: "):
        sys.exit("Passwords do not match")
    return pw


def main(argv=None) -> None:
    p = argparse.ArgumentParser(prog="python -m app.admin_cli")
    sub = p.add_subparsers(dest="cmd", required=True)
    c = sub.add_parser("create-admin", help="create a staff account (any role; default admin)")
    c.add_argument("--email", required=True)
    c.add_argument("--role", choices=ROLES, default="admin")
    c.add_argument("--name")
    s = sub.add_parser("set-password", help="reset a staff password and sign out its sessions")
    s.add_argument("--email", required=True)
    sub.add_parser("seed-example-analytics", help="add «مثال» dashboard rows (staging/demo only; refuses in production)")
    a = p.parse_args(argv)
    if a.cmd == "seed-example-analytics":
        return seed_example_analytics()
    email = a.email.strip().lower()
    if "@" not in email:
        sys.exit("Invalid email")

    with SessionLocal() as db:
        user = db.scalar(select(StaffUser).where(StaffUser.email == email))
        if a.cmd == "create-admin" and user:
            sys.exit("A staff account with this email already exists")
        if a.cmd == "set-password" and not user:
            sys.exit("No staff account with this email")
        pw = read_password()
        if err := password_problem(pw):
            sys.exit(err)
        if a.cmd == "create-admin":
            user = StaffUser(email=email, name=(a.name or email.split("@")[0]).strip(), role=a.role, status="active",
                             password_hash=hash_password(pw))
            db.add(user)
            db.flush()
            db.add(AuditLog(actor_id=None, action="cli.create_staff", entity="staff_user", entity_id=str(user.id),
                            diff={"email": email, "role": a.role}))
        else:
            user.password_hash = hash_password(pw)
            end_sessions(db, user.id)
            db.add(AuditLog(actor_id=None, action="cli.set_password", entity="staff_user", entity_id=str(user.id)))
        db.commit()
        print(f"OK: {email} ({user.role})")


def seed_example_analytics() -> None:
    from datetime import datetime, timezone

    from .auth import demo_mode, is_production
    from .seed import seed_dashboards
    if is_production() and not demo_mode():  # real production: never example rows (staging runs production + demo mode)
        sys.exit("Refused: TIBYAN_ENV=production without TIBYAN_DEMO_MODE=true")
    with SessionLocal() as db:
        seed_dashboards(db, datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0))
        db.commit()
    print("OK: example dashboard rows present")


if __name__ == "__main__":
    main()
