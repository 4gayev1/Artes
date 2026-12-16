/**
 * Runs as a separate process while the tests run, because the test runner
 * blocks the main process. It creates the live run, then watches the allure
 * results folder and pushes every new file to the reporting system.
 *
 * Files used to talk to the main process (paths come from the environment):
 *   LIVE_ID_FILE    written once: the run id, or empty when the run could not be created
 *   LIVE_STOP_FILE  created by the main process when the tests are done
 *   LIVE_DONE_FILE  written after the final sweep, just before exiting
 */
const fs = require("fs");
const path = require("path");
const { putFile } = require("./reportUploader");

const env = process.env;
const since = Number(env.LIVE_SINCE) || Date.now();
const SAFE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const sent = new Map(); // file -> "size:mtime" that was last uploaded
const pending = new Map(); // file -> size seen in the previous poll
let runId = null;
let busy = false;
let stopping = false;

function done() {
  try {
    fs.writeFileSync(env.LIVE_DONE_FILE, "done");
  } catch {
    /* main process gone */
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
  // older servers do not send live_url: build it the same way they would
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
      // attachments first, then containers, then results: a result never points to a missing file
      .sort((a, b) => rank(a.f) - rank(b.f));

    for (const { f, s } of files) {
      if (sent.get(f) === `${s.size}:${s.mtimeMs}`) continue;
      // wait until the size is stable for one poll, unless this is the last sweep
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
  // give closing sockets a moment: exiting right after a stream upload can crash libuv on Windows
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
          /* ignore */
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
