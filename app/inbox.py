import imaplib
import os
import re
import ssl
from datetime import datetime
from email import policy
from email.parser import BytesParser
from html.parser import HTMLParser

from pydantic import BaseModel, Field, field_validator

HOST = os.getenv("IMAP_HOST", "")
USER = os.getenv("IMAP_USER", "")
ADDRESS = os.getenv("MAIL_ADDRESS", USER)
MAX_BYTES = 1_000_000
SUBJECT_TAG = os.getenv("IMAP_SUBJECT_TAG", "").strip()
if SUBJECT_TAG and not re.fullmatch(r"[a-zA-Z0-9_-]{3,48}", SUBJECT_TAG):
    raise ValueError("Invalid IMAP_SUBJECT_TAG")


class Letter(BaseModel):
    body: str = Field(max_length=12000)
    subject: str = Field("", max_length=300)
    sender: str = Field("", max_length=300)
    received: datetime | None = None

    @field_validator("body")
    @classmethod
    def nonempty(cls, v):
        if not v.strip():
            raise ValueError("Empty")
        return v.strip()


class Plain(HTMLParser):
    def __init__(self):
        super().__init__()
        self.parts = []
        self.hidden = 0

    def handle_starttag(self, tag, attrs):
        if tag in ("script", "style", "head"):
            self.hidden += 1

    def handle_endtag(self, tag):
        if tag in ("script", "style", "head"):
            self.hidden = max(0, self.hidden - 1)

    def handle_data(self, data):
        if not self.hidden:
            self.parts.append(data)


def parse(blob):
    if len(blob) > MAX_BYTES:
        raise ValueError("File too large")
    msg = BytesParser(policy=policy.default).parsebytes(blob)
    part = msg.get_body(preferencelist=("plain", "html"))
    body = part.get_content() if part else ""
    if part and part.get_content_type() == "text/html":
        parser = Plain()
        parser.feed(body)
        body = " ".join(parser.parts)
    received = getattr(msg.get("date"), "datetime", None)
    letter = Letter(
        body=body,
        subject=str(msg.get("subject", "")),
        sender=str(msg.get("from", "")),
        received=received,
    )
    refs = re.findall(
        r"<[^<>\s]+>", f"{msg.get('in-reply-to', '')} {msg.get('references', '')}"
    )
    return letter, str(msg.get("message-id", "")).strip(), refs


def poll(cursor, save, *, stop=None, connected=None):
    # UIDVALIDITY identifies the mailbox generation. Never mark messages as read.
    with imaplib.IMAP4_SSL(
        HOST,
        int(os.getenv("IMAP_PORT", "993")),
        ssl_context=ssl.create_default_context(),
        timeout=15,
    ) as box:
        box.login(USER, os.environ["IMAP_PASSWORD"])
        if box.select("INBOX", readonly=True)[0] != "OK":
            raise ValueError("INBOX")
        epoch = box.response("UIDVALIDITY")[1][0].decode()
        while True:
            fetch_new(box, epoch, cursor, save)
            if stop is None:
                return
            if connected:
                connected()
            if stop.wait(2):
                return


def fetch_new(box, epoch, cursor, save):
    last = cursor(epoch)
    criteria = f"UID {last + 1}:*"
    if SUBJECT_TAG:
        criteria += f' SUBJECT "{SUBJECT_TAG}"'
    ok, data = box.uid("SEARCH", None, criteria)
    if ok != "OK":
        raise ValueError("search")
    for uid in sorted(int(v) for v in data[0].split() if int(v) > last)[:25]:
        ok, rows = box.uid(
            "FETCH", str(uid), f"(BODY.PEEK[]<0.{MAX_BYTES + 1}> INTERNALDATE)"
        )
        if ok != "OK":
            raise ValueError("fetch")
        header, blob = next(r for r in rows if isinstance(r, tuple))
        try:
            letter, mid, refs = parse(blob)
            if SUBJECT_TAG and SUBJECT_TAG.lower() not in letter.subject.lower():
                continue
            stamp = re.search(rb'INTERNALDATE "([^"]+)"', header)
            if stamp:
                letter.received = datetime.strptime(
                    stamp[1].decode().strip(), "%d-%b-%Y %H:%M:%S %z"
                )
            save(epoch, uid, letter, mid, refs)
        except (ValueError, LookupError, UnicodeError):
            save(epoch, uid, None, "", [])
