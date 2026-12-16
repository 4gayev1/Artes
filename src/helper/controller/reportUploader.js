const fs = require("fs");
const path = require("path");

/**
 * `reporterURL` has always been the full upload endpoint (".../api/report").
 * A plain server address is accepted too and gets "/api" added.
 */
function resolveEndpoints(reporterURL) {
  const u = new URL(reporterURL);
  let p = u.pathname.replace(/\/+$/, "");
  if (p.endsWith("/report")) p = p.slice(0, -"/report".length);
  else if (p === "") p = "/api";
  const base = `${u.origin}${p}`;
  return { base, report: `${base}/report`, stream: `${base}/report/stream`, live: `${base}/live` };
}

async function uploadMultipart(url, { fileBuffer, fields }) {
  const formData = new FormData();
  formData.append("file", new Blob([fileBuffer], { type: "application/zip" }), "report.zip");
  for (const [k, v] of Object.entries(fields)) formData.append(k, v);
  return fetch(url, { method: "POST", body: formData });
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

  // The file is streamed from disk, so size is not limited by memory.
  const body = fs.createReadStream(reportPath);
  let response;
  try {
    response = await fetch(`${endpoints.stream}?${query}`, {
      method: "PUT",
      headers: { "Content-Type": "application/octet-stream", "Content-Length": String(size) },
      body,
      duplex: "half",
    });
  } finally {
    body.destroy();
    // let the closing stream release its handles before the caller may exit the process
    await new Promise((r) => setTimeout(r, 200));
  }

  // Older reporting system without the stream endpoint: use the multipart one.
  if (response.status === 404 || response.status === 405) {
    if (size > 1.5 * 1024 ** 3) {
      throw new Error("This reporting system is too old for files above 1.5 GB. Please update it.");
    }
    response = await uploadMultipart(endpoints.report, {
      fileBuffer: fs.readFileSync(reportPath),
      fields: { name: reportName, project: projectName, type: projectType },
    });
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || `Upload failed with HTTP ${response.status}`);
  }

  console.log("Report URL:", data.report.report_url);
  return data;
}

module.exports = {
  uploadReport,
  resolveEndpoints,
};
