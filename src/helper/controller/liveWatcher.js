const fs = require("fs");
const path = require("path");
const { putFile } = require("./reportUploader");

const env = process.env;
const since = Number(env.LIVE_SINCE) || Date.now();
const parentPid = Number(env.LIVE_PARENT_PID) || process.ppid;
const SAFE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const HEARTBEAT_MS = 30 * 1000;

const sent = new Map();
const pending = new Map();
let runId = null;
let busy = false;
let stopping = false;
let uploaded = 0;
let failing = 0;

const log = (msg) => console.log(`[live] ${msg}`);
process.on("uncaughtException", (err) => log(`watcher error, continuing: ${err.message}`));
process.on("unhandledRejection", (err) => log(`watcher error, continuing: ${(err && err.message) || err}`));

function done() {
  try {
    fs.writeFileSync(env.LIVE_DONE_FILE, "done");
  } catch {
      }
  process.exit(0);
}

function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === "EPERM";
  }
}

async function post(urlPath, body) {
  const res = await fetch(`${env.LIVE_BASE}${urlPath}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body || {}),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status} ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : {};
}

async function createRun() {
  const run = await post("/live", { name: env.LIVE_NAME, project: env.LIVE_PROJECT, type: env.LIVE_TYPE });
  return { id: run.id, url: `${env.LIVE_BASE.replace(/\/api$/, "")}/live/${run.id}` };
}

async function push(file) {
  const full = path.join(env.LIVE_DIR, file);
  const stat = fs.statSync(full);
  const url = `${env.LIVE_BASE}/live/${runId}/files/${encodeURIComponent(file)}`;
  const res = await putFile(url, full);
  if (!res.ok) {
    const err = new Error(`HTTP ${res.status} ${(res.text || "").slice(0, 200)}`);
    err.url = url;
    throw err;
  }
  sent.set(file, `${stat.size}:${stat.mtimeMs}`);
}

function note(ok, file, err) {
  if (ok) {
    if (failing) log(`uploads work again after ${failing} failed attempt(s)`);
    if (uploaded === 0) log(`first results sent`);
    uploaded++;
    failing = 0;
    return;
  }
  failing++;
  if (failing === 1 || failing % 100 === 0) {
    log(`cannot send results (${failing} failed): ${err.message}${err.url ? ` -> ${err.url}` : ""}${err.code ? ` [${err.code}]` : ""}`);
  }
}

function rank(f) {
  if (f.endsWith("-result.json")) return 2;
  if (f.endsWith("-container.json")) return 1;
  return 0;
}

function listFiles() {
  const out = [];
  for (const f of fs.readdirSync(env.LIVE_DIR)) {
    if (!SAFE.test(f)) continue;
    try {
      const s = fs.statSync(path.join(env.LIVE_DIR, f));
      if (s.isFile() && s.mtimeMs >= since - 2000) out.push({ f, s });
    } catch {
          }
  }
  return out.sort((a, b) => rank(a.f) - rank(b.f));
}

async function sweep(final) {
  if (busy || !runId || !fs.existsSync(env.LIVE_DIR)) return;
  busy = true;
  try {
    for (const { f, s } of listFiles()) {
      if (sent.get(f) === `${s.size}:${s.mtimeMs}`) continue;
      if (!final && pending.get(f) !== s.size) {
        pending.set(f, s.size);
        continue;
      }
      try {
        await push(f);
        note(true, f);
      } catch (err) {
        note(false, f, err);
        if (!final && failing >= 3 && failing % 3 === 0) break;
      }
    }
  } catch (err) {
    log(`watcher error, continuing: ${err.message}`);
  } finally {
    busy = false;
  }
}

async function stop(status) {
  if (stopping) return;
  stopping = true;
  clearInterval(timer);
  clearInterval(beat);
  while (busy) await new Promise((r) => setTimeout(r, 100));
  await sweep(true);
  if (status && runId) await post(`/live/${runId}/finish`, { status }).catch(() => {});
  setTimeout(done, 300);
}

const timer = setInterval(() => {
  if (fs.existsSync(env.LIVE_STOP_FILE)) return stop(null);
  if (!alive(parentPid)) {
    log("Artes stopped before the end, marking the live run as stopped");
    return stop("aborted");
  }
  sweep(false);
}, 1000);

const beat = setInterval(() => {
  if (runId) post(`/live/${runId}/heartbeat`).catch(() => {});
}, HEARTBEAT_MS);

for (const sig of ["SIGTERM", "SIGINT", "SIGHUP"]) {
  process.on(sig, () => stop("aborted"));
}

(async () => {
  let liveUrl = null;
  for (let attempt = 1; attempt <= 3 && !runId; attempt++) {
    try {
      ({ id: runId, url: liveUrl } = await createRun());
    } catch (err) {
      if (attempt === 3 || fs.existsSync(env.LIVE_STOP_FILE)) {
        console.warn(`Live streaming disabled: ${err.message}`);
        try {
          fs.writeFileSync(env.LIVE_ID_FILE, "");
        } catch {
                  }
        clearInterval(timer);
        clearInterval(beat);
        return done();
      }
      await new Promise((r) => setTimeout(r, 1000 * attempt));
    }
  }
  fs.writeFileSync(env.LIVE_ID_FILE, runId);
  console.log(`Live URL: ${liveUrl}`);
  post(`/live/${runId}/heartbeat`).catch(() => {});
})();
