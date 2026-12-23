/*
 * OpenCard Status — status.opencard.uk
 * Cloudflare Workers + Workers KV + Cron Trigger.
 *
 * Runs completely outside the opencard home server: even if opencard.duckdns.org
 * is down, this Worker keeps checking every OpenCard service, records 90 days of
 * uptime / response time, publishes incidents & scheduled maintenance, and emails
 * subscribers through Resend when a service changes state.
 *
 * Build step (scripts/build.py) injects the static files into `ASSETS` below.
 */

/*__ASSETS__*/

const SITE_URL = "https://status.opencard.uk";
const EMAIL_FROM = "OpenCard Status <status@opencard.uk>";
const KST_OFFSET = 9 * 3600 * 1000;
const HISTORY_DAYS = 90;
const CHECK_TIMEOUT_MS = 10000;
const SLOW_MS = 2500;
const MAX_SUBSCRIBERS = 25;
const MAX_ALERT_SENDS_PER_RUN = 22;
const STATE_KEY = "state:v1";
const HOT_STATE_KEY = "oc:status:state:v1";
const DAY_MS = 86400000;
// Checks run every 5 minutes. The fresh state (latest probe results, today's history
// counters, streaks, incidents) is written to Upstash Redis every run; Workers KV keeps
// the durable 90-day record and is written only on permanent changes (incidents, day
// rollover, admin actions, manual checks) or as a periodic backup. Free plan KV allows
// 1,000 writes/day per account; 5-min KV saves were 288/day.
const STATE_SAVE_INTERVAL_MS = 30 * 60 * 1000; // KV-only fallback cadence when Upstash is unavailable
const STATE_KV_BACKUP_MS = 6 * 60 * 60 * 1000; // durable KV backup while Upstash is serving the hot state

const CATEGORIES = [
  { id: "core", name: "핵심 서비스", nameEn: "Core" },
  { id: "cloud", name: "클라우드·계정", nameEn: "Cloud & Account" },
  { id: "ai", name: "AI", nameEn: "AI" },
  { id: "metro", name: "서울 지하철", nameEn: "Seoul Metro" },
  { id: "news", name: "뉴스·미디어", nameEn: "News & Media" },
  { id: "tool", name: "도구", nameEn: "Tools" },
];

/*
 * Monitored services (OpenNavi is intentionally excluded).
 * - `checkUrl` defaults to `url`.
 * - `expectStatus` defaults to 200 (number or array).
 * - `expectBody` must appear (case-insensitive) in the first 64 KB of the response.
 */
const SERVICES = [
  {
    id: "www", name: "OpenCard 홈페이지", nameEn: "OpenCard Homepage",
    desc: "OpenCard 전체 서비스 안내와 공지", descEn: "OpenCard service directory and announcements",
    category: "core", url: "https://www.opencard.uk",
  },
  {
    id: "api", name: "OpenCard API", nameEn: "OpenCard API",
    desc: "OpenCard API 게이트웨이", descEn: "OpenCard API gateway",
    category: "core", url: "https://cloud.opencard.uk/opencard/api",
    checkUrl: "https://koreabrawl.duckdns.org:1082/api/health", expectBody: '"ok":true',
  },
  {
    id: "cloud", name: "OpenCard Cloud", nameEn: "OpenCard Cloud",
    desc: "무료 Alpine 컨테이너 클라우드 콘솔", descEn: "Free Alpine container cloud console",
    category: "cloud", url: "https://cloud.opencard.uk",
  },
  {
    id: "account", name: "OpenCard One", nameEn: "OpenCard One",
    desc: "OpenCard 통합 계정·로그인", descEn: "OpenCard unified account and sign-in",
    category: "cloud", url: "https://account.opencard.uk",
    checkUrl: "https://account.opencard.uk/api/health", expectBody: '"ok":true',
  },
  {
    id: "chat", name: "OpenCard AI", nameEn: "OpenCard AI",
    desc: "AI와 바로 대화하는 채팅 서비스", descEn: "Chat with AI right away",
    category: "ai", url: "https://chat.opencard.uk",
  },
  {
    id: "aiapihost", name: "OpenCard AI Studio", nameEn: "OpenCard AI Studio",
    desc: "내 API로 연결해 AI와 대화", descEn: "Chat with AI through your own API",
    category: "ai", url: "https://aiapihost.opencard.uk",
  },
  {
    id: "codemaker", name: "OpenCard Code", nameEn: "OpenCard Code",
    desc: "AI 코드 생성 서비스", descEn: "AI code generation service",
    category: "ai", url: "https://codemaker.opencard.uk",
  },
  {
    id: "aitalk", name: "AI 무한 토론장", nameEn: "AI Endless Debate",
    desc: "두 AI가 주제를 두고 끝없이 토론", descEn: "Two AIs debate a topic endlessly",
    category: "ai", url: "https://aidualtalk.pages.dev",
  },
  {
    id: "seoulmetrovoice", name: "OpenCard Voice", nameEn: "OpenCard Voice",
    desc: "서울 지하철 안내 음성 생성", descEn: "Seoul Metro announcement voice synthesis",
    category: "metro", url: "https://seoulmetrovoice.opencard.uk",
  },
  {
    id: "seoulmetroscreen", name: "OpenCard Metro", nameEn: "OpenCard Metro",
    desc: "서울 지하철 안내 화면", descEn: "Seoul Metro announcement screen",
    category: "metro", url: "https://seoulmetroscreen.opencard.uk",
  },
  {
    id: "joygonews2", name: "조이고뉴스 2", nameEn: "Joygo News 2",
    desc: "뉴스·제보·날씨·게시판 뉴스 사이트", descEn: "News, reports, weather and community board",
    category: "news", url: "https://www.joygonews.uk",
  },
  {
    id: "joygonewsm", name: "조이고뉴스 2 모바일", nameEn: "Joygo News 2 Mobile",
    desc: "조이고뉴스 2 모바일 웹", descEn: "Joygo News 2 mobile web",
    category: "news", url: "https://m.joygonews.uk",
  },
  {
    id: "jegatv", name: "JEGA TV", nameEn: "JEGA TV",
    desc: "실시간 TV·뉴스 스트리밍", descEn: "Live TV and news streaming",
    category: "news", url: "https://jegatv.joygonews.uk",
  },
  {
    id: "message", name: "OpenCard Message", nameEn: "OpenCard Message",
    desc: "메시지를 주고받는 메신저", descEn: "Send and receive messages",
    category: "tool", url: "https://message.opencard.uk",
  },
  {
    id: "pdfeditor", name: "OpenCard PDF", nameEn: "OpenCard PDF",
    desc: "PDF 속 텍스트 편집 도구", descEn: "Edit text inside PDF files",
    category: "tool", url: "https://pdf.opencard.uk",
  },
  {
    id: "keepfree", name: "OPEN ANDROID 모니터", nameEn: "OPEN ANDROID Monitor",
    desc: "안드로이드 개방성 캠페인 페이지", descEn: "Android openness campaign page",
    category: "tool", url: "https://keepfree.opencard.uk",
  },
  {
    id: "developers", name: "OpenCard Developers", nameEn: "OpenCard Developers",
    desc: "OpenCard API·OAuth 문서와 공식 SDK", descEn: "OpenCard API and OAuth docs, plus official SDKs",
    category: "tool", url: "https://developers.opencard.uk",
    checkUrl: "https://developers.opencard.uk/healthz", expectBody: '"ok":true', binding: "SVC_DEVELOPERS",
  },
  {
    id: "support", name: "OpenCard Support", nameEn: "OpenCard Support",
    desc: "FAQ·도움말과 문의 접수 지원 포털", descEn: "Help center, FAQs and ticket support",
    category: "cloud", url: "https://support.opencard.uk",
    checkUrl: "https://support.opencard.uk/api/health", expectBody: '"ok":true', binding: "SVC_SUPPORT",
  },
  {
    id: "blog", name: "OpenCard Blog", nameEn: "OpenCard Blog",
    desc: "OpenCard 공식 기술 블로그", descEn: "The official OpenCard engineering blog",
    category: "news", url: "https://blog.opencard.uk",
    checkUrl: "https://blog.opencard.uk/healthz", expectBody: '"ok":true', binding: "SVC_BLOG",
  },
  {
    id: "paste", name: "OpenCard Paste", nameEn: "OpenCard Paste",
    desc: "코드·텍스트 공유 서비스", descEn: "Share code and text instantly",
    category: "tool", url: "https://paste.opencard.uk",
    checkUrl: "https://paste.opencard.uk/api/health", expectBody: '"ok":true', binding: "SVC_PASTE",
  },
  {
    id: "go", name: "OpenCard Go", nameEn: "OpenCard Go",
    desc: "짧은 주소를 만드는 단축 URL 서비스", descEn: "URL shortener for opencard.uk links",
    category: "tool", url: "https://go.opencard.uk",
    checkUrl: "https://go.opencard.uk/api/health", expectBody: '"ok":true', binding: "SVC_GO",
  },
];

const SERVICE_BY_ID = Object.fromEntries(SERVICES.map((s) => [s.id, s]));

const ASSET_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".png": "image/png",
};

/* ------------------------------------------------------------------ */
/* Small helpers                                                       */
/* ------------------------------------------------------------------ */

function json(data, status = 200, extra = {}) {
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Access-Control-Allow-Origin": "*",
    ...extra,
  };
  return new Response(JSON.stringify(data), { status, headers });
}

