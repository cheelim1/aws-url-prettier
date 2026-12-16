// ─── URL cleaning ─────────────────────────────────────────────────────────────

function cleanAWSUrl(url) {
  try {
    const parsedUrl = new URL(url);
    const hostnameParts = parsedUrl.hostname.split(".");
    // Multi-session adds a leading dynamic subdomain:
    //   <dynamic>.region.console.aws.amazon.com  (6 parts)  →  region.console.aws.amazon.com
    if (hostnameParts.length === 6 && isConsole(parsedUrl)) {
      hostnameParts.shift();
      parsedUrl.hostname = hostnameParts.join(".");
    }
    return parsedUrl.toString();
  } catch (err) {
    console.error("Invalid URL provided", err);
    return url;
  }
}

// ─── In-page extractor (runs in the AWS console tab) ──────────────────────────
// Tries multiple strategies to find {accountId, roleName}.
// Must be a self-contained function — chrome.scripting.executeScript serializes it.

function extractAwsContextInPage() {
  function stripSsoPrefix(role) {
    if (!role) return role;
    // SSO permission set roles look like "AWSReservedSSO_<RoleName>_<hex>"
    const m = role.match(/^AWSReservedSSO_(.+?)_[a-f0-9]+$/i);
    return m ? m[1] : role;
  }

  function fromArn(arn) {
    if (!arn) return null;
    // arn:aws:sts::123456789012:assumed-role/RoleName/session
    // arn:aws:iam::123456789012:role/RoleName
    // arn:aws:iam::123456789012:user/UserName
    const m = arn.match(/arn:aws:(?:sts|iam)::(\d{12}):(?:assumed-role|role|user)\/([^/]+)/);
    if (!m) return null;
    return { accountId: m[1], roleName: stripSsoPrefix(m[2]) };
  }

  // Strategy 1 (authoritative): <meta name="awsc-session-data"> contains the
  // current session's ARN under `sessionARN`. This is the only strategy that
  // distinguishes the active session from other multi-session tabs whose role
  // names also appear in the account menu.
  try {
    const meta = document.querySelector('meta[name="awsc-session-data"]');
    if (meta) {
      const data = JSON.parse(meta.getAttribute("content") || "{}");
      const arnInfo = fromArn(data.sessionARN || data.displayName);
      const accountId = data.accountId || arnInfo?.accountId || null;
      const roleName = arnInfo?.roleName || null;
      if (accountId && roleName) {
        return { accountId, roleName, source: "meta:awsc-session-data" };
      }
    }
  } catch (_) {}

  // Strategy 2: aws-userInfo cookie (rarely JS-readable — usually httpOnly —
  // but cheap to try and authoritative when present).
  try {
    const cookieMatch = document.cookie.match(/(?:^|;\s*)aws-userInfo=([^;]+)/);
    if (cookieMatch) {
      const info = JSON.parse(decodeURIComponent(cookieMatch[1]));
      const arnInfo = fromArn(info.arn);
      if (arnInfo) return { ...arnInfo, source: "cookie" };
    }
  } catch (_) {}

  // Strategy 3: alternate meta tags AWS sometimes injects.
  try {
    const meta = document.querySelector('meta[name="awsc-mezz-data"]');
    if (meta) {
      const data = JSON.parse(meta.getAttribute("content") || "{}");
      const arnInfo = fromArn(data?.arn || data?.userArn || data?.sessionARN);
      if (arnInfo) return { ...arnInfo, source: "meta:awsc-mezz-data" };
    }
  } catch (_) {}

  // No reliable source found — bail rather than guess from the multi-session
  // menu, which lists OTHER open sessions and would return the wrong role.
  return { accountId: null, roleName: null, source: null };
}

// ─── SSO URL builder ──────────────────────────────────────────────────────────

function buildSsoUrl({ ssoPortal, accountId, roleName, destination }) {
  if (!ssoPortal || !accountId || !roleName) return null;
  // SSO start URL keeps params in the hash fragment.
  return (
    `https://${ssoPortal}.awsapps.com/start/#/console` +
    `?account_id=${encodeURIComponent(accountId)}` +
    `&role_name=${encodeURIComponent(roleName)}` +
    `&destination=${encodeURIComponent(destination)}`
  );
}

// ─── Popup wiring ─────────────────────────────────────────────────────────────

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function detectAwsContext(tab) {
  if (!tab?.id || !tab.url || !isConsole(new URL(tab.url))) {
    return { accountId: null, roleName: null, source: null };
  }
  try {
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: extractAwsContextInPage,
    });
    return result || { accountId: null, roleName: null, source: null };
  } catch (err) {
    console.warn("Failed to extract AWS context", err);
    return { accountId: null, roleName: null, source: null };
  }
}

