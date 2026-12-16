const fs = require("fs");
const path = require("path");
const { putFile } = require("./reportUploader");

const env = process.env;
const since = Number(env.LIVE_SINCE) || Date.now();
const SAFE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const sent = new Map(); 
const pending = new Map(); 
let runId = null;
let busy = false;
let stopping = false;

function done() {
  try {
    fs.writeFileSync(env.LIVE_DONE_FILE, "done");
  } catch {
  
  }
  process.exit(0);
}

async function createRun() {
  const res = await fetch(`${env.LIVE_BASE}/live`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: env.LIVE_NAME, project: env.LIVE_PROJECT, type: env.LIVE_TYPE }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const run = await res.json();
  return { id: run.id, url: run.live_url || `${env.LIVE_BASE.replace(/\/api$/, "")}/live/${run.id}` };
}

async function push(file) {
  const full = path.join(env.LIVE_DIR, file);
  const stat = fs.statSync(full);
  const res = await putFile(`${env.LIVE_BASE}/live/${runId}/files/${encodeURIComponent(file)}`, full);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  sent.set(file, `${stat.size}:${stat.mtimeMs}`);
}

async function sweep(final) {
  if (busy || !runId || !fs.existsSync(env.LIVE_DIR)) return;
  busy = true;
  try {
    const files = fs
      .readdirSync(env.LIVE_DIR)
      .filter((f) => SAFE.test(f))
      .map((f) => ({ f, s: fs.statSync(path.join(env.LIVE_DIR, f)) }))
      .filter(({ s }) => s.isFile() && s.mtimeMs >= since - 2000)
      .sort((a, b) => rank(a.f) - rank(b.f));

    for (const { f, s } of files) {
      if (sent.get(f) === `${s.size}:${s.mtimeMs}`) continue;
      if (!final && pending.get(f) !== s.size) {
        pending.set(f, s.size);
        continue;
      }
      try {
        await push(f);
      } catch (err) {
        console.error(`[live] ${f}: ${err.message}`);
      }
    }
  } finally {
    busy = false;
  }
}

function rank(f) {
  if (f.endsWith("-result.json")) return 2;
  if (f.endsWith("-container.json")) return 1;
  return 0;
}

async function stop() {
  if (stopping) return;
  stopping = true;
  clearInterval(timer);
  while (busy) await new Promise((r) => setTimeout(r, 100));
  await sweep(true);
  setTimeout(done, 300);
}

const timer = setInterval(() => {
  if (fs.existsSync(env.LIVE_STOP_FILE)) return stop();
  sweep(false);
}, 1000);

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
        return done();
      }
      await new Promise((r) => setTimeout(r, 1000 * attempt));
    }
  }
  fs.writeFileSync(env.LIVE_ID_FILE, runId);
  console.log(`Live URL: ${liveUrl}`);
})();