function html(body, status = 200) {
  return new Response(body, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-cache",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function rid(prefix) {
  const rnd = crypto.getRandomValues(new Uint8Array(6));
  const hex = Array.from(rnd, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${prefix}_${hex}`;
}

function randomToken(bytes = 16) {
  const rnd = crypto.getRandomValues(new Uint8Array(bytes));
  return Array.from(rnd, (b) => b.toString(16).padStart(2, "0")).join("");
}

function kstDate(ts = Date.now()) {
  return new Date(ts + KST_OFFSET).toISOString().slice(0, 10);
}

function lastNDays(n, now = Date.now()) {
  const out = [];
  for (let i = n - 1; i >= 0; i--) out.push(kstDate(now - i * DAY_MS));
  return out;
}

function pad2(n) {
  return String(n).padStart(2, "0");
}

function fmtKst(iso, en = false) {
  const ms = typeof iso === "number" ? iso : Date.parse(iso);
  if (!Number.isFinite(ms)) return "";
  const k = new Date(ms + KST_OFFSET);
  const y = k.getUTCFullYear();
  const mo = k.getUTCMonth() + 1;
  const d = k.getUTCDate();
  const hh = pad2(k.getUTCHours());
  const mm = pad2(k.getUTCMinutes());
  if (en) {
    const mons = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    return `${mons[mo - 1]} ${d}, ${y} ${hh}:${mm} KST`;
  }
  return `${y}. ${mo}. ${d}. ${hh}:${mm} KST`;
}

function esc(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[c]);
}

function normalizeEmail(s) {
  const e = String(s == null ? "" : s).trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) && e.length <= 254 ? e : null;
}

/* ------------------------------------------------------------------ */
/* State                                                               */
/* ------------------------------------------------------------------ */

function defaultState() {
  return {
    v: 1,
    createdAt: new Date().toISOString(),
    updatedAt: null,
    checkCount: 0,
    services: {}, // id -> { status, httpStatus, responseMs, error, checkedAt }
    history: {}, // id -> { "YYYY-MM-DD": { t, ok, deg, down, sumMs, minMs, maxMs } }
    track: {}, // id -> { bad, good } consecutive check streaks
    incidents: [],
    maintenances: [
      {
        id: "mnt_20261224_25",
        title: "DB·클라우드·OAuth 서비스 정기점검",
        titleEn: "Scheduled maintenance for DB, Cloud, and OAuth",
        description:
          "12/24(목) 밤 ~ 12/25(금) 낮까지 DB, 클라우드, OAuth 등 서비스 점검이 예정되어 있어 서비스가 일시 중단되거나 불안정할 수 있습니다.",
        descriptionEn:
          "Scheduled maintenance for DB, Cloud, and OAuth will take place from the night of Dec 24 through the afternoon of Dec 25 (KST). Services may be temporarily unavailable or unstable.",
        startAt: "2026-12-24T13:00:00.000Z", // 2026-12-24 22:00 KST
        endAt: "2026-12-25T09:00:00.000Z", // 2026-12-25 18:00 KST
        status: "scheduled",
        services: ["all"],
        createdAt: "2026-12-22T11:35:00.000Z",
        createdBy: "seed",
      },
    ],
  };
}

function normalizeState(raw) {
  if (!raw || typeof raw !== "object") return defaultState();
  const base = defaultState();
  return {
    ...base,
    ...raw,
    services: raw.services || {},
    history: raw.history || {},
    track: raw.track || {},
    incidents: Array.isArray(raw.incidents) ? raw.incidents : [],
    maintenances: Array.isArray(raw.maintenances) ? raw.maintenances : base.maintenances,
  };
}

/* ------------------------------------------------------------------ */
/* Upstash Redis (REST) — hot state cache                              */
/* ------------------------------------------------------------------ */

const REDIS_TIMEOUT_MS = 2500;

function redisConfigured(env) {
  return !!(env && env.UPSTASH_REDIS_REST_URL && env.UPSTASH_REDIS_REST_TOKEN);
}

// Single-command POST to the Upstash REST root. Returns null on any failure (network,
// timeout, quota, wrong auth, Redis error) so callers can fall back to Workers KV.
async function redisCmd(env, ...command) {
  if (!redisConfigured(env)) return null;
  const base = String(env.UPSTASH_REDIS_REST_URL).replace(/\/+$/, "");
  try {
    const res = await fetch(base, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + env.UPSTASH_REDIS_REST_TOKEN,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(command.map(String)),
      signal: AbortSignal.timeout(REDIS_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (!data || typeof data !== "object" || Object.prototype.hasOwnProperty.call(data, "error")) return null;
    return data.result === undefined ? null : data.result;
  } catch (e) {
    return null;
  }
}

async function loadHotState(env) {
  const raw = await redisCmd(env, "GET", HOT_STATE_KEY);
  if (!raw || typeof raw !== "string") return null;
  try {
    const obj = JSON.parse(raw);
    return obj && typeof obj === "object" ? obj : null;
  } catch (e) {
    return null;
  }
}

async function saveHotState(env, state) {
  try {
    return (await redisCmd(env, "SET", HOT_STATE_KEY, JSON.stringify(state))) === "OK";
  } catch (e) {
    return false;
  }
}

// Reads prefer the Upstash hot state and fall back to Workers KV.
async function getState(env) {
  const hot = await loadHotState(env);
  if (hot) return normalizeState(hot);
  const raw = await env.STATUS_KV.get(STATE_KEY, "json");
  return normalizeState(raw);
}

async function putKvState(env, state) {
  await env.STATUS_KV.put(STATE_KEY, JSON.stringify(state));
}

// Durable writes (admin incident/maintenance/subscriber actions) go to Workers KV and are
// mirrored to the Upstash hot state so the next cron run does not resurrect stale data.
async function putState(env, state) {
  const nowIso = new Date().toISOString();
  if (!state.updatedAt) state.updatedAt = nowIso;
  state.kvSavedAt = nowIso;
  await putKvState(env, state);
  await saveHotState(env, state);
}

function maintPhase(m, now = Date.now()) {
  if (m.status === "cancelled") return "cancelled";
  if (m.status === "completed") return "completed";
  const s = Date.parse(m.startAt);
  const e = Date.parse(m.endAt);
  if (!Number.isFinite(s) || !Number.isFinite(e)) return "scheduled";
  if (now < s) return "scheduled";
  if (now < e) return "in_progress";
  return "completed";
}

function maintAffects(m, svcId) {
  if (!Array.isArray(m.services) || m.services.includes("all")) return true;
  return m.services.includes(svcId);
}

function activeMaintenanceFor(state, svcId, now = Date.now()) {
  return state.maintenances.find((m) => maintPhase(m, now) === "in_progress" && maintAffects(m, svcId)) || null;
}

/* ------------------------------------------------------------------ */
/* Health checks                                                       */
/* ------------------------------------------------------------------ */

async function checkOne(svc, env) {
  const t0 = Date.now();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), CHECK_TIMEOUT_MS);
  try {
    const target = svc.checkUrl || svc.url;
    const init = {
      method: "GET",
      redirect: "follow",
      signal: ctrl.signal,
      headers: {
        "User-Agent": "OpenCardStatusBot/1.0 (+https://status.opencard.uk)",
        "Accept": "text/html,application/json;q=0.9,*/*;q=0.8",
        "Cache-Control": "no-cache",
        "Pragma": "no-cache",
      },
    };
    // Workers on the same zone cannot be reached through a public route from another Worker
    // (the subrequest goes to the dummy origin and returns 522), so sibling Workers are
    // checked through service bindings injected by deploy.py.
    const binding = svc.binding && env ? env[svc.binding] : null;
    const res = binding ? await binding.fetch(target, init) : await fetch(target, init);
    const responseMs = Math.max(0, Date.now() - t0);
    const httpStatus = res.status;
    const expect = svc.expectStatus === undefined ? 200 : svc.expectStatus;
    const okStatus = Array.isArray(expect) ? expect.includes(httpStatus) : httpStatus === expect;
    let status = "operational";
    let error = null;
    if (!okStatus) {
      status = httpStatus >= 500 ? "outage" : "degraded";
      error = `HTTP ${httpStatus}`;
    } else if (svc.expectBody) {
      const text = (await res.text()).slice(0, 65536).toLowerCase();
      if (!text.includes(String(svc.expectBody).toLowerCase())) {
        status = "degraded";
        error = "Unexpected response body";
      }
    }
    if (status === "operational" && responseMs > SLOW_MS) {
      status = "degraded";
      error = `Slow response (${responseMs}ms)`;
    }
    try { if (res.body && !res.bodyUsed) await res.body.cancel(); } catch (e) { /* ignore */ }
    return { status, httpStatus, responseMs, error, checkedAt: new Date().toISOString() };
  } catch (e) {
    return {
      status: "outage",
      httpStatus: 0,
      responseMs: Math.max(0, Date.now() - t0),
      error: (e && e.message ? String(e.message) : "network error").slice(0, 140),
      checkedAt: new Date().toISOString(),
    };
  } finally {
    clearTimeout(timer);
  }
}

function buildAutoIncident(svc, res, nowIso) {
  const outage = res.status === "outage";
  return {
    id: rid("inc"),
    auto: true,
    serviceId: svc.id,
    serviceIds: [svc.id],
    title: `${svc.name} ${outage ? "서비스 중단" : "응답 지연"} 감지`,
    titleEn: `${svc.nameEn} ${outage ? "service outage" : "degraded performance"} detected`,
    severity: outage ? "major" : "minor",
    status: "investigating",
    startedAt: nowIso,
    resolvedAt: null,
    updates: [
      {
        at: nowIso,
        message: outage
          ? `자동 상태 점검에서 서비스에 연결하지 못했거나 오류(${res.error || "HTTP " + res.httpStatus})가 감지되었습니다. 복구를 확인하고 있습니다.`
          : `자동 상태 점검에서 평소보다 느린 응답 또는 예상과 다른 응답(${res.error || res.responseMs + "ms"})이 감지되었습니다.`,
        messageEn: outage
          ? `Automated monitoring could not reach the service or received an error (${res.error || "HTTP " + res.httpStatus}). We are checking for recovery.`
          : `Automated monitoring detected a slow or unexpected response (${res.error || res.responseMs + "ms"}).`,
      },
    ],
  };
}

/**
 * Run all health checks, record history, detect state changes and (optionally) email subscribers.
 * Consecutive bad checks (2 in a row, ~10 min) are required before an automatic incident is opened
 * or resolved, so a single flaky probe does not spam subscribers.
 *
 * Storage split (Upstash Redis + Workers KV):
 *  - Every 5-minute run writes the fresh state (latest probe results, today's history counters,
 *    streaks) to the Upstash Redis hot key. Public reads (`/api/status`, the SSR page, admin
 *    state) use that hot state first and fall back to Workers KV when Upstash is unavailable.
 *  - Workers KV keeps the durable 90-day record and is written only when something permanent
 *    changed: an automatic incident is opened/escalated/resolved, the KST or UTC day changes
 *    (locking in the day's history), an admin forced a manual check, or the periodic
 *    STATE_KV_BACKUP_MS mirror is due.
 *  - If Upstash is not configured or a request fails, the worker falls back to the previous
 *    KV-only cadence: save on status change / every STATE_SAVE_INTERVAL_MS so nothing is lost.
 */
async function runChecks(env, opts = {}) {
  // Read both stores: an admin action writes KV then mirrors to Upstash, so if that mirror
  // failed, KV carries the newer updatedAt and must win over the stale hot copy.
  const [kvRaw, hotRaw] = await Promise.all([
    env.STATUS_KV.get(STATE_KEY, "json").catch(() => null),
    loadHotState(env),
  ]);
  const hotMs = hotRaw && hotRaw.updatedAt ? Date.parse(hotRaw.updatedAt) : NaN;
  const kvMs = kvRaw && kvRaw.updatedAt ? Date.parse(kvRaw.updatedAt) : NaN;
  const useKv = !!kvRaw && (!hotRaw || (Number.isFinite(kvMs) && (!Number.isFinite(hotMs) || kvMs > hotMs)));
  const state = normalizeState(useKv ? kvRaw : hotRaw);
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const dateKey = kstDate(now);
  const utcDayKey = new Date(now).toISOString().slice(0, 10);
  const cutoff = kstDate(now - (HISTORY_DAYS + 5) * DAY_MS);

  const prevSavedMs = state.updatedAt ? Date.parse(state.updatedAt) : NaN;
  const hasPrevSave = Number.isFinite(prevSavedMs);
  const prevKvMs = state.kvSavedAt ? Date.parse(state.kvSavedAt) : (hasPrevSave && !hotRaw ? prevSavedMs : NaN);
  const dayChanged = !hasPrevSave
    || kstDate(prevSavedMs) !== dateKey
    || new Date(prevSavedMs).toISOString().slice(0, 10) !== utcDayKey;
  let statusChanged = false;
  let incidentChanged = false;

  const results = await Promise.all(
    SERVICES.map(async (svc) => ({ svc, res: await checkOne(svc, env) }))
  );

  const events = [];
  let allowed = 0;
  for (const { svc, res } of results) {
    const prev = state.services[svc.id] || { status: "unknown" };

    // --- daily history bucket (KST date) ---
    const hist = state.history[svc.id] || (state.history[svc.id] = {});
    const dh = hist[dateKey] || (hist[dateKey] = { t: 0, ok: 0, deg: 0, down: 0, sumMs: 0, minMs: null, maxMs: null });
    dh.t += 1;
    if (res.status === "operational") dh.ok += 1;
    else if (res.status === "degraded") dh.deg += 1;
    else dh.down += 1;
    dh.sumMs += res.responseMs;
    dh.minMs = dh.minMs == null ? res.responseMs : Math.min(dh.minMs, res.responseMs);
    dh.maxMs = dh.maxMs == null ? res.responseMs : Math.max(dh.maxMs, res.responseMs);
    for (const k of Object.keys(hist)) if (k < cutoff) delete hist[k];

    state.services[svc.id] = res;

    // --- streak tracking ---
    const tr = state.track[svc.id] || (state.track[svc.id] = { bad: 0, good: 0 });
    const isBad = res.status === "outage" || res.status === "degraded";
    if (isBad) { tr.bad += 1; tr.good = 0; } else { tr.good += 1; tr.bad = 0; }

    const underMaint = !!activeMaintenanceFor(state, svc.id, now);
    // Effective status includes an in-progress maintenance window, so entering or leaving one
    // is also treated as a status change even though the raw probe result may be unchanged.
    const prevUnderMaint = hasPrevSave ? !!activeMaintenanceFor(state, svc.id, prevSavedMs) : false;
    const prevRawStatus = prev.status || "unknown";
    const prevEffective = prevUnderMaint ? "maintenance" : prevRawStatus;
    const curEffective = underMaint ? "maintenance" : res.status;
    if (prevRawStatus !== res.status || prevEffective !== curEffective) statusChanged = true;

    const openAuto = state.incidents.find(
      (i) => i.auto === true && i.serviceId === svc.id && i.status !== "resolved" && i.status !== "completed"
    );

    // First ever check for a service never opens an incident.
    if (isBad && prev.status !== "unknown" && !underMaint) {
      if (!openAuto && tr.bad >= 2) {
        const inc = buildAutoIncident(svc, res, nowIso);
        state.incidents.unshift(inc);
        events.push({ type: "incident_open", incident: inc, svc });
        incidentChanged = true;
      } else if (openAuto && res.status === "outage" && openAuto.severity !== "major" && prev.status === "degraded") {
        openAuto.severity = "major";
        openAuto.status = "investigating";
        openAuto.updates.push({
          at: nowIso,
          message: "장애 수준이 서비스 중단으로 확대되었습니다.",
          messageEn: "The incident has escalated to a full outage.",
        });
        incidentChanged = true;
      }
    }

    if (!isBad && openAuto && tr.good >= 2) {
      openAuto.status = "resolved";
      openAuto.resolvedAt = nowIso;
      openAuto.updates.push({
        at: nowIso,
        message: "서비스가 정상적으로 복구되어 정상 응답을 확인했습니다.",
        messageEn: "The service has recovered and is responding normally.",
      });
      events.push({ type: "incident_resolved", incident: openAuto, svc });
      incidentChanged = true;
    }
  }

  // Prune very old resolved incidents (keep ~180 days).
  const incCutoff = now - 180 * DAY_MS;
  const incidentsBefore = state.incidents.length;
  state.incidents = state.incidents.filter((i) => {
    const t = Date.parse(i.resolvedAt || i.startedAt || 0);
    return !Number.isFinite(t) || t >= incCutoff || (i.status !== "resolved" && i.status !== "completed");
  });
  if (state.incidents.length !== incidentsBefore) incidentChanged = true;

  const forceSave = opts.force === true || opts.trigger === "manual";
  const intervalElapsed = !hasPrevSave || now - prevSavedMs >= STATE_SAVE_INTERVAL_MS;
  const kvBackupElapsed = !Number.isFinite(prevKvMs) || now - prevKvMs >= STATE_KV_BACKUP_MS;

  state.updatedAt = nowIso;
  state.checkCount = (state.checkCount || 0) + 1;
  state.lastTrigger = opts.trigger || "cron";

  // 1) Hot state -> Upstash Redis (every run while Upstash is healthy).
  const cacheSaved = redisConfigured(env) ? await saveHotState(env, state) : false;

  // 2) Durable state -> Workers KV only for permanent changes / backup / forced checks.
  const saveReasons = [];
  if (forceSave) saveReasons.push("force");
  if (dayChanged) saveReasons.push("day");
  if (incidentChanged) saveReasons.push("incident");
  if (kvBackupElapsed) saveReasons.push("backup");
  if (!cacheSaved) {
    // Upstash unavailable: keep the old KV-only behavior so state and streaks still persist.
    if (statusChanged) saveReasons.push("status");
    if (intervalElapsed || !hotRaw) saveReasons.push("interval");
  }
  const shouldSave = saveReasons.length > 0;

  if (shouldSave) {
    state.kvSavedAt = nowIso;
    await putKvState(env, state);
    if (cacheSaved) await saveHotState(env, state).catch(() => false);
  }

  let notified = null;
  if (opts.notify !== false && events.length) {
    try {
      notified = await notifyEvents(env, events);
    } catch (e) {
      notified = { error: String(e && e.message ? e.message : e) };
    }
  }

  for (const { res } of results) if (res.status === "operational" || res.status === "degraded") allowed += 1;

  return {
    checked: results.length,
    healthy: allowed,
    events: events.map((e) => ({ type: e.type, id: e.incident.id, service: e.svc.id })),
    notified,
    at: nowIso,
    saved: shouldSave,
    saveReasons,
    cacheSaved,
  };
}

/* ------------------------------------------------------------------ */
/* Public status payload                                               */
/* ------------------------------------------------------------------ */

function buildPublicStatus(state, now = Date.now()) {
  const days = lastNDays(HISTORY_DAYS, now);
  const today = kstDate(now);

  const matchPhase = (m) => maintPhase(m, now);
  const maints = (state.maintenances || [])
    .filter((m) => {
      const ph = matchPhase(m);
      if (m.status === "cancelled") return false;
      if (ph === "scheduled" || ph === "in_progress") return true;
      return Date.parse(m.endAt) >= now - 30 * DAY_MS; // recent completed
    })
    .map((m) => ({ ...m, phase: matchPhase(m) }))
    .sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt));
  const activeMaints = maints.filter((m) => m.phase === "in_progress");

  let totalChecks = 0;
  let totalUp = 0;
  let totalMs = 0;
  let curMsSum = 0;
  let curMsCount = 0;

  const services = SERVICES.map((svc) => {
    const cur = state.services[svc.id] || {};
    const hist = state.history[svc.id] || {};
    let tot = 0;
    let ok = 0;
    let sumMs = 0;
    const dayList = [];
    for (const d of days) {
      const h = hist[d];
      if (h && h.t > 0) {
        const up = h.t - h.down;
        tot += h.t;
        ok += up;
        sumMs += h.sumMs;
        dayList.push({
          d,
          t: h.t,
          u: Math.round((up / h.t) * 1000) / 10,
          ok: h.ok,
          deg: h.deg,
          down: h.down,
          ms: Math.round(h.sumMs / h.t),
          minMs: h.minMs,
          maxMs: h.maxMs,
        });
      } else {
        dayList.push({ d, t: 0, u: null, ok: 0, deg: 0, down: 0, ms: null, minMs: null, maxMs: null });
      }
    }
    totalChecks += tot;
    totalUp += ok;
    totalMs += sumMs;

    let status = cur.status || "unknown";
    const inMaint = activeMaints.some((m) => maintAffects(m, svc.id));
    if (inMaint) status = "maintenance";
    if ((status === "operational" || status === "degraded") && typeof cur.responseMs === "number") {
      curMsSum += cur.responseMs;
      curMsCount += 1;
    }

    return {
      id: svc.id,
      name: svc.name,
      nameEn: svc.nameEn,
      desc: svc.desc,
      descEn: svc.descEn,
      category: svc.category,
      url: svc.url,
      status,
      rawStatus: cur.status || "unknown",
      httpStatus: cur.httpStatus == null ? null : cur.httpStatus,
      responseMs: typeof cur.responseMs === "number" ? cur.responseMs : null,
      error: cur.error || null,
      checkedAt: cur.checkedAt || null,
      uptime90: tot > 0 ? Math.round((ok / tot) * 10000) / 100 : null,
      avgMs90: tot > 0 ? Math.round(sumMs / tot) : null,
      checks90: tot,
      days: dayList,
    };
  });

  const incidents = (state.incidents || [])
    .slice()
    .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
  const activeIncidents = incidents.filter((i) => i.status !== "resolved" && i.status !== "completed");
  const pastIncidents = incidents
    .filter((i) => i.status === "resolved" || i.status === "completed")
    .slice(0, 40);

  const outageCount = services.filter((s) => s.status === "outage").length;
  const degradedCount = services.filter((s) => s.status === "degraded").length;
  const maintCount = services.filter((s) => s.status === "maintenance").length;

  let overall = "operational";
  if (outageCount > 0) overall = "outage";
  else if (degradedCount > 0) overall = "degraded";
  else if (maintCount > 0) overall = "maintenance";
  // An unresolved manual incident (not yet reflected in probe results) still colours the overall banner.
  if (activeIncidents.length > 0 && (overall === "operational" || overall === "maintenance")) {
    overall = activeIncidents.some((i) => i.severity === "major" || i.severity === "critical") ? "outage" : "degraded";
  }

  return {
    ok: true,
    site: SITE_URL,
    generatedAt: new Date(now).toISOString(),
    updatedAt: state.updatedAt || null,
    overall,
    counts: {
      total: services.length,
      operational: services.filter((s) => s.status === "operational").length,
      degraded: degradedCount,
      outage: outageCount,
      maintenance: maintCount,
    },
    stats: {
      uptime90: totalChecks > 0 ? Math.round((totalUp / totalChecks) * 10000) / 100 : null,
      avgResponseMs90: totalChecks > 0 ? Math.round(totalMs / totalChecks) : null,
      currentAvgMs: curMsCount > 0 ? Math.round(curMsSum / curMsCount) : null,
      serviceCount: services.length,
      todayChecks: services.reduce((a, s) => {
        const d = s.days[s.days.length - 1];
        return a + (d && d.d === today ? d.t : 0);
      }, 0),
    },
    categories: CATEGORIES,
    services,
    incidents: activeIncidents,
    incidentHistory: pastIncidents,
    maintenances: maints,
    activeMaintenances: activeMaints,
  };
}

/* ------------------------------------------------------------------ */
/* Email (Resend)                                                      */
/* ------------------------------------------------------------------ */

async function sendMail(env, { to, subject, html: bodyHtml, text, headers }) {
  const key = env.RESEND_API_KEY;
  if (!key) return { ok: false, error: "RESEND_API_KEY not configured" };
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: EMAIL_FROM,
        to: [to],
        subject,
        html: bodyHtml,
        text,
        ...(headers ? { headers } : {}),
      }),
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, id: data && data.id ? data.id : null, error: res.ok ? null : (data && data.message) || `HTTP ${res.status}` };
  } catch (e) {
    return { ok: false, error: String(e && e.message ? e.message : e) };
  }
}

function emailShell(lang, { title, badge, badgeColor, bodyRows, intro, buttonText, buttonUrl, footNote }) {
  const ko = lang !== "en";
  const rows = (bodyRows || [])
    .map(
      ([k, v]) =>
        `<tr><td style="padding:6px 0;color:#64748b;font-size:13px;white-space:nowrap;vertical-align:top">${esc(k)}</td>` +
        `<td style="padding:6px 0 6px 16px;color:#0f172a;font-size:13px;font-weight:600">${esc(v)}</td></tr>`
    )
    .join("");
  return `<!doctype html><html lang="${ko ? "ko" : "en"}"><body style="margin:0;background:#f1f5f9;padding:24px 12px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Apple SD Gothic Neo','Malgun Gothic',sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;margin:0 auto;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e2e8f0">
<tr><td style="background:#0b1220;padding:20px 24px">
  <div style="color:#ffffff;font-size:17px;font-weight:800;letter-spacing:-0.2px">OpenCard <span style="color:#7fa2ff">Status</span></div>
  <div style="color:#94a3b8;font-size:12px;margin-top:3px">status.opencard.uk</div>
</td></tr>
<tr><td style="padding:24px 24px 8px">
  ${badge ? `<div style="display:inline-block;background:${badgeColor || "#e2e8f0"};color:#ffffff;font-size:12px;font-weight:700;padding:4px 10px;border-radius:999px;margin-bottom:12px">${esc(badge)}</div>` : ""}
  <h1 style="margin:0 0 10px;font-size:20px;line-height:1.35;color:#0f172a">${esc(title)}</h1>
  ${intro ? `<p style="margin:0 0 14px;font-size:14px;line-height:1.65;color:#334155">${intro}</p>` : ""}
  ${rows ? `<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border-top:1px solid #e2e8f0;border-bottom:1px solid #e2e8f0;margin:6px 0 16px">${rows}</table>` : ""}
  ${buttonUrl ? `<div style="margin:18px 0 6px"><a href="${esc(buttonUrl)}" style="display:inline-block;background:#2f5bff;color:#ffffff;text-decoration:none;font-size:14px;font-weight:700;padding:11px 20px;border-radius:10px">${esc(buttonText || (ko ? "상태 페이지 보기" : "View status page"))}</a></div>` : ""}
</td></tr>
<tr><td style="padding:14px 24px 22px">
  <p style="margin:0;color:#94a3b8;font-size:12px;line-height:1.6">${footNote || ""}</p>
</td></tr>
</table>
<p style="max-width:580px;margin:14px auto 0;color:#94a3b8;font-size:11px;line-height:1.6;text-align:center">OpenCard Status · ${ko ? "이 메일은 status.opencard.uk 이메일 알림을 구독한 분께 발송됩니다." : "You are receiving this email because you subscribed to status.opencard.uk alerts."}</p>
</body></html>`;
}

function unsubNote(lang, token) {
  const ko = lang !== "en";
  const url = `${SITE_URL}/api/unsubscribe?token=${encodeURIComponent(token)}`;
  return ko
    ? `수신을 원하지 않으시면 <a href="${esc(url)}" style="color:#64748b">여기</a>를 눌러 언제든 구독을 해지할 수 있습니다.`
    : `You can <a href="${esc(url)}" style="color:#64748b">unsubscribe here</a> at any time.`;
}

function buildEventEmail(lang, ev, sub, state) {
  const ko = lang !== "en";
  const inc = ev.incident;
  const svc = ev.svc || SERVICE_BY_ID[inc.serviceId] || null;
  const svcName = svc ? (ko ? svc.name : svc.nameEn) : "";
  const unsub = `${SITE_URL}/api/unsubscribe?token=${encodeURIComponent(sub.token)}`;
  const sevLabel = (s) => (ko
    ? ({ minor: "경미", major: "주요", critical: "심각" }[s] || "장애")
    : ({ minor: "Minor", major: "Major", critical: "Critical" }[s] || "Incident"));

  if (ev.type === "incident_open") {
    const title = ko ? inc.title : inc.titleEn || inc.title;
    const latest = inc.updates && inc.updates.length ? inc.updates[inc.updates.length - 1] : null;
    const msg = latest ? (ko ? latest.message : latest.messageEn || latest.message) : "";
    return {
      subject: ko ? `[OpenCard Status] ${svcName} 서비스 장애 감지` : `[OpenCard Status] ${svc && svc.nameEn || "Service"} incident detected`,
      html: emailShell(lang, {
        badge: ko ? `${sevLabel(inc.severity)} 장애` : `${sevLabel(inc.severity)} incident`,
        badgeColor: inc.severity === "critical" ? "#b91c1c" : inc.severity === "major" ? "#dc2626" : "#d97706",
        title,
        intro: esc(msg),
        bodyRows: [
          [ko ? "서비스" : "Service", svcName],
          [ko ? "영향 서비스 수" : "Affected services", `${(inc.serviceIds || []).length}${(inc.serviceIds || []).includes("all") ? " (전체)" : ""}`],
          [ko ? "발생 시각" : "Started", fmtKst(inc.startedAt, !ko)],
          [ko ? "현재 상태" : "Status", ko ? "조사 중" : "Investigating"],
        ],
        buttonText: ko ? "상태 페이지에서 보기" : "View on status page",
        buttonUrl: SITE_URL,
        footNote: unsubNote(lang, sub.token),
      }),
      text: `${title}\n${msg}\n${ko ? "발생 시각" : "Started"}: ${fmtKst(inc.startedAt, !ko)}\n${SITE_URL}\n${ko ? "구독 해지" : "Unsubscribe"}: ${unsub}`,
    };
  }

  if (ev.type === "incident_resolved") {
    const title = ko ? `${svcName} 서비스가 복구되었습니다` : `${svc && svc.nameEn || "Service"} has recovered`;
    return {
      subject: ko ? `[OpenCard Status] ${svcName} 서비스 복구 완료` : `[OpenCard Status] ${svc && svc.nameEn || "Service"} recovered`,
      html: emailShell(lang, {
        badge: ko ? "복구 완료" : "Resolved",
        badgeColor: "#16a34a",
        title,
        intro: ko
          ? "장애가 해결되어 서비스가 정상적으로 동작하고 있습니다. 이용에 불편을 드려 죄송합니다."
          : "The incident has been resolved and the service is operating normally. We are sorry for the inconvenience.",
        bodyRows: [
          [ko ? "서비스" : "Service", svcName],
          [ko ? "발생 시각" : "Started", fmtKst(inc.startedAt, !ko)],
          [ko ? "복구 시각" : "Resolved", fmtKst(inc.resolvedAt, !ko)],
        ],
        buttonText: ko ? "상태 페이지에서 보기" : "View on status page",
        buttonUrl: SITE_URL,
        footNote: unsubNote(lang, sub.token),
      }),
      text: `${title}\n${ko ? "복구 시각" : "Resolved"}: ${fmtKst(inc.resolvedAt, !ko)}\n${SITE_URL}\n${ko ? "구독 해지" : "Unsubscribe"}: ${unsub}`,
    };
  }

  if (ev.type === "incident_update") {
    const title = ko ? inc.title : inc.titleEn || inc.title;
    const latest = ev.update || (inc.updates && inc.updates[inc.updates.length - 1]) || {};
    const msg = ko ? latest.message : latest.messageEn || latest.message;
    return {
      subject: ko ? `[OpenCard Status] 장애 업데이트: ${title}` : `[OpenCard Status] Incident update: ${title}`,
      html: emailShell(lang, {
        badge: ko ? "장애 업데이트" : "Incident update",
        badgeColor: "#2563eb",
        title,
        intro: esc(msg || ""),
        bodyRows: [
          [ko ? "서비스" : "Service", svcName || (ko ? "전체" : "All")],
          [ko ? "현재 상태" : "Status", inc.status],
          [ko ? "업데이트 시각" : "Updated", fmtKst(latest.at || new Date().toISOString(), !ko)],
        ],
        buttonText: ko ? "상태 페이지에서 보기" : "View on status page",
        buttonUrl: SITE_URL,
        footNote: unsubNote(lang, sub.token),
      }),
      text: `${title}\n${msg || ""}\n${SITE_URL}\n${ko ? "구독 해지" : "Unsubscribe"}: ${unsub}`,
    };
  }

  if (ev.type === "maintenance_new") {
    const m = ev.maintenance;
    const title = ko ? m.title : m.titleEn || m.title;
    const desc = ko ? m.description : m.descriptionEn || m.description;
    return {
      subject: ko ? `[OpenCard Status] 정기점검 예정: ${title}` : `[OpenCard Status] Scheduled maintenance: ${title}`,
      html: emailShell(lang, {
        badge: ko ? "정기점검 예정" : "Scheduled maintenance",
        badgeColor: "#7c3aed",
        title,
        intro: esc(desc || ""),
        bodyRows: [
          [ko ? "시작" : "Starts", fmtKst(m.startAt, !ko)],
          [ko ? "종료" : "Ends", fmtKst(m.endAt, !ko)],
          [ko ? "영향 범위" : "Affected", (m.services || ["all"]).includes("all") ? (ko ? "전체 서비스" : "All services") : `${(m.services || []).length}`],
        ],
        buttonText: ko ? "점검 일정 보기" : "View maintenance schedule",
        buttonUrl: SITE_URL,
        footNote: unsubNote(lang, sub.token),
      }),
      text: `${title}\n${desc || ""}\n${fmtKst(m.startAt, !ko)} ~ ${fmtKst(m.endAt, !ko)}\n${SITE_URL}\n${ko ? "구독 해지" : "Unsubscribe"}: ${unsub}`,
    };
  }

  return null;
}

async function listSubscribers(env) {
  const out = [];
  let cursor = undefined;
  for (let guard = 0; guard < 20; guard++) {
    const res = await env.STATUS_KV.list({ prefix: "sub:", cursor, limit: 1000 });
    for (const k of res.keys) {
      const rec = await env.STATUS_KV.get(k.name, "json");
      if (rec && rec.email) out.push({ token: k.name.slice(4), ...rec });
    }
    if (res.list_complete || !res.cursor) break;
    cursor = res.cursor;
  }
  return out;
}

async function notifyEvents(env, events) {
  const subs = (await listSubscribers(env)).filter((s) => s.confirmed === true);
  if (!subs.length) return { subscribers: 0, sent: 0, failed: 0, skipped: 0 };
  let sent = 0;
  let failed = 0;
  let skipped = 0;
  for (const ev of events) {
    for (const sub of subs) {
      // Workers Free allows 50 fetch() subrequests per invocation (17 go to health checks).
      if (sent + failed >= MAX_ALERT_SENDS_PER_RUN) { skipped += 1; continue; }
      const mail = buildEventEmail(sub.lang === "en" ? "en" : "ko", ev, sub);
      if (!mail) continue;
      const r = await sendMail(env, {
        to: sub.email,
        subject: mail.subject,
        html: mail.html,
        text: mail.text,
        headers: {
          "List-Unsubscribe": `<${SITE_URL}/api/unsubscribe?token=${encodeURIComponent(sub.token)}>`,
          "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        },
      });
      if (r.ok) sent += 1; else failed += 1;
    }
  }
  return { subscribers: subs.length, sent, failed, skipped };
}

async function sendConfirmEmail(env, sub) {
  const ko = sub.lang !== "en";
  const link = `${SITE_URL}/api/confirm?token=${encodeURIComponent(sub.token)}`;
  const unsub = `${SITE_URL}/api/unsubscribe?token=${encodeURIComponent(sub.token)}`;
  const subject = ko ? "[OpenCard Status] 이메일 구독을 확인해 주세요" : "[OpenCard Status] Please confirm your email subscription";
  const body = emailShell(sub.lang === "en" ? "en" : "ko", {
    badge: ko ? "구독 확인" : "Confirm subscription",
    badgeColor: "#2563eb",
    title: ko ? "OpenCard 상태 알림 구독을 확인해 주세요" : "Confirm your OpenCard Status alerts",
    intro: ko
      ? "아래 버튼을 누르면 OpenCard 서비스에 장애가 발생하거나 복구될 때 이메일로 알려 드립니다."
      : "Press the button below and we will email you when an OpenCard service has an incident or recovers.",
    bodyRows: [[ko ? "구독 이메일" : "Email", sub.email]],
    buttonText: ko ? "구독 확인하기" : "Confirm subscription",
    buttonUrl: link,
    footNote: unsubNote(sub.lang === "en" ? "en" : "ko", sub.token),
  });
  const text = ko
    ? `${subject}\n${link}\n\n구독을 원하지 않으시면 무시하시거나 여기서 해지하세요: ${unsub}`
    : `${subject}\n${link}\n\nIf you did not request this, ignore this email or unsubscribe: ${unsub}`;
  return sendMail(env, {
    to: sub.email,
    subject,
    html: body,
    text,
    headers: { "List-Unsubscribe": `<${unsub}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
  });
}

