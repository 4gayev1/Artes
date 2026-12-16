/**
 * Runs as a separate process while the tests run, because the test runner
 * blocks the main process. Watches the allure results folder and pushes every
 * new file to the reporting system. Stops when LIVE_STOP_FILE appears (final sweep).
 */
const fs = require("fs");
const path = require("path");

const { LIVE_BASE, LIVE_RUN_ID, LIVE_DIR, LIVE_SINCE, LIVE_STOP_FILE } = process.env;
const since = Number(LIVE_SINCE) || Date.now();
const sent = new Map(); // file -> "size:mtime" that was last uploaded
const pending = new Map(); // file -> size seen in previous poll (to detect finished writes)
let busy = false;

async function push(file) {
  const full = path.join(LIVE_DIR, file);
  const stat = fs.statSync(full);
  const body = fs.createReadStream(full);
  try {
    const res = await fetch(`${LIVE_BASE}/live/${LIVE_RUN_ID}/files/${encodeURIComponent(file)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/octet-stream", "Content-Length": String(stat.size) },
      body,
      duplex: "half",
    });
    await res.arrayBuffer();
    if (!res.ok && res.status !== 204) throw new Error(`HTTP ${res.status}`);
  } finally {
    body.destroy();
  }
  sent.set(file, `${stat.size}:${stat.mtimeMs}`);
}

async function sweep(final) {
  if (busy || !fs.existsSync(LIVE_DIR)) return;
  busy = true;
  try {
    const files = fs
      .readdirSync(LIVE_DIR)
      .filter((f) => /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(f))
      .map((f) => ({ f, s: fs.statSync(path.join(LIVE_DIR, f)) }))
      .filter(({ s }) => s.isFile() && s.mtimeMs >= since - 2000)
      // attachments first, so a result never points to a file that is not there yet
      .sort((a, b) => Number(a.f.endsWith("-result.json")) - Number(b.f.endsWith("-result.json")));

    for (const { f, s } of files) {
      const stamp = `${s.size}:${s.mtimeMs}`;
      if (sent.get(f) === stamp) continue;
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

const timer = setInterval(() => {
  if (fs.existsSync(LIVE_STOP_FILE)) return stop();
  sweep(false);
}, 1000);

let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  clearInterval(timer);
  while (busy) await new Promise((r) => setTimeout(r, 100));
  await sweep(true);
  // give closing handles a moment: exiting right after a stream upload can crash libuv on Windows
  setTimeout(() => process.exit(0), 500);
}