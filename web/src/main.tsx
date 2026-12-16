import "@fontsource-variable/manrope";
import { Presence } from "@radix-ui/react-presence";
import { Provider as TooltipProvider } from "@radix-ui/react-tooltip";
import { MailPreview, Menu, MetricIcon } from "./controls";
import { useEffect, useLayoutEffect, useState, useRef, Fragment } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import {
  Eye,
  EyeOff,
  LogOut,
  UserRound,
  LockKeyhole,
  Inbox,
  Package,
  Settings2,
  Plane,
  Search,
  Plus,
  Download,
  Upload,
  Mail,
  ArrowRight,
  Check,
  X,
  Copy,
  ChevronRight,
  RefreshCw,
  CircleDot,
  Database,
  Cpu,
  CheckCheck,
} from "lucide-react";
import "./style.css";

type Cat = "new_request" | "request_update" | "other";
type Fields = {
  category: Cat;
  origin: string | null;
  destination: string | null;
  cargo: string | null;
  departure: string | null;
  weight_kg: number | null;
};
type Row = {
  id: number;
  body: string;
  subject: string;
  sender: string;
  received: string | null;
  state: string;
  source: string;
  fields: Fields | null;
  linked: number | null;
  reason: string;
  issues: string[];
  history: { at: number; action: string; before: Fields }[];
  evidence: Record<string, string>;
  model: string;
  elapsed: number;
  start: string;
  end: string;
};
type Info = {
  cloud_available: boolean;
  mode: string;
  model: string;
  imap: string;
  address: string;
  subject_tag: string;
  last_sync: number;
  total: number;
  average: number;
  retention: number;
  skipped: number;
};
const labels = {
  new_request: "Новая заявка",
  request_update: "Уточнение",
  other: "Прочее",
};
const cats = Object.keys(labels) as Cat[];
const keys = {
  origin: "Откуда",
  destination: "Куда",
  cargo: "Тип груза",
  weight_kg: "Вес, кг",
  departure: "Дата вылета",
};
const modes: Record<string, string> = {
  local: "Локальная модель",
  rules: "Автономный режим",
  openai: "Облачная модель",
  responses: "Облачная модель",
};
const format = (s: string) => new Date(s).toLocaleDateString("ru");
const num = (n: number) => n.toLocaleString("ru");
const title = (r: Row) =>
  r.subject || r.body.replace(/^[^.!?]{1,14}!\s*/, "").slice(0, 100);
const pending = (r: Row) => ["queued", "processing"].includes(r.state);
function status(r: Row) {
  if (pending(r)) return "В обработке";
  if (r.state === "error") return "Ошибка";
  if (r.state === "confirmed") return "Подтверждено";
  if (r.issues.length) return "На проверку";
  return "Готово";
}
async function request(
  path: string,
  body?: unknown,
  method = body === undefined ? "GET" : "POST",
) {
  const form = body instanceof FormData;
  const response = await fetch("api/" + path, {
    method,
    headers: form
      ? { "X-Cargo": "1" }
      : { "X-Cargo": "1", "Content-Type": "application/json" },
    body: form ? body : JSON.stringify(body),
  });
  if (response.status === 401 && path !== "login") {
    window.dispatchEvent(new Event("session-ended"));
  }
  if (response.status === 429)
    throw Error("Слишком много запросов. Попробуйте через минуту.");
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw Error(
      typeof data.detail === "string"
        ? data.detail
        : "Проверьте данные и подключение",
    );
  }
  return response.json();
}
function Evidence({ text, row }: { text: string; row: Row }) {
  const parts = Object.values(row.evidence)
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);
  if (!parts.length) return <>{text}</>;
  const escaped = parts.map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return (
    <>
      {text
        .split(new RegExp("(" + escaped.join("|") + ")", "gi"))
        .map((x, i) =>
          i % 2 ? (
            <mark
              key={i}
              className={Object.keys(row.evidence).find(
                (k) => row.evidence[k].toLowerCase() === x.toLowerCase(),
              )}
            >
              {x}
            </mark>
          ) : (
            <Fragment key={i}>{x}</Fragment>
          ),
        )}
    </>
  );
}
function Brand() {
  return (
    <>
      {" "}
      <svg viewBox="0 0 84 44" aria-hidden="true">
        <path
          d="M1 38 24 6h10l-2 32H21l1-6h-6l-4 6zm20-13h3l1-7zM38 10h25l-3 8h-7l-7 20H35l7-20h-7zm20 10h9l-3 10q0 3 3 2 2 0 3-3l3-9h9l-4 11q-3 9-14 8t-9-10z"
          fill="#203d71"
          fillRule="evenodd"
        />
        <path d="m60 1 4 4 19 2-1 2-15 1-7 6h-4l5-7-4-8z" fill="#ff6827" />
      </svg>
      <span>
        Авиастар-ТУ <strong>Mail</strong>
      </span>
    </>
  );
}