function simplePage(lang, title, message, ok = true) {
  const ko = lang !== "en";
  return `<!doctype html><html lang="${ko ? "ko" : "en"}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} · OpenCard Status</title>
<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#070b14;color:#e8eefc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Apple SD Gothic Neo','Malgun Gothic',sans-serif;padding:24px;box-sizing:border-box}
.card{max-width:440px;width:100%;background:#0e1628;border:1px solid rgba(148,163,184,.18);border-radius:18px;padding:28px 24px;text-align:center}
.icon{width:56px;height:56px;border-radius:50%;margin:0 auto 16px;display:flex;align-items:center;justify-content:center;font-size:26px;background:${ok ? "rgba(34,197,94,.14)" : "rgba(239,68,68,.14)"};color:${ok ? "#22c55e" : "#ef4444"}}
h1{font-size:20px;margin:0 0 10px}p{color:#8ea0bf;font-size:14px;line-height:1.65;margin:0 0 18px}
a.btn{display:inline-block;background:#2f5bff;color:#fff;text-decoration:none;font-weight:700;font-size:14px;padding:11px 18px;border-radius:10px}</style></head>
<body><div class="card"><div class="icon">${ok ? "✓" : "!"}</div><h1>${esc(title)}</h1><p>${esc(message)}</p><a class="btn" href="${SITE_URL}/">${ko ? "상태 페이지로 돌아가기" : "Back to status page"}</a></div></body></html>`;
}