function reportSummary(params) {
  const parts = [];
  try {
    const filters = JSON.parse(params.get("filter"));
    if (Array.isArray(filters) && filters.length === 1 && filters[0]?.dimension?.id === "Service" &&
        filters[0].operator === "INCLUDES" && Array.isArray(filters[0].values)) {
      const count = filters[0].values.length;
      parts.push(count === 1 ? "1 service" : count + " services");
    } else if (Array.isArray(filters) && filters.length) {
      parts.push(filters.length === 1 ? "1 filter" : filters.length + " filters");
    }
    const groups = JSON.parse(params.get("groupBy"));
    if (Array.isArray(groups) && groups.length) {
      parts.push("By " + groups.map(group => group.replace(/^TagKeyValue:/, "")).join(", "));
    }
  } catch {
    // Unknown AWS formats can still be shared unchanged.
  }
  return [...parts, params.get("granularity")].filter(Boolean).join(" · ");
}

function isConsole(url) {
  return url.protocol === "https:" &&
    /^(?:[a-z0-9-]+\.){0,2}console\.aws\.amazon\.com$/.test(url.hostname);
}

function isCostExplorer(url) {
  return isConsole(url) && url.pathname === "/costmanagement/home" &&
    /^#\/cost-explorer(?:\?|$)/.test(url.hash);
}

async function compressedReportLink(url) {
  const report = new URL(url);
  const query = report.hash.slice(reportPrefix.length);
  const stream = new Blob([query]).stream().pipeThrough(new CompressionStream("gzip"));
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  const encoded = btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  report.hash = compressedPrefix + encoded;
  return report.href;
}

async function writeReportMessage(url, link) {
  const params = new URLSearchParams(new URL(url).hash.slice(reportPrefix.length));
  const start = params.get("startDate");
  const end = params.get("endDate");
  const rolling = ["historicalRelativeRange", "futureRelativeRange"].some(key =>
    params.has(key) && params.get(key) !== "CUSTOM"
  );
  const dates = rolling ? "Rolling dates" : start && end ? start + " to " + end : "";
  const title = ["AWS Cost Explorer", dates, reportSummary(params)].filter(Boolean).join(" · ");
  const install = "https://github.com/cheelim1/aws-url-prettier#chrome-extension";
  const warning = "Enable AWS URL Prettier 1.2+ before opening. Otherwise AWS may show unfiltered costs.";
  const text = [title, warning, "Install or update: " + install, "Open filtered report: " + link].join("\n");

  if (navigator.clipboard.write && typeof ClipboardItem !== "undefined") {
    const escape = value => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;").replaceAll('"', "&quot;");
    const html = `<strong>${escape(title)}</strong><br>${warning} ` +
      `<a href="${install}">Install or update</a><br><a href="${escape(link)}">Open filtered report</a>`;
    try {
      await navigator.clipboard.write([new ClipboardItem({
        "text/plain": new Blob([text], { type: "text/plain" }),
        "text/html": new Blob([html], { type: "text/html" }),
      })]);
      return;
    } catch {
      // Some browsers allow only plain text clipboard writes.
    }
  }
  await navigator.clipboard.writeText(text);
}