function SignIn({ onLogin }: { onLogin: () => void }) {
  const [visible, reveal] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <main className="signin">
      <div className="sky" aria-hidden="true" />
      <div className="login-panel">
        <form
          className="login-form"
          onSubmit={async (e) => {
            e.preventDefault();
            if (busy) return;
            const data = Object.fromEntries(new FormData(e.currentTarget));
            setBusy(true);
            setError("");
            try {
              await request("login", data);
              onLogin();
            } catch (err) {
              setError(
                err instanceof TypeError
                  ? "Нет связи с сервером. Попробуйте ещё раз."
                  : (err as Error).message,
              );
            } finally {
              setBusy(false);
            }
          }}
        >
          <div className="logo">
            <Brand />
          </div>
          <h1>Вход в систему</h1>
          <p>Обработка заявок на грузовые авиаперевозки</p>
          <label htmlFor="username">Логин</label>
          <div className="credential">
            <UserRound />
            <input
              id="username"
              name="username"
              autoComplete="username"
              placeholder="Введите логин"
              required
              autoCapitalize="none"
              spellCheck={false}
            />
          </div>
          <label htmlFor="password">Пароль</label>
          <div className="credential">
            <LockKeyhole />
            <input
              id="password"
              name="password"
              type={visible ? "text" : "password"}
              autoComplete="current-password"
              placeholder="Введите пароль"
              required
            />
            <button
              type="button"
              onClick={() => reveal(!visible)}
              aria-label={visible ? "Скрыть пароль" : "Показать пароль"}
            >
              {visible ? <EyeOff /> : <Eye />}
            </button>
          </div>
          {error && <div role="alert">{error}</div>}
          <button type="submit" className="primary" disabled={busy}>
            {busy ? "Входим…" : "Войти"}
            <ArrowRight />
          </button>
          <p className="demo-note">Демоверсия · Только для тестовых писем</p>
        </form>
      </div>
    </main>
  );
}

function Session() {
  const [mode, setMode] = useState<
    "loading" | "error" | "anonymous" | "private" | "local"
  >("loading");
  const check = () =>
    request("session")
      .then((r) =>
        setMode(
          !r.enabled ? "local" : r.authenticated ? "private" : "anonymous",
        ),
      )
      .catch(() => setMode("error"));
  useEffect(() => {
    const end = () => setMode("anonymous");
    window.addEventListener("session-ended", end);
    check();
    return () => window.removeEventListener("session-ended", end);
  }, []);
  if (mode === "loading") return null;
  if (mode === "error")
    return (
      <div className="empty">
        <p>Не удалось подключиться к серверу</p>
        <button onClick={check}>Повторить</button>
      </div>
    );
  if (mode === "anonymous")
    return <SignIn onLogin={() => setMode("private")} />;
  return (
    <App
      canLogout={mode === "private"}
      onLogout={async () => {
        await request("logout", {});
        setMode("anonymous");
      }}
    />
  );
}

// Keep the current content on screen until Radix finishes the exit animation.
function useOverlay<T>(initial: T) {
  const [content, setContent] = useState(initial);
  const [visible, setVisible] = useState(false);
  function show(value: T) {
    if (value !== initial) setContent(value);
    setVisible(value !== initial);
  }
  return [content, show, visible] as const;
}

function useTabIndicator(page: number) {
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const nav = ref.current!;
    const tab = nav.querySelector<HTMLElement>('[aria-current="page"]')!;
    const measure = () => {
      nav.style.setProperty("--tab-left", tab.offsetLeft + "px");
      nav.style.setProperty("--tab-width", tab.offsetWidth + "px");
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(nav);
    nav.querySelectorAll("button").forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [page]);
  return ref;
}