/* ------------------------------------------------------------------ */
/* Server-side rendering for "/" (rich initial HTML for SEO/no-JS)     */
/* ------------------------------------------------------------------ */

const SSR_MONS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function ssrKstParts(iso) {
  const ms = typeof iso === "number" ? iso : Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  const k = new Date(ms + KST_OFFSET);
  return { y: k.getUTCFullYear(), m: k.getUTCMonth() + 1, d: k.getUTCDate(), hh: pad2(k.getUTCHours()), mm: pad2(k.getUTCMinutes()) };
}

function ssrFmtDateTime(iso, en = false, shortYear = false) {
  const p = ssrKstParts(iso);
  if (!p) return "—";
  if (en) return SSR_MONS[p.m - 1] + " " + p.d + (shortYear ? "" : ", " + p.y) + " " + p.hh + ":" + p.mm + " KST";
  return (shortYear ? "" : p.y + ". ") + p.m + ". " + p.d + ". " + p.hh + ":" + p.mm + " KST";
}

function ssrFmtTime(iso) {
  const p = ssrKstParts(iso);
  return p ? p.hh + ":" + p.mm : "—";
}

function ssrFmtRange(startIso, endIso, en = false) {
  const a = ssrKstParts(startIso);
  const b = ssrKstParts(endIso);
  if (!a) return "—";
  if (!b) return ssrFmtDateTime(startIso, en, true);
  if (en) {
    const left = SSR_MONS[a.m - 1] + " " + a.d + " " + a.hh + ":" + a.mm;
    const right = (a.y === b.y ? "" : b.y + " ") + SSR_MONS[b.m - 1] + " " + b.d + " " + b.hh + ":" + b.mm;
    return left + " – " + right + " KST";
  }
  return a.y + ". " + a.m + ". " + a.d + ". " + a.hh + ":" + a.mm + " ~ " + b.m + ". " + b.d + ". " + b.hh + ":" + b.mm + " KST";
}

