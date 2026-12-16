"""Isolated GreenMail smoke test. Run only with the disposable server described in README."""

import os
import smtplib
import ssl
import tempfile
from email.message import EmailMessage
from unittest.mock import patch

with tempfile.TemporaryDirectory() as tmp:
    os.environ.update(
        DATA_DIR=tmp,
        IMAP_HOST="127.0.0.1",
        IMAP_PORT="3993",
        IMAP_USER="inbox",
        IMAP_PASSWORD="localpass",
        MODE="rules",
    )
    from app import main, inbox
    from tests.cases import cases

    main.Base.metadata.create_all(main.db)
    # Pin this ephemeral test server's own certificate. Its CN is not a DNS name.
    cert = ssl.get_server_certificate(("127.0.0.1", 3993))
    ctx = ssl.create_default_context(cadata=cert)
    ctx.check_hostname = False
    with smtplib.SMTP("127.0.0.1", 3025, timeout=10) as smtp:
        for i in [0, 8]:
            msg = EmailMessage()
            msg["Message-ID"] = f"<mail{i}@example.test>"
            if i:
                msg["In-Reply-To"] = "<mail0@example.test>"
            msg["From"] = "client@example.test"
            msg["To"] = "inbox@example.test"
            msg["Subject"] = "Расчёт перевозки"
            msg.set_content(cases[i][0])
            smtp.send_message(msg)
    with patch.object(inbox.ssl, "create_default_context", return_value=ctx):
        for _ in range(2):
            inbox.poll(main.cursor, main.save)
            while main.process():
                pass
    update, original = main.listing()
    assert update["linked"] == original["id"]
    assert original["fields"]["weight_kg"] == 12000
    assert update["fields"]["weight_kg"] == 9500
    assert len(main.export().body.decode().splitlines()) == 2
    print("SMTP -> IMAPS x2 -> SQLite -> thread -> CSV: OK")