let slideId = 0;
function slide(area: "page" | "list", direction: number, update: () => void) {
  if (!direction || matchMedia("(prefers-reduced-motion: reduce)").matches) {
    update();
    return;
  }
  const root = document.documentElement;
  root.dataset.direction = direction > 0 ? "forward" : "back";
  if (!document.startViewTransition) {
    update();
    return;
  }
  const id = ++slideId;
  root.dataset.slide = area;
  const transition = document.startViewTransition(() => flushSync(update));
  transition.finished.finally(() => {
    if (id === slideId) delete root.dataset.slide;
  });
}

function App({
  canLogout,
  onLogout,
}: {
  canLogout: boolean;
  onLogout: () => Promise<void>;
}) {
  const [rows, setRows] = useState<Row[]>([]),
    [info, setInfo] = useState<Info>(),
    [page, setPage] = useState(0),
    [filter, setFilter] = useState(""),
    [search, setSearch] = useState(""),
    [state, setState] = useState(""),
    [day, setDay] = useState("");
  const nav = useTabIndicator(page);
  const [modal, setModal, dialogOpen] = useOverlay(0),
    [edit, setEdit] = useState<Partial<Fields>>({}),
    [linked, setLinked] = useState<number | null>(null),
    [toast, setToast, toastOpen] = useOverlay(""),
    [busy, setBusy] = useState(false),
    [offline, setOffline] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const row = rows.find((r) => r.id === modal);
  useEffect(() => {
    if (row && !pending(row)) {
      setEdit(row.fields || { category: "new_request" });
      setLinked(row.linked);
    }
  }, [row?.id, row?.state]);
  const orders = rows.filter((r) => r.fields?.category === "new_request");
  const names = ["Входящие", "Заявки", "Настройки"];
  const icons = [Inbox, Package, Settings2];
  const lastIds = useRef<Set<number> | null>(null);
  const sequence = useRef(0);
  const applied = useRef(0);
  const [arrivals, setArrivals] = useState<number[]>([]);
  useEffect(() => {
    if (!arrivals.length) return;
    const timeout = setTimeout(() => setArrivals([]), 8000);
    return () => clearTimeout(timeout);
  }, [arrivals]);

  async function refresh() {
    const id = ++sequence.current;
    try {
      const data: { rows: Row[]; info: Info } = await request("dashboard");
      if (id <= applied.current) return;
      applied.current = id;
      const previous = lastIds.current;
      if (previous) {
        const incoming = data.rows.filter(
          (r) => r.source === "IMAP" && !previous.has(r.id),
        );
        if (incoming.length) setArrivals(incoming.map((r) => r.id));
      }
      lastIds.current = new Set(data.rows.map((r) => r.id));
      setRows(data.rows);
      setInfo(data.info);
      setOffline(false);
    } catch {
      if (id === sequence.current) setOffline(true);
    }
  }
  useEffect(() => {
    let lastEvent = 0;
    const stream =
      typeof EventSource !== "undefined" ? new EventSource("api/events") : null;
    const initial = setTimeout(refresh, stream ? 800 : 0);
    if (stream) {
      stream.onmessage = () => {
        clearTimeout(initial);
        lastEvent = Date.now();
        refresh();
      };
      stream.onerror = () => {
        lastEvent = 0;
      };
      stream.addEventListener("expired", () => {
        stream.close();
        window.dispatchEvent(new Event("session-ended"));
      });
    }
    const resume = () => {
      if (!document.hidden) refresh();
    };
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("online", resume);
    // Keep the inbox live even if a proxy interrupts or buffers the stream.
    const id = setInterval(() => {
      if (
        !stream ||
        stream.readyState !== EventSource.OPEN ||
        Date.now() - lastEvent > 12000
      )
        refresh();
    }, 4000);
    const close = (e: KeyboardEvent) => {
      if (
        e.key === "Escape" &&
        !e.defaultPrevented &&
        !document.querySelector(".menu-content")
      )
        setModal(0);
    };
    window.addEventListener("keydown", close);
    return () => {
      clearInterval(id);
      clearTimeout(initial);
      stream?.close();
      applied.current = ++sequence.current;
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("online", resume);
      window.removeEventListener("keydown", close);
    };
  }, []);
  useEffect(() => {
    if (!toastOpen) return;
    const t = setTimeout(() => setToast(""), 4000);
    return () => clearTimeout(t);
  }, [toast, toastOpen]);
  async function run(fn: () => Promise<unknown>) {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
      await refresh();
    } catch (e) {
      setToast((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function go(n: number) {
    setPage(n);
    setSearch("");
    setState("");
    setFilter("");
    setDay("");
    setModal(0);
  }
  function switchPage(n: number) {
    slide("page", n - page, () => go(n));
  }
  function selectCard(index: number) {
    const current = cats.findIndex((cat) => cat === filter) + 1;
    slide("list", index - current, () => setFilter(cats[index - 1] || ""));
  }
  function open(r: Row) {
    setModal(r.id);
    setEdit(r.fields || { category: "new_request" });
    setLinked(r.linked);
  }
  function examples() {
    run(async () => {
      await request("examples", {});
      go(0);
      setToast("Примеры загружены без дублей");
    });
  }
  function retry(id: number, cloud = false) {
    return run(async () => {
      await request("mail/" + id + "/retry" + (cloud ? "?cloud=true" : ""), {});
      setModal(0);
    });
  }
  function save(confirm: boolean) {
    if (!row) return;
    run(async () => {
      await request(
        "mail/" + row.id + "?confirm=" + confirm,
        { ...edit, linked },
        "PUT",
      );
      setModal(0);
      setToast(confirm ? "Подтверждено" : "Изменения сохранены");
    });
  }
  const shown = (page ? orders : rows).filter(
    (r) =>
      (!filter || r.fields?.category === filter) &&
      (!state || status(r) === state) &&
      (!day ||
        r.start === day ||
        !!(r.end && day >= r.start && day <= r.end)) &&
      [
        r.sender,
        r.body,
        r.subject,
        r.fields?.origin,
        r.fields?.destination,
        r.fields?.cargo,
        r.id,
      ]
        .join(" ")
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  );
  const counts = [
    rows.length,
    ...cats.map((c) => rows.filter((r) => r.fields?.category === c).length),
  ];
  return (
    <div className="shell">
      {busy && (
        <div
          className="request-progress"
          role="progressbar"
          aria-label="Выполняется запрос"
        />
      )}
      <header>
        <div className="utility">
          <div className="wrap">
            <span>
              <Plane /> Грузовые авиаперевозки <em>Демо</em>
            </span>
            <button onClick={() => switchPage(2)}>
              <CircleDot />{" "}
              {offline
                ? "Нет связи"
                : info
                  ? info.model === "qwen3-4b-instruct-2507"
                    ? "Qwen 4B"
                    : info.model
                  : "Подключение"}
            </button>
            <button onClick={() => switchPage(2)}>
              <Mail /> Почта · {info?.imap}
            </button>
            {canLogout && (
              <button
                aria-label="Выйти"
                className="logout"
                onClick={() => run(onLogout)}
              >
                <LogOut />
                <span>Выйти</span>
              </button>
            )}
          </div>
        </div>
        <div className="wrap navigation">
          <button
            className="logo"
            onClick={() => switchPage(0)}
            aria-label="Авиастар-ТУ Mail"
          >
            <Brand />
          </button>
          <nav ref={nav} aria-label="Разделы">
            {names.map((n, i) => {
              const Icon = icons[i];
              return (
                <button
                  key={n}
                  className={page === i ? "active" : ""}
                  aria-current={page === i ? "page" : undefined}
                  onClick={() => switchPage(i)}
                >
                  <Icon />
                  {n}
                  {i < 2 && <b>{i ? orders.length : rows.length}</b>}
                </button>
              );
            })}
          </nav>
        </div>
      </header>
      <main>
        <article key={page}>
          {(offline ||
            info?.mode === "openai" ||
            info?.mode === "responses" ||
            (canLogout && info?.mode === "local")) && (
            <div className="notice">
              {offline ? (
                "Нет связи с сервером"
              ) : info?.subject_tag ? (
                <>
                  Для проверки отправьте тестовое письмо на{" "}
                  <strong>{info.address}</strong>. Добавьте в тему{" "}
                  <strong>{info.subject_tag}</strong>. Используйте только
                  вымышленные данные.
                </>
              ) : info?.mode === "local" ? (
                "Общий демоящик. Используйте только тестовые письма. Новые письма обрабатываются на сервере локально."
              ) : (
                "Демо для тестовых писем. Тема и текст передаются в OpenAI. Все участники видят общую переписку."
              )}
            </div>
          )}
          <div className="bar">
            <div>
              <h1>{names[page]}</h1>
              <p>
                {
                  [
                    "Анализ писем и выделение заявок на авиаперевозку",
                    "Коммерческие запросы на перевозку груза",
                    "Обработка писем и состояние подключений",
                  ][page]
                }
              </p>
            </div>
            {page === 0 ? (
              <div className="actions">
                <input
                  hidden
                  type="file"
                  accept=".json,.eml"
                  ref={file}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    const data = new FormData();
                    data.append("file", f);
                    e.target.value = "";
                    run(async () => {
                      await request("import", data);
                      go(0);
                      setToast("Импорт завершён");
                    });
                  }}
                />
                {info?.address && (
                  <button
                    className="copy-address"
                    title="Скопировать адрес"
                    onClick={() =>
                      run(async () => {
                        await navigator.clipboard.writeText(info.address);
                        setToast("Адрес скопирован");
                      })
                    }
                  >
                    <Mail />
                    <span>{info.address}</span>
                    <Copy />
                  </button>
                )}
                <button onClick={() => file.current?.click()}>
                  <Upload />
                  Импорт
                </button>
                <button className="primary" onClick={() => setModal(-1)}>
                  <Plus />
                  Добавить письмо
                </button>
              </div>
            ) : page === 1 ? (
              <a href="api/export">
                <Download />
                Экспорт всех в CSV
              </a>
            ) : null}
          </div>
          {page === 0 && (
            <>
              <div className="cards">
                {["Все письма", "Новые заявки", "Уточнения", "Прочие"].map(
                  (name, i) => {
                    return (
                      <button
                        key={name}
                        className={
                          "card c" +
                          i +
                          ((filter || "") === (cats[i - 1] || "")
                            ? " selected"
                            : "")
                        }
                        aria-pressed={filter === (cats[i - 1] || "")}
                        onClick={() => selectCard(i)}
                      >
                        <i>
                          <MetricIcon index={i} />
                        </i>
                        <div>
                          {name}
                          <strong key={counts[i]}>{counts[i]}</strong>
                        </div>
                      </button>
                    );
                  },
                )}
              </div>
            </>
          )}
          {page !== 2 ? (
            <section>
              <div className="tools">
                <label className="search">
                  <Search />
                  <input
                    placeholder={
                      page ? "Маршрут, груз, отправитель" : "Поиск по письмам"
                    }
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </label>
                <Menu
                  label="Статус"
                  value={state}
                  change={setState}
                  options={[
                    { value: "", label: "Все статусы" },
                    ...[
                      "Готово",
                      "На проверку",
                      "Подтверждено",
                      "В обработке",
                      "Ошибка",
                    ].map((x, i) => ({
                      value: x,
                      label: x,
                      tone: ["green", "amber", "green", "neutral", "red"][i],
                    })),
                  ]}
                />
                {page === 1 ? (
                  <input
                    type="date"
                    aria-label="Дата вылета"
                    value={day}
                    onChange={(e) => setDay(e.target.value)}
                  />
                ) : (
                  <button className="link" disabled={busy} onClick={examples}>
                    <Database />
                    Загрузить примеры
                  </button>
                )}
              </div>
              <div className="mail-results" key={filter}>
                {!shown.length ? (
                  <div className="empty">
                    <i>
                      <Inbox size={32} />
                    </i>
                    <h2>
                      {rows.length
                        ? "Ничего не найдено"
                        : "Здесь появятся входящие письма"}
                    </h2>
                    <p>
                      {rows.length
                        ? "Проверьте фильтры или добавьте письмо"
                        : "Начните с десяти примеров или добавьте своё письмо"}
                    </p>
                    <button
                      className="primary"
                      onClick={rows.length ? () => go(0) : examples}
                    >
                      {rows.length
                        ? "Ко всем письмам"
                        : "Загрузить 10 примеров"}
                      <ArrowRight />
                    </button>
                  </div>
                ) : (
                  <div className="tablewrap">
                    <table>
                      <thead>
                        <tr>
                          {(page
                            ? [
                                "Заявка",
                                "Маршрут",
                                "Вылет",
                                "Груз",
                                "Вес, кг",
                                "Статус",
                                "",
                              ]
                            : [
                                "Письмо",
                                "Категория",
                                "Маршрут",
                                "Вес, кг",
                                "Статус",
                                "",
                              ]
                          ).map((x) => (
                            <th key={x}>{x}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody key={[filter, state, day].join("|")}>
                        {shown.map((r) => {
                          const f = r.fields;
                          return (
                            <tr
                              key={r.id}
                              className={
                                arrivals.includes(r.id)
                                  ? "just-arrived"
                                  : undefined
                              }
                              onClick={() => open(r)}
                            >
                              <td>
                                <MailPreview
                                  sender={r.sender || r.source + " · № " + r.id}
                                  subject={r.subject}
                                  body={r.body}
                                >
                                  <button className="subject">
                                    <i>{page ? <Package /> : <Mail />}</i>
                                    <div>
                                      <strong>
                                        {page ? "№ " + r.id : title(r)}
                                      </strong>
                                      <p>
                                        {r.sender || r.source} ·{" "}
                                        {r.received
                                          ? format(r.received)
                                          : "№ " + r.id}
                                      </p>
                                    </div>
                                  </button>
                                </MailPreview>
                              </td>
                              {!page && (
                                <td>
                                  {f ? (
                                    <span className={"pill " + f.category}>
                                      {labels[f.category]}
                                    </span>
                                  ) : (
                                    "—"
                                  )}
                                </td>
                              )}
                              <td>
                                {f?.origin || f?.destination ? (
                                  <div className="route">
                                    {f.origin || "?"} <ArrowRight size={14} />{" "}
                                    {f.destination || "?"}
                                  </div>
                                ) : (
                                  "—"
                                )}
                              </td>
                              {page === 1 && (
                                <>
                                  <td>
                                    {r.start
                                      ? format(r.start)
                                      : f?.departure || "—"}
                                  </td>
                                  <td>{f?.cargo || "—"}</td>
                                </>
                              )}
                              <td>
                                {f?.weight_kg ? (
                                  <>
                                    {num(f.weight_kg)}
                                    <span className="mobileunit"> кг</span>
                                  </>
                                ) : (
                                  "—"
                                )}
                              </td>
                              <td>
                                <span
                                  key={status(r)}
                                  className={
                                    pending(r) ? "stat pending" : "stat"
                                  }
                                >
                                  <span
                                    className={
                                      "dot " +
                                      (pending(r)
                                        ? ""
                                        : r.state === "error"
                                          ? "red"
                                          : status(r) === "На проверку"
                                            ? "amber"
                                            : "green")
                                    }
                                  />
                                  {status(r)}
                                </span>
                              </td>
                              <td>
                                <ChevronRight size={16} />
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
              <footer>
                Показано {shown.length} из {page ? orders.length : rows.length}
                <span>Хранение · {info?.retention} дн.</span>
              </footer>
            </section>
          ) : (
            <div className="settings">
              {[
                ["Анализ писем", modes[info?.mode || ""], info?.model],
                [
                  "Почта IMAP",
                  info?.imap,
                  info?.address || "Настройте отдельный ящик в .env",
                ],
                [
                  "Обработано",
                  info?.total + " писем",
                  "Среднее время · " + (info?.average ?? "—") + " с",
                ],
                [
                  "Последняя синхронизация",
                  info?.last_sync
                    ? new Date(info.last_sync * 1000).toLocaleString("ru")
                    : "—",
                  "Пропущено при импорте · " + (info?.skipped || 0),
                ],
              ].map(([a, b, c]) => (
                <section key={a}>
                  <p>{a}</p>
                  <h2>{b}</h2>
                  <p>{c}</p>
                </section>
              ))}
              <button
                onClick={() =>
                  run(async () =>
                    setToast((await request("check", {})).message),
                  )
                }
              >
                <Cpu />
                Проверить подключение
              </button>
            </div>
          )}
        </article>
      </main>
      <Presence present={dialogOpen}>
        <div
          className="shade"
          data-state={dialogOpen ? "open" : "closed"}
          inert={!dialogOpen}
          onMouseDown={(e) => {
            if (e.currentTarget === e.target) setModal(0);
          }}
        >
          <section
            className={"dialog " + (modal < 0 ? "narrow" : "")}
            role="dialog"
            aria-modal="true"
          >
            <div className="bar">
              <h2>{modal < 0 ? "Добавить письмо" : "Письмо № " + modal}</h2>
              <button aria-label="Закрыть" onClick={() => setModal(0)}>
                <X />
              </button>
            </div>
            {modal < 0 ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const obj = Object.fromEntries(new FormData(e.currentTarget));
                  run(async () => {
                    const r = await request("mail", {
                      ...obj,
                      received: obj.received || null,
                    });
                    go(0);
                    setToast("Письмо № " + r.id + " во входящих");
                  });
                }}
              >
                <label>
                  Отправитель
                  <input name="sender" placeholder="client@example.com" />
                </label>
                <label>
                  Тема
                  <input autoComplete="off" name="subject" />
                </label>
                <label>
                  Дата получения
                  <input name="received" type="datetime-local" />
                </label>
                <label>
                  Текст письма
                  <textarea
                    required
                    name="body"
                    maxLength={12000}
                    rows={7}
                    placeholder="Вставьте текст письма…"
                  />
                </label>
                <button disabled={busy} className="primary">
                  Обработать письмо
                  <ArrowRight />
                </button>
              </form>
            ) : (
              row && (
                <div className="split">
                  <div>
                    <h3>
                      <Mail />
                      Оригинал
                    </h3>
                    <p>
                      {row.sender || row.source} ·{" "}
                      {row.received
                        ? new Date(row.received).toLocaleString("ru")
                        : "Дата не указана"}
                    </p>
                    <div className="letter">
                      {row.subject && (
                        <>
                          <strong>
                            <Evidence text={row.subject} row={row} />
                          </strong>
                          <br />
                        </>
                      )}
                      <Evidence text={row.body} row={row} />
                    </div>
                    <p>
                      {row.model === "rules" ? "Правила" : row.model}{" "}
                      {row.elapsed != null && "· " + row.elapsed + " с"}
                    </p>
                    <details>
                      <summary>JSON результата</summary>
                      <pre>
                        {JSON.stringify(
                          {
                            fields: row.fields,
                            evidence: row.evidence,
                            start: row.start,
                            end: row.end,
                            issues: row.issues,
                          },
                          null,
                          2,
                        )}
                      </pre>
                    </details>
                    {info?.cloud_available &&
                      !pending(row) &&
                      row.state !== "confirmed" && (
                        <details key={row.id} className="cloud-option">
                          <summary>Повторить анализ в облаке</summary>
                          <p>
                            Тема и текст этого письма будут отправлены в OpenAI.
                            Предыдущий результат останется в истории.
                          </p>
                          <button
                            disabled={busy}
                            onClick={() => retry(row.id, true)}
                          >
                            Отправить в OpenAI
                          </button>
                        </details>
                      )}
                    {row.history.length > 0 && (
                      <details>
                        <summary>История изменений</summary>
                        {row.history.map((h) => (
                          <div key={h.at}>
                            {new Date(h.at * 1000).toLocaleString("ru")} ·{" "}
                            {h.action}
                            <pre>{JSON.stringify(h.before, null, 2)}</pre>
                          </div>
                        ))}
                      </details>
                    )}
                    {rows
                      .filter((x) => x.linked === row.id)
                      .map((x) => (
                        <button key={x.id} onClick={() => open(x)}>
                          Уточнение № {x.id}
                          <ChevronRight />
                        </button>
                      ))}
                  </div>
                  <div key={row.id}>
                    <h3>
                      <Cpu />
                      Результат анализа
                    </h3>
                    <p className={pending(row) ? "pending" : undefined}>
                      {pending(row) && <span className="dot" />}{" "}
                      {row.reason || status(row)}
                    </p>
                    {!!row.issues.length && (
                      <div className="notice">{row.issues.join(" · ")}</div>
                    )}
                    {!pending(row) && (
                      <>
                        <fieldset disabled={row.state === "confirmed"}>
                          <label>
                            Категория
                            <Menu
                              label="Категория"
                              disabled={row.state === "confirmed"}
                              value={edit.category || "new_request"}
                              change={(v) =>
                                setEdit({ ...edit, category: v as Cat })
                              }
                              options={cats.map((c) => ({
                                value: c,
                                label: labels[c],
                              }))}
                            />
                          </label>
                          {edit.category !== "other" && (
                            <div className="fields">
                              {(Object.keys(keys) as (keyof typeof keys)[]).map(
                                (k) => (
                                  <label key={k}>
                                    {keys[k]}
                                    <input
                                      type={
                                        k === "weight_kg" ? "number" : "text"
                                      }
                                      step="any"
                                      placeholder="Не указано"
                                      value={edit[k] ?? ""}
                                      onChange={(e) =>
                                        setEdit({
                                          ...edit,
                                          [k]: e.target.value
                                            ? k === "weight_kg"
                                              ? Number(e.target.value)
                                              : e.target.value
                                            : null,
                                        })
                                      }
                                    />
                                  </label>
                                ),
                              )}
                            </div>
                          )}
                          {row.start && (
                            <p>
                              Вылет · {format(row.start)}{" "}
                              {row.end && " — " + format(row.end)}
                            </p>
                          )}
                          {edit.category === "request_update" && (
                            <label>
                              Исходная заявка
                              <Menu
                                label="Исходная заявка"
                                disabled={row.state === "confirmed"}
                                value={linked ? String(linked) : ""}
                                change={(v) => setLinked(Number(v) || null)}
                                options={[
                                  { value: "", label: "Выберите заявку" },
                                  ...orders
                                    .filter((x) => x.id !== row.id)
                                    .map((x) => ({
                                      value: String(x.id),
                                      label:
                                        "№" +
                                        x.id +
                                        " · " +
                                        [
                                          x.fields?.origin || "?",
                                          "→",
                                          x.fields?.destination || "?",
                                          x.fields?.weight_kg
                                            ? "· " +
                                              num(x.fields.weight_kg) +
                                              " кг"
                                            : "",
                                          x.fields?.cargo
                                            ? "· " + x.fields.cargo
                                            : "",
                                        ]
                                          .filter(Boolean)
                                          .join(" "),
                                    })),
                                ]}
                              />
                            </label>
                          )}
                        </fieldset>
                        {row.state !== "confirmed" ? (
                          <div className="actions">
                            <button
                              aria-label="Повторный анализ"
                              title={
                                info?.mode === "local"
                                  ? "Повторить локально"
                                  : "Повторный анализ"
                              }
                              disabled={busy}
                              onClick={() => retry(row.id)}
                            >
                              <RefreshCw />
                            </button>
                            <button disabled={busy} onClick={() => save(false)}>
                              Сохранить
                            </button>
                            <button
                              disabled={busy}
                              className="primary"
                              onClick={() => save(true)}
                            >
                              <Check />
                              {edit.category === "request_update"
                                ? "Применить изменения"
                                : "Подтвердить"}
                            </button>
                          </div>
                        ) : (
                          <h3>
                            <CheckCheck />
                            Подтверждено
                          </h3>
                        )}
                      </>
                    )}
                  </div>
                </div>
              )
            )}
          </section>
        </div>
      </Presence>
      {!!arrivals.length && !toastOpen && (
        <div className="toast arrival" role="status">
          <Mail />{" "}
          {arrivals.length === 1
            ? "Новое письмо"
            : "Новых писем · " + arrivals.length}
          {!dialogOpen && (
            <button
              onClick={() => {
                go(0);
                window.scrollTo({ top: 0 });
              }}
            >
              Показать
            </button>
          )}
        </div>
      )}
      <Presence present={toastOpen}>
        <div
          role="status"
          className="toast"
          data-state={toastOpen ? "open" : "closed"}
        >
          {toast}
        </div>
      </Presence>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(
  <TooltipProvider delayDuration={270} skipDelayDuration={100}>
    <Session />
  </TooltipProvider>,
);