function ssrFmtDay(dayStr, en = false) {
  const parts = String(dayStr).split("-");
  if (parts.length !== 3) return dayStr;
  if (en) return SSR_MONS[(+parts[1]) - 1] + " " + (+parts[2]);
  return (+parts[1]) + ". " + (+parts[2]) + ".";
}

function ssrFmtDuration(startIso, endIso, en = false) {
  const ms = Date.parse(endIso) - Date.parse(startIso);
  if (!Number.isFinite(ms) || ms < 0) return "—";
  const mins = Math.round(ms / 60000);
  const d = Math.floor(mins / 1440);
  const h = Math.floor((mins % 1440) / 60);
  const m = mins % 60;
  if (en) {
    if (d > 0) return d + "d " + h + "h";
    if (h > 0) return h + "h " + m + "m";
    return m + "m";
  }
  if (d > 0) return d + "일 " + (h ? h + "시간 " : "");
  if (h > 0) return h + "시간 " + (m ? m + "분" : "");
  return m + "분";
}

function ssrUptimeFmt(v) {
  if (v == null) return "—";
  const s = v.toFixed(2);
  return s.slice(-3) === ".00" ? s.slice(0, -3) + "%" : s + "%";
}

function ssrStatusClass(st) {
  return ({ operational: "ok", degraded: "warn", outage: "bad", maintenance: "maint" })[st] || "unknown";
}

