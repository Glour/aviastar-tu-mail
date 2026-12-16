import asyncio
import csv
import hashlib
import io
import json
import os
import re
import secrets
import threading
import time
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request, Response, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, SecretStr
from sqlalchemy import (
    case,
    JSON,
    Column,
    Float,
    Integer,
    String,
    create_engine,
    event,
    select,
    update,
    delete,
)
from sqlalchemy.orm import DeclarativeBase, Session

from . import analysis as ai, inbox

ROOT = Path(os.environ.get("DATA_DIR", "data"))
ROOT.mkdir(exist_ok=True)
db = create_engine(f"sqlite:///{ROOT}/cargo.sqlite", connect_args={"timeout": 15})
lock = threading.RLock()
PASSWORD = os.getenv("DEMO_PASSWORD", "")
RETENTION = int(os.getenv("RETENTION_DAYS", "7"))
LIMIT = int(os.getenv("DAILY_LIMIT", "100"))
status = {
    "imap": "Ожидание" if inbox.HOST else "Отключена",
    "last_sync": None,
    "skipped": 0,
}


class Base(DeclarativeBase):
    pass


class Mail(Base):
    __tablename__ = "mail"
    id = Column(Integer, primary_key=True)
    key = Column(String, unique=True)
    source = Column(String)
    mid = Column(String)
    refs = Column(JSON)
    letter = Column(JSON)
    created = Column(Float, default=time.time)
    state = Column(String, default="queued")
    fields = Column(JSON)
    evidence = Column(JSON)
    reason = Column(String, default="")
    linked = Column(Integer)
    history = Column(JSON, default=list)
    elapsed = Column(Float)
    model = Column(String)
    warnings = Column(JSON, default=list)


class Counter(Base):
    __tablename__ = "counters"
    name = Column(String, primary_key=True)
    value = Column(Integer)


# One process owns the IMAP reader, analysis worker and all browser sessions.
# Notify subscribers only once the write is committed, never on a rollback.
mail_revision = 0


@event.listens_for(Session, "after_flush")
def mark_mail_change(session, _context):
    if any(
        isinstance(obj, Mail) for obj in session.new | session.dirty | session.deleted
    ):
        session.info["mail_changed"] = True


@event.listens_for(Session, "after_commit")
def publish_change(session):
    global mail_revision
    if session.info.pop("mail_changed", False):
        mail_revision += 1


def today():
    return datetime.now(timezone.utc).date().isoformat()


def add(s, letter, source, mid="", refs=None, key=None):
    if not key:
        identity = mid or json.dumps(
            letter.model_dump(mode="json"), sort_keys=True, ensure_ascii=False
        )
        key = hashlib.sha256(identity.encode()).hexdigest()
    existing = s.scalar(select(Mail).where(Mail.key == key))
    if existing:
        return existing
    m = Mail(
        key=key,
        source=source,
        letter=letter.model_dump(mode="json"),
        mid=mid,
        refs=refs or [],
    )
    s.add(m)
    s.flush()
    return m


def cursor_name(epoch):
    return (
        "imap:"
        + hashlib.sha256(f"{inbox.HOST}/{inbox.USER}/{epoch}".encode()).hexdigest()
    )


def cursor(epoch):
    with Session(db) as s:
        row = s.get(Counter, cursor_name(epoch))
        return row.value if row else 0


def save(epoch, uid, letter, mid, refs):
    with lock, Session(db) as s, s.begin():
        if letter:
            add(s, letter, "IMAP", mid, refs)
        else:
            status["skipped"] += 1
        s.merge(Counter(name=cursor_name(epoch), value=uid))


def imap_connected():
    status.update(imap="Подключена", last_sync=time.time())


def sync(stop):
    while not stop.is_set():
        try:
            inbox.poll(cursor, save, stop=stop, connected=imap_connected)
        except Exception as e:
            status["imap"] = "Ошибка подключения · " + type(e).__name__
            stop.wait(5)


def take():
    with lock, Session(db) as s, s.begin():
        m = s.scalar(select(Mail).where(Mail.state == "queued").order_by(Mail.id))
        if not m:
            return
        # Keep the explicit selection across restarts without changing the mailbox default.
        cloud = m.model == "responses"
        if cloud or ai.MODE in ("openai", "responses"):
            count = s.get(Counter, today()) or Counter(name=today(), value=0)
            if count.value >= LIMIT:
                m.state = "error"
                m.reason = "Исчерпан дневной лимит OpenAI"
                return
            count.value += 1
            s.add(count)
        m.state = "processing"
        return m.id, (m.letter["subject"] + "\n" + m.letter["body"]).strip(), cloud


