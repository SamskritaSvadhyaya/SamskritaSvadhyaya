#!/usr/bin/env python3
"""Email the readers who ticked "Email me when new chapters are released" when something NEW is
added to the site (a new chapter, dashaka, sarga, Kavyakusumanjali piece or text). Edits to pages
already on the site send nothing.

Runs on GitHub (.github/workflows/announce.yml) after every publish. announced.json (committed) lists
every page already announced; anything in texts.json that is not in it is new. All new pages of one
publish go in ONE email, sent through Brevo from the site's own Gmail address with every reader in Bcc (readers never see
each other's addresses).

Secrets (repository settings -> Secrets and variables -> Actions):
  SENDER_EMAIL         the site's Gmail address (verified as a sender in Brevo)
  BREVO_API_KEY        the Brevo (free email service) API key - sends the email
                       (or, instead of Brevo: GMAIL_APP_PASSWORD, an app password of that Gmail)
  GDRIVE_SA_KEY        the website-updater service account (also needs the "Cloud Datastore Viewer"
                       role in Google Cloud project samskrita-svadhyaya, to read the subscriber list)
Without them nothing is sent and nothing is recorded, so the pages are announced once it is set up.

The repo and its Actions logs are PUBLIC: never print a reader's address.

    python announce.py            # send (if anything is new) and update announced.json
    python announce.py --dry-run  # show the email and how many readers would get it; send nothing
    python announce.py --init     # mark everything on the site now as announced (no email)
"""
import json
import os
import smtplib
import sys
from email.message import EmailMessage
from html import escape
from pathlib import Path

ROOT = Path(__file__).resolve().parent
STATE = ROOT / "announced.json"
SITE = "https://samskritasvadhyaya.github.io/SamskritaSvadhyaya/"
PROJECT = "samskrita-svadhyaya"
PER_WORK = 10            # list at most this many new pages of one work, then "and N more"


def pages():
    """[(path, group label, page label)] for every page on the site, in texts.json order."""
    out = []
    for e in json.loads((ROOT / "texts.json").read_text(encoding="utf-8")):
        if e.get("type") == "text":
            out.append((e["slug"], e["title"], e["title"]))
        groups = [(f"{e['slug']}/{w['slug']}", f"{e['title']} · {w['title']}", w) for w in e.get("works", [])]
        groups += [(e["slug"], e["title"], e)]
        for base, label, w in groups:
            for c in w.get("chapters", []):
                name = c["title"] + (f" - {c['subject']}" if c.get("subject") and c["subject"] != c["title"] else "")
                out.append((f"{base}/{c['slug']}", label, name))
    return out


def subscribers():
    import requests
    from google.auth.transport.requests import Request
    from google.oauth2 import service_account
    info = json.loads(os.environ["GDRIVE_SA_KEY"].lstrip("﻿").strip())
    creds = service_account.Credentials.from_service_account_info(
        info, scopes=["https://www.googleapis.com/auth/datastore"])
    creds.refresh(Request())
    url = f"https://firestore.googleapis.com/v1/projects/{PROJECT}/databases/(default)/documents/subscribers"
    emails, token = set(), None
    while True:
        r = requests.get(url, headers={"Authorization": "Bearer " + creds.token},
                         params={"pageSize": 300, **({"pageToken": token} if token else {})}, timeout=60)
        if r.status_code == 403:
            raise SystemExit("The service account may not read the subscriber list yet: give it the "
                             "'Cloud Datastore Viewer' role in Google Cloud (IAM).")
        r.raise_for_status()
        for d in r.json().get("documents", []):
            em = d.get("fields", {}).get("email", {}).get("stringValue", "").strip()
            if "@" in em:
                emails.add(em.lower())
        token = r.json().get("nextPageToken")
        if not token:
            return sorted(emails)


