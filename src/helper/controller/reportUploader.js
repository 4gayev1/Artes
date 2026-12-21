const fs = require("fs");
const path = require("path");
const http = require("http");
const https = require("https");

function resolveEndpoints(reporterURL) {
  const u = new URL(reporterURL);
  let p = u.pathname.replace(/\/+$/, "");
  if (p.endsWith("/report")) p = p.slice(0, -"/report".length);
  else if (p === "") p = "/api";
  const base = `${u.origin}${p}`;
  return { base, report: `${base}/report`, stream: `${base}/report/stream`, live: `${base}/live` };
}

function putFile(url, filePath, headers = {}) {
  const lib = url.startsWith("https:") ? https : http;
  const size = fs.statSync(filePath).size;
  return new Promise((resolve, reject) => {
    const req = lib.request(
      url,
      {
        method: "PUT",
        headers: { "Content-Type": "application/octet-stream", "Content-Length": size, ...headers },
      },
      (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          let json = null;
          try {
            json = text ? JSON.parse(text) : null;
          } catch {
                      }
          resolve({ status: res.statusCode, ok: res.statusCode >= 200 && res.statusCode < 300, json, text });
        });
        res.on("error", reject);
      },
    );
    req.on("error", reject);
    const stream = fs.createReadStream(filePath);
    stream.on("error", (err) => {
      req.destroy(err);
      reject(err);
    });
    stream.pipe(req);
  });
}

async function uploadMultipart(url, { fileBuffer, fields }) {
  const formData = new FormData();
  formData.append("file", new Blob([fileBuffer], { type: "application/zip" }), "report.zip");
  for (const [k, v] of Object.entries(fields)) formData.append(k, v);
  const res = await fetch(url, { method: "POST", body: formData });
  return { status: res.status, ok: res.ok, json: await res.json().catch(() => null) };
}

async function uploadReport({
  reporterURL,
  projectName,
  projectType,
  reportName,
  reportPath,
  liveRunId,
}) {
  const endpoints = resolveEndpoints(reporterURL);
  const ext = path.extname(reportPath).replace(".", "").toLowerCase() || "zip";
  const size = fs.statSync(reportPath).size;

  const query = new URLSearchParams({
    name: reportName,
    project: projectName,
    type: projectType,
    ext,
  });
  if (liveRunId) query.set("live_id", liveRunId);

  console.log(`Uploading report (${(size / 1048576).toFixed(1)} MB)...`);

  let response = await putFile(`${endpoints.stream}?${query}`, reportPath);

  if (response.status === 404 || response.status === 405) {
    if (size > 1.5 * 1024 ** 3) {
      throw new Error("This reporting system is too old for files above 1.5 GB. Please update it.");
    }
    response = await uploadMultipart(endpoints.report, {
      fileBuffer: fs.readFileSync(reportPath),
      fields: { name: reportName, project: projectName, type: projectType },
    });
  }

  const data = response.json || {};
  if (!response.ok) {
    throw new Error(data.error || `Upload failed with HTTP ${response.status}`);
  }

  console.log("Report URL:", sameOrigin(data.report.report_url, reporterURL));
  return data;
}

function sameOrigin(link, reporterURL) {
  try {
    const l = new URL(link);
    const r = new URL(reporterURL);
    if (l.hostname !== r.hostname) return link;
    return `${r.origin}${l.pathname}${l.search}${l.hash}`;
  } catch {
    return link;
  }
}

module.exports = {
  uploadReport,
  resolveEndpoints,
  putFile,
};