def process():
    task = take()
    if not task:
        return False
    ident, text, cloud = task
    start = time.monotonic()
    try:
        fields, evidence, reason, _ = ai.analyze(text, cloud=cloud)
    except Exception as e:
        with lock, Session(db) as s, s.begin():
            m = s.get(Mail, ident)
            m.state = "error"
            m.reason = "Не удалось обработать письмо · " + type(e).__name__
        return True
    with lock, Session(db) as s, s.begin():
        m = s.get(Mail, ident)
        m.elapsed = round(time.monotonic() - start, 3)
        m.fields = fields.model_dump()
        if cloud:
            m.model = "responses / " + ai.RESPONSES_MODEL
        else:
            m.model = ai.MODE if ai.MODE == "rules" else ai.MODE + " / " + ai.MODEL
        m.evidence = evidence
        m.reason = reason
        m.state = "ready"
        m.linked = None
        m.warnings = ai.warnings(text, fields)
        if fields.category == "request_update" and m.refs:
            matches = [
                p.id
                for p in s.scalars(select(Mail).where(Mail.mid.in_(m.refs)))
                if p.fields and p.fields["category"] == "new_request"
            ]
            if len(matches) == 1:
                m.linked = matches[0]
    return True


def cleanup():
    with lock, Session(db) as s, s.begin():
        old = time.time() - RETENTION * 86400
        ids = list(
            s.scalars(
                select(Mail.id).where(Mail.created < old, Mail.state != "processing")
            )
        )
        if ids:
            s.execute(update(Mail).where(Mail.linked.in_(ids)).values(linked=None))
            s.execute(delete(Mail).where(Mail.id.in_(ids)))
            s.info["mail_changed"] = True


def worker(stop):
    next_cleanup = 0
    while not stop.is_set():
        if time.time() > next_cleanup:
            cleanup()
            next_cleanup = time.time() + 3600
        if not process():
            stop.wait(0.5)


@asynccontextmanager
async def lifespan(api):
    Base.metadata.create_all(db)
    with Session(db) as s, s.begin():
        s.execute(update(Mail).where(Mail.state == "processing").values(state="queued"))
    stop = threading.Event()
    threads = [
        threading.Thread(target=fn, args=(stop,), daemon=True)
        for fn in ([worker, sync] if inbox.HOST else [worker])
    ]
    for t in threads:
        t.start()
    yield
    stop.set()
    for t in threads:
        t.join(2)


if os.getenv("SECURE_COOKIE") == "1" and not PASSWORD:
    raise RuntimeError("Set DEMO_PASSWORD before enabling HTTPS mode")

api = FastAPI(
    title="Авиастар-ТУ Mail",
    lifespan=lifespan,
    openapi_url=None if os.getenv("SECURE_COOKIE") == "1" else "/openapi.json",
)


@api.exception_handler(RequestValidationError)
async def validation_error(_request, _error):
    # Avoid echoing invalid input such as a password or a private letter.
    return JSONResponse(
        status_code=422, content={"detail": "Проверьте заполненные поля"}
    )


# Single-process demo. Tokens expire on logout, after 12 hours or on restart.
COOKIE = os.getenv("SESSION_COOKIE_NAME", "aviastar_session")
SESSION_TTL = 12 * 3600
sessions: dict[str, float] = {}


class Login(BaseModel):
    username: str
    password: SecretStr


def session_id(request):
    return hashlib.sha256(request.cookies.get(COOKIE, "").encode()).hexdigest()


def authenticated(request):
    return not PASSWORD or sessions.get(session_id(request), 0) > time.monotonic()


@api.get("/api/session")
async def session(request: Request):
    return {"enabled": bool(PASSWORD), "authenticated": authenticated(request)}


@api.post("/api/login")
async def login(data: Login, request: Request, response: Response):
    if not PASSWORD:
        raise HTTPException(404)
    correct = secrets.compare_digest(
        data.password.get_secret_value().encode(), PASSWORD.encode()
    )
    if not correct or data.username != "demo":
        raise HTTPException(401, "Неверный логин или пароль")
    now = time.monotonic()
    sessions.pop(session_id(request), None)
    for key in [key for key, expiry in sessions.items() if expiry <= now]:
        del sessions[key]
    if len(sessions) >= 500:
        del sessions[min(sessions, key=sessions.get)]
    token = secrets.token_urlsafe(32)
    sessions[hashlib.sha256(token.encode()).hexdigest()] = now + SESSION_TTL
    response.set_cookie(
        COOKIE,
        token,
        max_age=SESSION_TTL,
        httponly=True,
        secure=os.getenv("SECURE_COOKIE") == "1" or request.url.scheme == "https",
        samesite="lax",
    )
    return {"authenticated": True}


