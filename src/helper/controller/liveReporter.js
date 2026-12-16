const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const { spawn } = require("child_process");
const { resolveEndpoints } = require("./reportUploader");

/**
 * Live streaming of allure results to the Artes Reporting System.
 *
 * Start and stop are synchronous on purpose: the Artes CLI generates the report
 * with deasync, which deadlocks when it runs after an `await`. All network work
 * happens in the watcher process. Nothing here throws: if the reporting system
 * cannot be reached the tests run normally.
 */
function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function startLive({ reporterURL, projectName, projectType, reportName, resultsDir }) {
  let endpoints;
  try {
    endpoints = resolveEndpoints(reporterURL);
  } catch (err) {
    console.warn(`Live streaming disabled: ${err.message}`);
    return null;
  }

  const base = path.join(os.tmpdir(), `artes-live-${crypto.randomUUID()}`);
  const files = { id: `${base}.id`, stop: `${base}.stop`, done: `${base}.done` };

  let child;
  try {
    child = spawn(process.execPath, [path.join(__dirname, "liveWatcher.js")], {
      stdio: ["ignore", "inherit", "inherit"],
      env: {
        ...process.env,
        LIVE_BASE: endpoints.base,
        LIVE_DIR: resultsDir,
        LIVE_SINCE: String(Date.now()),
        LIVE_NAME: reportName,
        LIVE_PROJECT: projectName,
        LIVE_TYPE: projectType,
        LIVE_ID_FILE: files.id,
        LIVE_STOP_FILE: files.stop,
        LIVE_DONE_FILE: files.done,
      },
    });
    child.on("error", (err) => console.warn(`Live streaming disabled: ${err.message}`));
    // Node must see the child exit before the CLI calls process.exit(), otherwise
    // libuv on Windows aborts with "UV_HANDLE_CLOSING" (see finish()).
    child.exited = new Promise((resolve) => child.once("exit", resolve).once("error", resolve));
  } catch (err) {
    console.warn(`Live streaming disabled: ${err.message}`);
    return null;
  }

  const readId = () => {
    try {
      return fs.readFileSync(files.id, "utf8").trim() || null;
    } catch {
      return null;
    }
  };
  const cleanupFiles = () => Object.values(files).forEach((f) => fs.rmSync(f, { force: true }));

  return {
    /** Flush the last files and stop the watcher. Synchronous, waits at most 60 s. */
    stop() {
      try {
        fs.writeFileSync(files.stop, "stop");
      } catch {
        return;
      }
      const until = Date.now() + 60000;
      while (Date.now() < until && !fs.existsSync(files.done) && alive(child.pid)) {
        sleepSync(100);
      }
    },

    /** Id of the run on the server, or null when it could not be created. */
    async getRunId() {
      const until = Date.now() + 15000;
      let id = readId();
      while (!fs.existsSync(files.id) && Date.now() < until) {
        await new Promise((r) => setTimeout(r, 200));
        id = readId();
      }
      return id;
    },

    /** Mark the run as ended on the server. */
    async finish(status = "finished") {
      const id = await this.getRunId();
      await Promise.race([child.exited, new Promise((r) => setTimeout(r, 5000))]);
      cleanupFiles();
      if (!id) return;
      await fetch(`${endpoints.live}/${id}/finish`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      })
        .then((r) => r.arrayBuffer())
        .catch(() => {});
    },
  };
}

module.exports = { startLive };