def message(new):
    groups = {}
    for path, group, name in new:
        groups.setdefault(group, []).append((path, name))
    text = ["Namaste,", "", "New on Samskrita Svadhyaya:", ""]
    html = ["<p>Namaste,</p>", "<p>New on Samskrita Svadhyaya:</p>"]
    for group, items in groups.items():
        text.append(group)
        html.append(f"<p><strong>{escape(group)}</strong></p><ul>")
        for path, name in items[:PER_WORK]:
            text.append(f"  • {name}\n    {SITE}{path}/")
            html.append(f'<li><a href="{SITE}{path}/">{escape(name)}</a></li>')
        if len(items) > PER_WORK:
            text.append(f"  … and {len(items) - PER_WORK} more")
            html.append(f"<li>… and {len(items) - PER_WORK} more</li>")
        text.append("")
        html.append("</ul>")
    stop = ("You get this email because you ticked \"Email me when new chapters are released\" on the "
            "website. To stop, untick it on your Account page:")
    text += [stop, SITE + "account/"]
    html.append(f'<p style="color:#666;font-size:90%">{escape(stop)} <a href="{SITE}account/">Account page</a></p>')
    if len(new) == 1:
        subject = f"New on Samskrita Svadhyaya: {new[0][1]} · {new[0][2]}"
    else:
        subject = f"New on Samskrita Svadhyaya: {len(new)} new pages"
    return subject, "\n".join(text), "\n".join(html)


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    dry = "--dry-run" in sys.argv
    current = pages()
    if "--init" in sys.argv or not STATE.exists():
        STATE.write_text(json.dumps(sorted(p for p, _, _ in current), indent=1) + "\n", encoding="utf-8")
        print(f"announced.json: {len(current)} pages marked as already announced (no email).")
        return
    done = set(json.loads(STATE.read_text(encoding="utf-8")))
    new = [p for p in current if p[0] not in done]
    if not new:
        print("Nothing new to announce.")
        return
    subject, text, html = message(new)
    print("Subject: " + subject + "\n\n" + text + "\n")
    sender = (os.environ.get("SENDER_EMAIL") or os.environ.get("GMAIL_ADDRESS") or "").strip()
    brevo = os.environ.get("BREVO_API_KEY", "").strip()
    password = os.environ.get("GMAIL_APP_PASSWORD", "").strip()
    if not (sender and (brevo or password) and os.environ.get("GDRIVE_SA_KEY")):
        print("Emails are not set up yet (SENDER_EMAIL + BREVO_API_KEY, and GDRIVE_SA_KEY): nothing sent."
              " These pages will be announced once it is set up.")
        return
    to = subscribers()
    print(f"{len(to)} reader(s) on the list.")
    if dry:
        print("Dry run: nothing sent.")
        return
    if to and brevo:                                   # Brevo (free): at most 99 recipients per email
        import requests
        for i in range(0, len(to), 90):
            r = requests.post("https://api.brevo.com/v3/smtp/email", timeout=60, headers={"api-key": brevo}, json={
                "sender": {"name": "Samskrita Svadhyaya", "email": sender},
                "to": [{"email": sender}], "bcc": [{"email": e} for e in to[i:i + 90]],
                "subject": subject, "textContent": text, "htmlContent": html})
            if not r.ok:
                raise SystemExit(f"Brevo said {r.status_code}: " + ("(details hidden: they name addresses)" if "@" in r.text else r.text[:300]))
        print(f"Sent to {len(to)} reader(s).")
    elif to:
        msg = EmailMessage()
        msg["Subject"], msg["From"], msg["To"] = subject, f"Samskrita Svadhyaya <{sender}>", sender
        msg["Bcc"] = ", ".join(to)
        msg.set_content(text)
        msg.add_alternative(html, subtype="html")
        with smtplib.SMTP_SSL("smtp.gmail.com", 465, timeout=60) as s:
            s.login(sender, password.replace(" ", ""))
            s.send_message(msg)
        print(f"Sent to {len(to)} reader(s).")
    STATE.write_text(json.dumps(sorted(done | {p for p, _, _ in new}), indent=1) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