@api.post("/api/logout")
async def logout(request: Request, response: Response):
    sessions.pop(session_id(request), None)
    response.delete_cookie(COOKIE, httponly=True, samesite="lax")
    return {"authenticated": False}


@api.middleware("http")
async def access(request: Request, call_next):
    path = request.url.path
    public = path in (
        "/",
        "/index.html",
        "/api/session",
        "/api/login",
        "/api/logout",
    ) or path.startswith("/assets/")
    if not public and not authenticated(request):
        return Response(status_code=401, headers={"Cache-Control": "no-store"})
    if request.method != "GET" and request.url.path.startswith("/api/"):
        if request.headers.get("X-Cargo") != "1":
            return Response(status_code=403)
        if (
            request.headers.get("transfer-encoding")
            or int(request.headers.get("content-length", "0")) > 1_100_000
        ):
            return Response(status_code=413)
    response = await call_next(request)
    response.headers["Cache-Control"] = "no-store"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
    if path in ("/", "/index.html"):
        response.headers["Content-Security-Policy"] = (
            "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; "
            "form-action 'self'; object-src 'none'; style-src 'self' 'unsafe-inline'; "
            "img-src 'self' data:"
        )
    return response


def present(m):
    info = dict(issues=[], start=None, end=None, precision=None)
    if m.fields:
        received = inbox.Letter(**m.letter).received
        info = ai.review(
            ai.Result(**m.fields), received.date() if received else None, m.linked
        )
        info["issues"].extend(m.warnings)
    return dict(
        id=m.id,
        source=m.source,
        state=m.state,
        reason=m.reason,
        fields=m.fields,
        evidence=m.evidence or {},
        history=m.history,
        linked=m.linked,
        elapsed=m.elapsed,
        model=m.model,
        **m.letter,
        **info,
    )


@api.get("/api/mail")
def listing():
    with Session(db) as s:
        return [
            present(m)
            for m in s.scalars(
                select(Mail).order_by(
                    case((Mail.source == "Пример", Mail.id), else_=-Mail.id)
                )
            )
        ]


@api.post("/api/mail")
def create(letter: inbox.Letter):
    with lock, Session(db) as s, s.begin():
        return present(add(s, letter, "Вручную"))


@api.post("/api/examples")
def examples():
    with lock, Session(db) as s, s.begin():
        for i, body in enumerate(
            json.loads(Path(__file__).with_name("examples.json").read_text()), 1
        ):
            add(s, inbox.Letter(body=body), "Пример", key=f"demo-{i}")


@api.post("/api/import")
def upload(file: UploadFile):
    blob = file.file.read(inbox.MAX_BYTES + 1)
    if len(blob) > inbox.MAX_BYTES:
        raise HTTPException(413, "Файл больше 1 МБ")
    try:
        with lock, Session(db) as s, s.begin():
            if (file.filename or "").lower().endswith(".eml"):
                letter, mid, refs = inbox.parse(blob)
                return [add(s, letter, "EML", mid, refs).id]
            items = json.loads(blob)
            if not isinstance(items, list) or not 1 <= len(items) <= 100:
                raise ValueError()
            return [
                add(
                    s,
                    inbox.Letter(body=i)
                    if isinstance(i, str)
                    else inbox.Letter.model_validate(i),
                    "JSON",
                ).id
                for i in items
            ]
    except (ValueError, TypeError, LookupError):
        raise HTTPException(422, "Проверьте содержимое EML или JSON")


def get(s, ident):
    m = s.get(Mail, ident)
    if not m:
        raise HTTPException(404, "Письмо не найдено")
    if m.state not in ("ready", "error"):
        raise HTTPException(409, "Письмо обрабатывается или уже подтверждено")
    return m


@api.post("/api/mail/{ident}/retry")
def retry(ident: int, cloud: bool = False):
    if cloud and not ai.cloud_available():
        raise HTTPException(400, "Облачная обработка отключена")
    with lock, Session(db) as s, s.begin():
        m = get(s, ident)
        if s.scalar(select(Mail.id).where(Mail.linked == ident)):
            raise HTTPException(
                409, "Нельзя повторно анализировать заявку со связанными уточнениями"
            )
        if m.fields:
            m.history = m.history + [
                dict(at=time.time(), action="Повторный анализ", before=m.fields)
            ]
        m.state = "queued"
        m.fields = None
        m.reason = ""
        m.model = "responses" if cloud else None
        m.elapsed = None
        m.evidence = {}
        m.linked = None