async function init() {
  const urlDisplay = document.getElementById("urlDisplay");
  const copyBtn = document.getElementById("copyBtn");
  const modeToggle = document.getElementById("modeToggle");
  const ssoBtn = document.getElementById("ssoModeBtn");
  const cleanBtn = document.getElementById("cleanModeBtn");
  const detectedInfo = document.getElementById("detectedInfo");
  const settingsLink = document.getElementById("settingsLink");

  settingsLink.addEventListener("click", (e) => { e.preventDefault(); chrome.runtime.openOptionsPage(); });

  const tab = await getActiveTab();
  if (!tab?.url) { urlDisplay.textContent = "No active tab."; return; }

  const active = new URL(tab.url);
  if (!isConsole(active)) {
    urlDisplay.textContent = "Open an AWS console tab to share a link.";
    return;
  }
  if (isCostExplorer(active)) {
    const form = document.getElementById("reportForm");
    const error = document.getElementById("reportError");
    form.hidden = false;
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      try {
        const report = new URL(document.getElementById("reportUrl").value);
        if (!isCostExplorer(report) || !report.hash.startsWith(reportPrefix)) {
          error.textContent = "Paste a Cost Explorer report link with filters.";
          return;
        }
        if (report.hash.startsWith(compressedPrefix)) {
          report.hash = await expandReport(report.hash);
        }
        if (!isReportQuery(report.hash.slice(reportPrefix.length))) throw new Error("Invalid filters");
        active.hash = report.hash;
      } catch {
        error.textContent = "Couldn’t read the filters. Paste the complete report link.";
        return;
      }
      try {
        await chrome.tabs.update(tab.id, { url: active.href });
        window.close();
      } catch {
        error.textContent = "Could not open the report. Reopen Cost Explorer and try again.";
      }
    });
  }

  const cleanUrl = cleanAWSUrl(tab.url);
  const [{ ssoPortal }, ctx] = await Promise.all([
    new Promise((res) => {
      if (chrome?.storage?.sync) {
        chrome.storage.sync.get({ ssoPortal: "" }, res);
      } else {
        console.warn("chrome.storage.sync unavailable — reload the extension.");
        res({ ssoPortal: "" });
      }
    }),
    detectAwsContext(tab),
  ]);

  const fixedDates = document.getElementById("fixedDates");
  let fixedUrl = cleanUrl;
  if (isCostExplorer(active)) {
    const params = new URLSearchParams(active.hash.slice(reportPrefix.length));
    const summary = document.getElementById("reportSummary");
    summary.textContent = reportSummary(params);
    summary.hidden = !summary.textContent;
    const start = params.get("startDate");
    const end = params.get("endDate");
    if ([start, end].every(date => /^\d{4}-\d{2}-\d{2}$/.test(date)) && start <= end) {
      // Replace only the range settings so AWS's filter encoding stays intact.
      const report = new URL(cleanUrl);
      report.hash = report.hash.replace(/([?&](?:historical|future)RelativeRange=)[A-Z0-9_]+(?=&|$)/g, "$1CUSTOM");
      fixedUrl = report.href;
      if (fixedUrl !== cleanUrl) {
        document.getElementById("dateRange").textContent = start + " to " + end;
        document.getElementById("dateOption").hidden = false;
        fixedDates.addEventListener("change", render);
      }
    }
  }

  function directUrl() { return fixedDates.checked ? fixedUrl : cleanUrl; }
  function ssoLink(destination = directUrl()) {
    return buildSsoUrl({ ssoPortal, accountId: ctx.accountId, roleName: ctx.roleName, destination });
  }

  const ssoUrl = ssoLink();
  let mode = ssoUrl ? "sso" : "clean";

  const ssoStatus = document.getElementById("ssoStatus");
  ssoStatus.hidden = Boolean(ssoPortal);
  ssoStatus.addEventListener("click", () => chrome.runtime.openOptionsPage());
  if (ssoPortal && !ssoUrl) {
    const warning = document.getElementById("warningBox");
    warning.textContent = "Sign in to AWS and reopen the popup to use SSO links.";
    warning.hidden = false;
  }
  if (ctx.accountId || ctx.roleName) {
    detectedInfo.textContent = [ctx.accountId, ctx.roleName].filter(Boolean).join(" · ");
    detectedInfo.hidden = false;
  }

  if (ssoUrl) modeToggle.style.display = "flex";

  function currentUrl() { return mode === "sso" ? ssoLink() : directUrl(); }

  function render() {
    urlDisplay.textContent = currentUrl();
    urlDisplay.scrollTop = 0;
  }

  function setMode(next) {
    mode = next;
    ssoBtn.classList.toggle("active", mode === "sso");
    cleanBtn.classList.toggle("active", mode === "clean");
    ssoBtn.setAttribute("aria-pressed", mode === "sso");
    cleanBtn.setAttribute("aria-pressed", mode === "clean");
    render();
  }
  ssoBtn.addEventListener("click", () => { if (ssoUrl) setMode("sso"); });
  cleanBtn.addEventListener("click", () => setMode("clean"));
  setMode(mode);

  async function copy(button, value, messageUrl) {
    if (button.disabled) return;
    button.disabled = true;
    const label = button.textContent;
    try {
      if (messageUrl) await writeReportMessage(messageUrl, await value);
      else await navigator.clipboard.writeText(await value);
      button.textContent = "Copied!";
    } catch {
      button.textContent = "Copy failed";
    }
    setTimeout(() => {
      button.textContent = label;
      button.disabled = false;
    }, 1500);
  }

  copyBtn.disabled = false;
  copyBtn.addEventListener("click", () => copy(copyBtn, currentUrl()));
  if (isCostExplorer(active) && isReportQuery(active.hash.slice(reportPrefix.length))) {
    document.getElementById("title").textContent = "Share Cost Explorer report";
    copyBtn.textContent = "Copy AWS report link";
    document.getElementById("preview").open = false;
    document.getElementById("previewLabel").hidden = false;
    document.getElementById("standardHint").hidden = false;
    document.getElementById("manualShare").hidden = false;
    const steps = document.getElementById("copySteps");
    steps.addEventListener("click", () => {
      const page = new URL(directUrl());
      const settings = page.hash;
      page.hash = "#/cost-explorer";
      const start = mode === "sso" ? ssoLink(page.href) : page.href;
      return copy(steps, [
        "1. Open Cost Explorer in the intended AWS account and wait for it to load.",
        start,
        "2. In that tab’s address bar, replace everything from # onward with the entire line below, including #. Keep the address before # unchanged and press Enter.",
        "",
        settings,
      ].join("\n"));
    });
    document.getElementById("shareReport").hidden = false;
    const message = document.getElementById("copyMessage");
    message.addEventListener("click", () => {
      const url = directUrl();
      return copy(message, compressedReportLink(url), url);
    });
    const button = document.getElementById("shortReport");
    button.addEventListener("click", () => copy(button, compressedReportLink(directUrl())));
  }
}

document.addEventListener("DOMContentLoaded", init);