function ssrStatusLabel(st, en = false) {
  const labels = en
    ? { operational: "Operational", degraded: "Degraded", outage: "Outage", maintenance: "Maintenance" }
    : { operational: "정상", degraded: "응답 지연", outage: "서비스 중단", maintenance: "점검 중" };
  return labels[st] || (en ? "Checking" : "확인 중");
}

function ssrSevLabel(s, en = false) {
  if (en) return ({ critical: "Critical", major: "Major incident", minor: "Minor incident" })[s] || "Minor incident";
  return ({ critical: "심각", major: "주요 장애", minor: "경미한 장애" })[s] || "경미한 장애";
}

function ssrIncStatusLabel(s, en = false) {
  if (en) return ({ investigating: "Investigating", identified: "Identified", monitoring: "Monitoring", resolved: "Resolved" })[s] || s;
  return ({ investigating: "조사 중", identified: "원인 확인", monitoring: "모니터링 중", resolved: "복구 완료" })[s] || s;
}

function ssrMntPhaseLabel(p, en = false) {
  if (en) return ({ scheduled: "Scheduled", in_progress: "In progress", completed: "Completed", cancelled: "Cancelled" })[p] || p;
  return ({ scheduled: "예정된 점검", in_progress: "점검 진행 중", completed: "점검 완료", cancelled: "점검 취소" })[p] || p;
}

function ssrBarClass(day) {
  if (!day || !day.t) return "empty";
  if (!day.down && !day.deg) return "ok";
  if (!day.down && day.deg > 0) return "warn";
  if ((day.u != null ? day.u : 0) >= 99) return "warn";
  return "bad";
}

function ssrBarsHtml(days, en = false) {
  return (days || []).map((day) => {
    const c = ssrBarClass(day);
    const tip = c === "empty"
      ? ssrFmtDay(day.d, en) + " · " + (en ? "No data" : "데이터 없음")
      : ssrFmtDay(day.d, en) + " · " + (en ? "Uptime " : "가동률 ") + day.u + "% · " + (en ? "Avg " : "평균 ") + day.ms + "ms (" + day.t + (en ? " checks" : "회 검사") + ")";
    return '<i class="bar ' + c + '" title="' + esc(tip) + '"></i>';
  }).join("");
}

function ssrUpdateLines(updates, en = false) {
  return (updates || []).map((u) => {
    const msg = en ? (u.messageEn || u.message) : (u.message || u.messageEn);
    return '<div class="update-line"><span class="upd-time">' + esc(ssrFmtTime(u.at)) + '</span><span>' + esc(msg) + '</span></div>';
  }).join("");
}

