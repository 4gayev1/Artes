const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");
const { resolveEndpoints } = require("./reportUploader");

/**
 * Live streaming of allure results to the Artes Reporting System.
 * Never throws: if the server is unreachable the test run goes on normally.
 */
async function startLive({ reporterURL, projectName, projectType, reportName, resultsDir }) {
  try {
    const endpoints = resolveEndpoints(reporterURL);
    const res = await fetch(endpoints.live, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: reportName, project: projectName, type: projectType }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const run = await res.json();

    const stopFile = path.join(os.tmpdir(), `artes-live-${run.id}.stop`);
    const child = spawn(process.execPath, [path.join(__dirname, "liveWatcher.js")], {
      stdio: ["ignore", "inherit", "inherit"],
      env: {
        ...process.env,
        LIVE_BASE: endpoints.base,
        LIVE_RUN_ID: run.id,
        LIVE_DIR: resultsDir,
        LIVE_SINCE: String(Date.now()),
        LIVE_STOP_FILE: stopFile,
      },
    });
    const exited = new Promise((resolve) =>
      child.on("exit", (code) => {
        if (code) console.warn(`[live] watcher exited with code ${code}`);
        resolve();
      }),
    );

    console.log(`Live run started: ${endpoints.base.replace(/\/api$/, "")}/live/${run.id}`);

    return {
      runId: run.id,
      // flush the last files and stop the watcher
      async stop() {
        fs.writeFileSync(stopFile, "stop");
        await Promise.race([exited, new Promise((r) => setTimeout(r, 60000))]);
        fs.rmSync(stopFile, { force: true });
      },
      async finish(status = "finished") {
        await fetch(`${endpoints.live}/${run.id}/finish`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status }),
        }).catch(() => {});
      },
    };
  } catch (err) {
    console.warn(`Live streaming disabled: ${err.message}`);
    return null;
  }
}

module.exports = { startLive };
