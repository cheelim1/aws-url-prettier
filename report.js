const reportPrefix = "#/cost-explorer?";
const compressedPrefix = reportPrefix + "awsUrlPrettier=";

function isReportQuery(query) {
  if (query.length > 65536 || /[#\x00-\x20]/.test(query)) return false;
  const params = new URLSearchParams(query);
  if (params.has("awsUrlPrettier") || !params.get("filter")) return false;
  try {
    return Array.isArray(JSON.parse(params.get("filter")));
  } catch {
    return false;
  }
}

async function expandReport(hash) {
  const encoded = hash.slice(compressedPrefix.length);
  if (encoded.length > 90000 || !/^[A-Za-z0-9_-]+$/.test(encoded)) throw new Error("Invalid report");
  const bytes = Uint8Array.from(atob(encoded.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  const reader = stream.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let query = "";
  let size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > 65536) {
      await reader.cancel();
      throw new Error("Report too large");
    }
    query += decoder.decode(value, { stream: true });
  }
  query += decoder.decode();
  if (!isReportQuery(query)) throw new Error("Invalid report");
  return reportPrefix + query;
}