function ssrServicesHtml(data, en = false) {
  const cats = data.categories || [];
  const services = data.services || [];
  let html = "";
  cats.forEach((cat) => {
    const group = services.filter((s) => s.category === cat.id);
    if (!group.length) return;
    html += '<div class="cat-block">' +
      '<div class="cat-title"><span>' + esc(en ? (cat.nameEn || cat.name) : cat.name) + '</span><span class="cat-line"></span></div>' +
      '<div class="card svc-card">';
    group.forEach((s) => {
      const name = en ? (s.nameEn || s.name) : (s.name || s.nameEn);
      const desc = en ? (s.descEn || s.desc) : (s.desc || s.descEn);
      const domain = String(s.url || "").replace(/^https?:\/\//, "").replace(/\/+$/, "");
      const cls = ssrStatusClass(s.status);
      const ms = s.responseMs != null ? s.responseMs + "ms" : "—";
      const up = ssrUptimeFmt(s.uptime90);
      html += '<div class="svc-row" data-id="' + esc(s.id) + '" role="button" tabindex="0" aria-expanded="false">' +
        '<div class="svc-main">' +
          '<span class="dot ' + cls + '"></span>' +
          '<div class="svc-text">' +
            '<a class="svc-name" href="' + esc(s.url) + '" target="_blank" rel="noopener" data-stop="1">' + esc(name) + ' <span class="ext">↗</span></a>' +
            '<span class="svc-desc"><span class="svc-domain">' + esc(domain) + '</span> · ' + esc(desc) + '</span>' +
          '</div>' +
        '</div>' +
        '<div class="svc-metrics">' +
          '<div class="bars" aria-hidden="true">' + ssrBarsHtml(s.days, en) + '</div>' +
          '<div class="svc-nums"><span>' + esc(en ? "Uptime" : "가동률") + ' ' + esc(up) + '</span><span class="ms">' + esc(ms) + '</span></div>' +
        '</div>' +
        '<div class="svc-right"><span class="pill ' + cls + '">' + esc(ssrStatusLabel(s.status, en)) + '</span></div>' +
      '</div>' +
      '<div class="svc-detail hidden" data-detail="' + esc(s.id) + '"></div>';
    });
    html += '</div></div>';
  });
  return html || '<div class="card svc-card"><div class="empty-line">' + esc(en ? "No data" : "데이터 없음") + '</div></div>';
}

function ssrActiveIncidentsHtml(data, en = false) {
  const incs = data.incidents || [];
  if (!incs.length) return "";
  return incs.map((inc) => {
    const title = en ? (inc.titleEn || inc.title) : (inc.title || inc.titleEn);
    const sevCls = inc.severity === "critical" || inc.severity === "major" ? "bad" : "warn";
    return '<div class="notice-card active-inc">' +
      '<div class="notice-top">' +
      '<span class="badge ' + sevCls + '">' + esc(ssrSevLabel(inc.severity, en)) + '</span>' +
      '<span class="badge neutral">' + esc(ssrIncStatusLabel(inc.status, en)) + '</span>' +
      '<h3>' + esc(title) + '</h3>' +
      '<span class="notice-when">' + esc(en ? "Started" : "시작") + ' ' + esc(ssrFmtDateTime(inc.startedAt, en, true)) + '</span>' +
      '</div>' +
      ssrUpdateLines(inc.updates, en) +
      '</div>';
  }).join("");
}

function ssrMaintenancesHtml(data, en = false) {
  const ms = (data.maintenances || []).filter((m) => m.phase === "scheduled" || m.phase === "in_progress");
  if (!ms.length) return "";
  return ms.map((m) => {
    const title = en ? (m.titleEn || m.title) : (m.title || m.titleEn);
    const desc = en ? (m.descriptionEn || m.description) : (m.description || m.descriptionEn);
    return '<div class="notice-card maint">' +
      '<div class="notice-top">' +
      '<span class="badge maint">' + esc(ssrMntPhaseLabel(m.phase, en)) + '</span>' +
      '<h3>' + esc(title) + '</h3>' +
      '<span class="notice-when">' + esc(ssrFmtRange(m.startAt, m.endAt, en)) + '</span>' +
      '</div>' +
      (desc ? '<p class="notice-desc">' + esc(desc) + '</p>' : '') +
      '</div>';
  }).join("");
}

function ssrHistoryHtml(data, en = false) {
  const items = [];
  (data.incidentHistory || []).forEach((inc) => {
    items.push({ kind: "incident", at: Date.parse(inc.resolvedAt || inc.startedAt) || 0, inc });
  });
  (data.maintenances || []).forEach((m) => {
    if (m.phase === "completed") items.push({ kind: "maint", at: Date.parse(m.endAt) || 0, mnt: m });
  });
  items.sort((a, b) => b.at - a.at);
  if (!items.length) {
    return '<div class="empty-line">' + esc(en ? "No incidents or maintenance recorded yet." : "아직 기록된 장애나 점검 이력이 없습니다.") + '</div>';
  }
  return items.map((it) => {
    if (it.kind === "incident") {
      const inc = it.inc;
      const title = en ? (inc.titleEn || inc.title) : (inc.title || inc.titleEn);
      const sevCls = inc.severity === "critical" || inc.severity === "major" ? "bad" : "warn";
      return '<details class="history-item">' +
        '<summary>' +
          '<span class="badge ok">' + esc(ssrIncStatusLabel("resolved", en)) + '</span>' +
          '<span class="badge ' + sevCls + '">' + esc(ssrSevLabel(inc.severity, en)) + '</span>' +
          '<span class="history-title">' + esc(title) + '</span>' +
          '<span class="history-date">' + esc(ssrFmtRange(inc.startedAt, inc.resolvedAt || inc.startedAt, en)) + ' · ' + esc(ssrFmtDuration(inc.startedAt, inc.resolvedAt || inc.startedAt, en)) + '</span>' +
        '</summary>' +
        '<div class="history-body">' + ssrUpdateLines(inc.updates, en) + '</div>' +
      '</details>';
    }
    const m = it.mnt;
    const mtitle = en ? (m.titleEn || m.title) : (m.title || m.titleEn);
    const mdesc = en ? (m.descriptionEn || m.description) : (m.description || m.descriptionEn);
    return '<details class="history-item">' +
      '<summary>' +
        '<span class="badge maint">' + esc(ssrMntPhaseLabel("completed", en)) + '</span>' +
        '<span class="history-title">' + esc(mtitle) + '</span>' +
        '<span class="history-date">' + esc(ssrFmtRange(m.startAt, m.endAt, en)) + '</span>' +
      '</summary>' +
      '<div class="history-body">' + (mdesc ? '<div class="update-line"><span>' + esc(mdesc) + '</span></div>' : '') + '</div>' +
    '</details>';
  }).join("");
}

function ssrReplace(html, key, value) {
  const start = "<!--SSR:" + key + "-->";
  const end = "<!--/SSR:" + key + "-->";
  const i = html.indexOf(start);
  if (i < 0) return html;
  const j = html.indexOf(end, i + start.length);
  if (j < 0) return html;
  return html.slice(0, i) + value + html.slice(j + end.length);
}

function renderIndexSsr(state, lang = "ko") {
  const template = ASSETS["/index.html"] || "";
  if (!template) return "";
  const en = lang === "en";
  const data = buildPublicStatus(state);
  const overall = data.overall || "operational";
  const heroKeys = en
    ? { operational: "All systems operational", degraded: "Some services are experiencing degraded performance", outage: "Some services are experiencing an outage", maintenance: "Scheduled maintenance is in progress" }
    : { operational: "모든 서비스가 정상 작동 중입니다", degraded: "일부 서비스의 응답이 지연되고 있습니다", outage: "일부 서비스에 장애가 발생했습니다", maintenance: "서비스 정기점검이 진행 중입니다" };
  const orb = ({ operational: "ok", degraded: "warn", outage: "bad", maintenance: "maint" })[overall] || "unknown";
  const heroTitle = heroKeys[overall] || heroKeys.operational;
  const updatedStr = data.updatedAt ? ssrFmtDateTime(data.updatedAt, en, true) : "—";
  const heroSub = en
    ? "Last checked <b>" + esc(updatedStr) + "</b> · Auto-check every 5 min · live status cached in Upstash Redis, incidents and history saved to KV"
    : "마지막 확인 <b>" + esc(updatedStr) + "</b> · 5분마다 자동 점검 · 최신 상태는 Upstash Redis 캐시, 장애·이력은 KV에 영구 저장";
  const st = data.stats || {};
  const uptimeVal = st.uptime90 == null ? "—" : ssrUptimeFmt(st.uptime90);
  const avg = st.currentAvgMs != null ? st.currentAvgMs : st.avgResponseMs90;
  const responseVal = avg == null ? "—" : avg + "ms";
  const serviceVal = st.serviceCount != null ? String(st.serviceCount) : "—";
  const incVal = data.incidents ? String(data.incidents.length) : "0";
  const activeHtml = ssrActiveIncidentsHtml(data, en);
  const maintHtml = ssrMaintenancesHtml(data, en);

  let out = template;
  out = ssrReplace(out, "overall", esc(overall));
  out = ssrReplace(out, "orbClass", orb);
  out = ssrReplace(out, "heroTitle", esc(heroTitle));
  out = ssrReplace(out, "heroSub", heroSub);
  out = ssrReplace(out, "statUptime", esc(uptimeVal));
  out = ssrReplace(out, "statResponse", esc(responseVal));
  out = ssrReplace(out, "statServices", esc(serviceVal));
  out = ssrReplace(out, "statIncidents", esc(incVal));
  out = ssrReplace(out, "servicesUpdated", esc(data.updatedAt ? (en ? "Updated " : "업데이트 ") + ssrFmtDateTime(data.updatedAt, en, true) : ""));
  out = ssrReplace(out, "activeIncidentClass", activeHtml ? "" : " hidden");
  out = ssrReplace(out, "activeIncidents", activeHtml);
  out = ssrReplace(out, "maintClass", maintHtml ? "" : " hidden");
  out = ssrReplace(out, "maintenances", maintHtml);
  out = ssrReplace(out, "services", ssrServicesHtml(data, en));
  out = ssrReplace(out, "history", ssrHistoryHtml(data, en));
  return out;
}

/* ------------------------------------------------------------------ */
/* Request handlers                                                    */
/* ------------------------------------------------------------------ */

async function handleSubscribe(request, env) {
  let body;
  try { body = await request.json(); } catch (e) { return json({ ok: false, code: "invalid_body" }, 400); }
  const email = normalizeEmail(body && body.email);
  const lang = body && body.lang === "en" ? "en" : "ko";
  if (!email) return json({ ok: false, code: "invalid_email" }, 400);

  // Email -> token index gives strongly-consistent duplicate detection without listing KV.
  const existingToken = await env.STATUS_KV.get("subemail:" + email, "text");
  if (existingToken) {
    const rec = await env.STATUS_KV.get("sub:" + existingToken, "json");
    if (rec && rec.email) {
      if (rec.confirmed) return json({ ok: true, code: "already_subscribed" });
      const r = await sendConfirmEmail(env, { token: existingToken, ...rec });
      return json({ ok: true, code: r.ok ? "confirmation_sent" : "mail_failed" });
    }
    await env.STATUS_KV.delete("subemail:" + email);
  }
  const subs = await listSubscribers(env);
  if (subs.length >= MAX_SUBSCRIBERS) return json({ ok: false, code: "too_many" }, 429);

  const token = randomToken(16);
  const rec = { email, lang, createdAt: new Date().toISOString(), confirmed: false };
  await env.STATUS_KV.put("sub:" + token, JSON.stringify(rec));
  await env.STATUS_KV.put("subemail:" + email, token);
  const r = await sendConfirmEmail(env, { token, ...rec });
  if (!r.ok) {
    await env.STATUS_KV.delete("sub:" + token);
    await env.STATUS_KV.delete("subemail:" + email);
    return json({ ok: false, code: "mail_failed", detail: r.error || null }, 502);
  }
  return json({ ok: true, code: "confirmation_sent" });
}

async function handleConfirm(url, env) {
  const token = url.searchParams.get("token") || "";
  if (!token || !/^[a-f0-9]{16,64}$/i.test(token)) {
    return html(simplePage("ko", "유효하지 않은 링크", "구독 확인 링크가 올바르지 않습니다.", false), 400);
  }
  const rec = await env.STATUS_KV.get("sub:" + token, "json");
  if (!rec || !rec.email) {
    return html(simplePage("ko", "이미 처리되었거나 만료된 링크", "이미 구독이 취소되었거나 존재하지 않는 구독입니다.", false), 404);
  }
  const lang = rec.lang === "en" ? "en" : "ko";
  if (!rec.confirmed) {
    rec.confirmed = true;
    rec.confirmedAt = new Date().toISOString();
    await env.STATUS_KV.put("sub:" + token, JSON.stringify(rec));
  }
  const ko = lang !== "en";
  return html(simplePage(
    lang,
    ko ? "구독이 확인되었습니다" : "Subscription confirmed",
    ko
      ? "이제 OpenCard 서비스에 장애가 발생하거나 복구될 때 이 이메일로 알려 드립니다. 언제든 메일 링크로 구독을 해지할 수 있습니다."
      : "You will now receive an email when an OpenCard service has an incident or recovers. You can unsubscribe at any time from the link in the email."
  ));
}

async function handleUnsubscribe(url, env) {
  const token = url.searchParams.get("token") || "";
  if (!token || !/^[a-f0-9]{16,64}$/i.test(token)) {
    return html(simplePage("ko", "유효하지 않은 링크", "구독 해지 링크가 올바르지 않습니다.", false), 400);
  }
  const rec = await env.STATUS_KV.get("sub:" + token, "json");
  const lang = rec && rec.lang === "en" ? "en" : "ko";
  const ko = lang !== "en";
  if (rec) {
    await env.STATUS_KV.delete("sub:" + token);
    if (rec.email) await env.STATUS_KV.delete("subemail:" + rec.email);
  }
  return html(simplePage(
    lang,
    rec ? (ko ? "구독이 해지되었습니다" : "Unsubscribed") : (ko ? "이미 해지되었습니다" : "Already unsubscribed"),
    rec
      ? (ko ? "OpenCard 상태 알림 구독이 해지되었습니다. 더 이상 장애 알림 메일을 보내지 않습니다." : "You have been unsubscribed from OpenCard Status alerts and will no longer receive incident emails.")
      : (ko ? "이 구독은 이미 해지되었거나 존재하지 않습니다." : "This subscription was already removed or does not exist.")
  ));
}

function isAdmin(request, env) {
  const tok = env.STATUS_ADMIN_TOKEN || "";
  if (!tok) return false;
  const auth = request.headers.get("Authorization") || "";
  const alt = request.headers.get("X-Admin-Token") || "";
  const given = auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : alt.trim();
  if (given.length !== tok.length) return false;
  let diff = 0;
  for (let i = 0; i < tok.length; i++) diff |= tok.charCodeAt(i) ^ given.charCodeAt(i);
  return diff === 0;
}

async function handleAdmin(request, env, url) {
  if (!isAdmin(request, env)) return json({ ok: false, error: "unauthorized" }, 401);
  const path = url.pathname.replace(/^\/api\/admin\/?/, "");
  const method = request.method.toUpperCase();

  if (path === "state" && method === "GET") {
    const state = await getState(env);
    const subs = await listSubscribers(env);
    const svcSummary = SERVICES.map((s) => {
      const cur = state.services[s.id] || {};
      return { id: s.id, name: s.name, nameEn: s.nameEn, category: s.category, status: cur.status || "unknown", httpStatus: cur.httpStatus == null ? null : cur.httpStatus, responseMs: cur.responseMs == null ? null : cur.responseMs, error: cur.error || null, checkedAt: cur.checkedAt || null };
    });
    return json({
      ok: true,
      updatedAt: state.updatedAt || null,
      checkCount: state.checkCount || 0,
      services: svcSummary,
      incidents: state.incidents,
      maintenances: state.maintenances.map((m) => ({ ...m, phase: maintPhase(m) })),
      subscribers: { total: subs.length, confirmed: subs.filter((s) => s.confirmed).length },
      resendConfigured: !!env.RESEND_API_KEY,
    });
  }

  if (path === "check" && method === "POST") {
    // Manual checks always persist the fresh results to KV (force: true).
    const r = await runChecks(env, { notify: false, trigger: "manual", force: true });
    return json({ ok: true, result: r });
  }

  if (path === "subscribers" && method === "GET") {
    const subs = await listSubscribers(env);
    return json({ ok: true, subscribers: subs.map((s) => ({ email: s.email, lang: s.lang, confirmed: !!s.confirmed, createdAt: s.createdAt, confirmedAt: s.confirmedAt || null })) });
  }

  if (path === "incidents" && method === "POST") {
    let b; try { b = await request.json(); } catch (e) { return json({ ok: false, error: "invalid_body" }, 400); }
    const title = String(b.title || "").trim();
    const titleEn = String(b.titleEn || "").trim();
    if (!title && !titleEn) return json({ ok: false, error: "title_required" }, 400);
    const nowIso = new Date().toISOString();
    const status = ["investigating", "identified", "monitoring", "resolved"].includes(b.status) ? b.status : "investigating";
    const sev = ["minor", "major", "critical"].includes(b.severity) ? b.severity : "minor";
    const serviceIds = Array.isArray(b.serviceIds) && b.serviceIds.length ? b.serviceIds.filter((id) => id === "all" || SERVICE_BY_ID[id]) : [];
    const state = await getState(env);
    const inc = {
      id: rid("inc"),
      auto: false,
      title: title || titleEn,
      titleEn: titleEn || title,
      severity: sev,
      status,
      serviceIds: serviceIds.length ? serviceIds : ["all"],
      startedAt: b.startedAt && Number.isFinite(Date.parse(b.startedAt)) ? new Date(b.startedAt).toISOString() : nowIso,
      resolvedAt: status === "resolved" ? nowIso : null,
      createdAt: nowIso,
      updates: [],
    };
    if (b.message || b.messageEn) {
      inc.updates.push({ at: nowIso, message: String(b.message || b.messageEn || ""), messageEn: String(b.messageEn || b.message || "") });
    }
    state.incidents.unshift(inc);
    state.updatedAt = nowIso;
    await putState(env, state);
    let notified = null;
    if (b.notify) {
      const svc = SERVICE_BY_ID[serviceIds[0]];
      notified = await notifyEvents(env, [{ type: "incident_open", incident: inc, svc }]);
    }
    return json({ ok: true, incident: inc, notified });
  }

  const incMatch = path.match(/^incidents\/([A-Za-z0-9_]+)(?:\/(update))?$/);
  if (incMatch) {
    const id = incMatch[1];
    const isUpdate = !!incMatch[2];
    const state = await getState(env);
    const inc = state.incidents.find((i) => i.id === id);
    if (!inc) return json({ ok: false, error: "not_found" }, 404);
    const nowIso = new Date().toISOString();

    if (method === "DELETE") {
      state.incidents = state.incidents.filter((i) => i.id !== id);
      state.updatedAt = nowIso;
      await putState(env, state);
      return json({ ok: true });
    }

    let b; try { b = await request.json(); } catch (e) { b = {}; }

    if (method === "PATCH" && !isUpdate) {
      if (typeof b.title === "string" && b.title.trim()) inc.title = b.title.trim();
      if (typeof b.titleEn === "string" && b.titleEn.trim()) inc.titleEn = b.titleEn.trim();
      if (["minor", "major", "critical"].includes(b.severity)) inc.severity = b.severity;
      if (["investigating", "identified", "monitoring", "resolved"].includes(b.status)) {
        inc.status = b.status;
        if (b.status === "resolved" && !inc.resolvedAt) inc.resolvedAt = nowIso;
      }
      if (Array.isArray(b.serviceIds)) inc.serviceIds = b.serviceIds.filter((sid) => sid === "all" || SERVICE_BY_ID[sid]);
      state.updatedAt = nowIso;
      await putState(env, state);
      return json({ ok: true, incident: inc });
    }

    if (method === "POST" && isUpdate) {
      const message = String(b.message || "").trim();
      const messageEn = String(b.messageEn || "").trim();
      if (!message && !messageEn) return json({ ok: false, error: "message_required" }, 400);
      const upd = { at: nowIso, message: message || messageEn, messageEn: messageEn || message };
      inc.updates.push(upd);
      if (["investigating", "identified", "monitoring", "resolved"].includes(b.status)) {
        inc.status = b.status;
        if (b.status === "resolved") inc.resolvedAt = nowIso;
      }
      state.updatedAt = nowIso;
      await putState(env, state);
      let notified = null;
      if (b.notify) {
        const svc = SERVICE_BY_ID[inc.serviceId] || SERVICE_BY_ID[(inc.serviceIds || [])[0]];
        const type = inc.status === "resolved" ? "incident_resolved" : "incident_update";
        notified = await notifyEvents(env, [{ type, incident: inc, svc, update: upd }]);
      }
      return json({ ok: true, incident: inc, notified });
    }
    return json({ ok: false, error: "method_not_allowed" }, 405);
  }

  if (path === "maintenances" && method === "POST") {
    let b; try { b = await request.json(); } catch (e) { return json({ ok: false, error: "invalid_body" }, 400); }
    const title = String(b.title || "").trim();
    const titleEn = String(b.titleEn || "").trim();
    if (!title && !titleEn) return json({ ok: false, error: "title_required" }, 400);
    const start = Date.parse(b.startAt);
    const end = Date.parse(b.endAt);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return json({ ok: false, error: "invalid_dates" }, 400);
    const serviceIds = Array.isArray(b.services) && b.services.length ? b.services.filter((id) => id === "all" || SERVICE_BY_ID[id]) : ["all"];
    const nowIso = new Date().toISOString();
    const m = {
      id: rid("mnt"),
      title: title || titleEn,
      titleEn: titleEn || title,
      description: String(b.description || b.descriptionEn || ""),
      descriptionEn: String(b.descriptionEn || b.description || ""),
      startAt: new Date(start).toISOString(),
      endAt: new Date(end).toISOString(),
      status: "scheduled",
      services: serviceIds.length ? serviceIds : ["all"],
      createdAt: nowIso,
      createdBy: "admin",
    };
    const state = await getState(env);
    state.maintenances.push(m);
    state.updatedAt = nowIso;
    await putState(env, state);
    let notified = null;
    if (b.notify) notified = await notifyEvents(env, [{ type: "maintenance_new", maintenance: m }]);
    return json({ ok: true, maintenance: m, notified });
  }

  const mntMatch = path.match(/^maintenances\/([A-Za-z0-9_-]+)$/);
  if (mntMatch) {
    const id = mntMatch[1];
    const state = await getState(env);
    const idx = state.maintenances.findIndex((m) => m.id === id);
    if (idx < 0) return json({ ok: false, error: "not_found" }, 404);
    const m = state.maintenances[idx];
    const nowIso = new Date().toISOString();
    if (method === "DELETE") {
      state.maintenances.splice(idx, 1);
      state.updatedAt = nowIso;
      await putState(env, state);
      return json({ ok: true });
    }
    if (method === "PATCH") {
      let b; try { b = await request.json(); } catch (e) { b = {}; }
      if (typeof b.title === "string" && b.title.trim()) m.title = b.title.trim();
      if (typeof b.titleEn === "string" && b.titleEn.trim()) m.titleEn = b.titleEn.trim();
      if (typeof b.description === "string") m.description = b.description;
      if (typeof b.descriptionEn === "string") m.descriptionEn = b.descriptionEn;
      if (Number.isFinite(Date.parse(b.startAt))) m.startAt = new Date(Date.parse(b.startAt)).toISOString();
      if (Number.isFinite(Date.parse(b.endAt))) m.endAt = new Date(Date.parse(b.endAt)).toISOString();
      if (["scheduled", "completed", "cancelled"].includes(b.status)) m.status = b.status;
      if (Array.isArray(b.services)) m.services = b.services.filter((sid) => sid === "all" || SERVICE_BY_ID[sid]);
      state.updatedAt = nowIso;
      await putState(env, state);
      return json({ ok: true, maintenance: m });
    }
    return json({ ok: false, error: "method_not_allowed" }, 405);
  }

  return json({ ok: false, error: "not_found" }, 404);
}

function serveAsset(pathname, bodyOverride) {
  let key = pathname === "/" ? "/index.html" : pathname;
  if (key === "/terms") key = "/terms.html";
  else if (key === "/privacy") key = "/privacy.html";
  else if (key === "/admin") key = "/admin.html";
  if (!ASSETS[key]) return null;
  const ext = (key.match(/\.[a-z0-9]+$/i) || [""])[0].toLowerCase();
  const type = ASSET_TYPES[ext] || "application/octet-stream";
  const cache = ext === ".html" || ext === ".txt" || ext === ".xml" ? "no-cache" : "public, max-age=300";
  return new Response(typeof bodyOverride === "string" ? bodyOverride : ASSETS[key], {
    status: 200,
    headers: {
      "Content-Type": type,
      "Cache-Control": cache,
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "strict-origin-when-cross-origin",
      "X-Frame-Options": "DENY",
      "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
      "Content-Security-Policy":
        "default-src 'self'; script-src 'self' 'unsafe-inline' https://static.cloudflareinsights.com; style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; font-src 'self' data: https://cdn.jsdelivr.net; img-src 'self' data:; connect-src 'self' https://cloudflareinsights.com; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
    },
  });
}

async function handleFetch(request, env) {
  const url = new URL(request.url);
  const method = request.method.toUpperCase();
  const path = url.pathname;

  if (method === "OPTIONS" && path.startsWith("/api/")) {
    return new Response(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Admin-Token",
        "Access-Control-Max-Age": "86400",
      },
    });
  }

  if (path === "/api/health" && (method === "GET" || method === "HEAD")) {
    return json({ ok: true, service: "opencard-status", time: new Date().toISOString() });
  }

  if (path === "/api/status" && (method === "GET" || method === "HEAD")) {
    const state = await getState(env);
    return json(buildPublicStatus(state));
  }

  if (path === "/api/subscribe" && method === "POST") return handleSubscribe(request, env);
  if (path === "/api/confirm" && method === "GET") return handleConfirm(url, env);
  if (path === "/api/unsubscribe" && (method === "GET" || method === "POST")) return handleUnsubscribe(url, env);

  if (path.startsWith("/api/admin/") || path === "/api/admin") return handleAdmin(request, env, url);

  if (path === "/api" || path.startsWith("/api/")) {
    return json({ ok: false, error: "not_found" }, 404);
  }

  if (method !== "GET" && method !== "HEAD") {
    return new Response("Method Not Allowed", { status: 405, headers: { Allow: "GET, HEAD" } });
  }

  if (path === "/" || path === "/index.html") {
    try {
      const state = await getState(env);
      const lang = url.searchParams.get("lang") === "en" ? "en" : "ko";
      const rendered = renderIndexSsr(state, lang);
      const ssrAsset = rendered ? serveAsset(path, rendered) : null;
      if (ssrAsset) return ssrAsset;
    } catch (e) {
      console.error("status page SSR failed", e);
    }
  }

  const asset = serveAsset(path);
  if (asset) return asset;

  // 404 page
  const notFound = ASSETS["/404.html"];
  if (notFound) {
    return new Response(notFound, {
      status: 404,
      headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff" },
    });
  }
  return new Response("Not Found", { status: 404 });
}

export default {
  async fetch(request, env, ctx) {
    try {
      return await handleFetch(request, env);
    } catch (e) {
      return json({ ok: false, error: "internal_error", message: String(e && e.message ? e.message : e) }, 500);
    }
  },
  async scheduled(event, env, ctx) {
    const work = runChecks(env, { notify: true, trigger: "cron" }).catch((e) => {
      console.error("runChecks failed", e);
    });
    if (ctx && ctx.waitUntil) ctx.waitUntil(work);
    else await work;
  },
};