class Edit(ai.Result):
    linked: int | None = None


@api.put("/api/mail/{ident}")
def edit(ident: int, body: Edit, confirm: bool = False):
    with lock, Session(db) as s, s.begin():
        m = get(s, ident)
        fields = body.model_dump(exclude={"linked"})
        m.linked = None
        if body.category != "new_request" and s.scalar(
            select(Mail.id).where(Mail.linked == ident)
        ):
            raise HTTPException(409, "У заявки есть связанные уточнения")
        if body.category == "other":
            fields = ai.Result(category="other").model_dump()
        if body.category == "request_update":
            p = s.get(Mail, body.linked) if body.linked else None
            if (confirm or body.linked) and (
                not p
                or p.id == ident
                or not p.fields
                or p.fields["category"] != "new_request"
            ):
                raise HTTPException(422, "Выберите исходную заявку")
            m.linked = body.linked
            if confirm:
                if re.search(
                    r"отмен|cancel", m.letter["subject"] + " " + m.letter["body"], re.I
                ):
                    raise HTTPException(
                        422,
                        "Отмена обрабатывается вручную, автоматическое изменение отключено",
                    )
                p.history = p.history + [
                    dict(
                        at=time.time(),
                        action=f"Изменения из письма №{ident}",
                        before=p.fields,
                    )
                ]
                p.fields = {
                    **p.fields,
                    **{k: v for k, v in fields.items() if v and k != "category"},
                }
                p.state = "ready"
        m.history = m.history + [
            dict(
                at=time.time(),
                action="Подтверждено" if confirm else "Правка",
                before=m.fields,
            )
        ]
        m.fields = fields
        m.state = "confirmed" if confirm else "ready"
        if m.model is None:
            m.reason = "Введено вручную"
        if confirm:
            m.warnings = []
        return present(m)


@api.get("/api/status")
def diagnostics():
    with Session(db) as s:
        times = list(s.scalars(select(Mail.elapsed).where(Mail.elapsed.is_not(None))))
    return dict(
        **status,
        mode=ai.MODE,
        cloud_available=ai.cloud_available(),
        model=ai.MODEL if ai.MODE != "rules" else "Локальные правила",
        address=inbox.ADDRESS if inbox.HOST else "",
        subject_tag=inbox.SUBJECT_TAG if inbox.HOST else "",
        total=len(times),
        retention=RETENTION,
        average=round(sum(times) / len(times), 2) if times else None,
    )


@api.get("/api/dashboard")
def dashboard():
    return {"rows": listing(), "info": diagnostics()}


async def updates(request):
    previous = None
    heartbeat = 0
    while authenticated(request):
        current = mail_revision
        if current != previous or time.monotonic() >= heartbeat:
            # No message content, credentials or sender details in the stream.
            yield f"data: {current}\n\n"
            previous = current
            heartbeat = time.monotonic() + 8
        await asyncio.sleep(0.35)
    yield "event: expired\ndata: logout\n\n"


@api.get("/api/events")
async def events(request: Request):
    return StreamingResponse(
        updates(request),
        media_type="text/event-stream",
        headers={"X-Accel-Buffering": "no"},
    )


@api.post("/api/check")
def check():
    if ai.MODE == "rules":
        return {"message": "Автономный режим доступен"}
    try:
        with ai.client() as c:
            models = c.get("models").raise_for_status().json()["data"]
        if ai.MODEL not in [r["id"] for r in models]:
            return {"message": "API доступен, модель не найдена в списке"}
        return {"message": "Модель есть в списке API"}
    except Exception as e:
        raise HTTPException(502, "Проверка API не прошла · " + type(e).__name__)


@api.get("/api/export")
def export():
    stream = io.StringIO()
    writer = csv.writer(stream, delimiter=";")
    writer.writerow(
        [
            "ID",
            "Откуда",
            "Куда",
            "Дата из письма",
            "Начало",
            "Конец",
            "Вес, кг",
            "Груз",
            "Проверка",
        ]
    )
    for row in listing():
        f = row["fields"]
        if f and f["category"] == "new_request":
            values = [
                row["id"],
                f["origin"],
                f["destination"],
                f["departure"],
                row["start"],
                row["end"],
                f["weight_kg"],
                f["cargo"],
                ", ".join(row["issues"]),
            ]
            writer.writerow(
                [
                    "'" + v if isinstance(v, str) and re.match(r"^\s*[+=@-]", v) else v
                    for v in values
                ]
            )
    return Response(
        "\ufeff" + stream.getvalue(),
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="cargo.csv"'},
    )


api.mount("/", StaticFiles(directory="static", html=True, check_dir=False))
