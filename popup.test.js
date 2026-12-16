const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { runInNewContext } = require("node:vm");
const test = require("node:test");

const source = file => readFileSync(__dirname + "/" + file, "utf8");
const popup = source("report.js") + "\n" + source("popup.js");

test("only clean AWS console hosts and summarize included services", () => {
  const { cleanAWSUrl, reportSummary } = runInNewContext(popup + "\n({cleanAWSUrl, reportSummary})", {
    document: { addEventListener() {} }, URL,
  });
  const external = "https://one.two.three.four.example.org/?next=aws.amazon.com";
  assert.equal(cleanAWSUrl(external), external);
  const params = new URLSearchParams({
    filter: JSON.stringify([{ dimension: { id: "Service" }, operator: "INCLUDES", values: Array(34).fill({}) }]),
    groupBy: '["TagKeyValue:Pod"]', granularity: "Monthly",
  });
  assert.equal(reportSummary(params), "34 services · By Pod · Monthly");
});

test("direct and compressed reports preserve filters in the current session", async () => {
  const base = "https://us-east-1.console.aws.amazon.com/costmanagement/home?region=us-east-1#/cost-explorer?";
  const values = Array.from({ length: 40 }, (_, i) => ({
    value: `Model ${i} (Amazon Bedrock Edition)`,
    displayValue: `Model ${i} (Bedrock Edition)`,
  }));
  const service = { dimension: { id: "Service" }, operator: "INCLUDES", values };
  const tag = { dimension: { id: "Tag" }, values: [{ value: "A&B", displayValue: "A&B" }] };
  const link = filters => base + "filter=" + encodeURIComponent(JSON.stringify(filters)) +
    "&granularity=Monthly&groupBy=%5B%22TagKeyValue:Pod%22%5D&startDate=2026-06-01&endDate=2026-11-30";
  const report = link([service, tag]) + "&historicalRelativeRange=LAST_6_MONTHS&futureRelativeRange=CUSTOM";
  const fixed = report.replace("LAST_6_MONTHS", "CUSTOM");
  const elements = {};
  const document = {
    addEventListener() {},
    createElement: () => ({}),
    getElementById: id => elements[id] ??= {
      style: {}, dataset: {}, classList: { toggle() {} },
      addEventListener(name, fn) { this[name] = fn; },
      setAttribute() {},
    },
  };
  let copied;
  const tab = { id: 1, url: report.replace("https://", "https://session.") };
  let updated;
  const chrome = {
    tabs: { query: async () => [tab], update: async (id, options) => { updated = options.url; } },
    storage: { sync: { get: (_, done) => done({ ssoPortal: "" }) } },
    scripting: { executeScript: async () => [{ result: { accountId: "123456789012", roleName: "Reader" } }] },
  };
  const navigator = { clipboard: { writeText: async url => { copied = url; } } };
  const codecs = { Blob, Response, CompressionStream, DecompressionStream, btoa, atob, TextDecoder, URLSearchParams };
  const init = runInNewContext(popup + "\ninit", {
    chrome, document, navigator, window: { close() {} }, URL: class extends URL { static parse = undefined; }, ...codecs, setTimeout() {},
  });

  document.getElementById("fixedDates").checked = true;
  await init();
  assert.equal(elements.urlDisplay.textContent, fixed);
  assert.equal(elements.dateOption.hidden, false);
  assert.equal(elements.ssoStatus.hidden, false);
  assert.equal(elements.copyBtn.textContent, "Copy AWS report link");
  assert.equal(elements.standardHint.hidden, false);
  assert.equal(elements.shareReport.hidden, false);
  elements.fixedDates.checked = false;
  elements.fixedDates.change();
  assert.equal(elements.urlDisplay.textContent, report);
  elements.fixedDates.checked = true;
  elements.fixedDates.change();
  await elements.copySteps.click();
  const lines = copied.split("\n");
  assert.equal(lines[1], base.slice(0, -1));
  const recipient = new URL(lines[1].replace("https://", "https://other."));
  recipient.hash = lines.at(-1);
  assert.equal(recipient.href, fixed.replace("https://", "https://other."));
  assert.ok(!copied.includes("awsUrlPrettier="));
  await elements.shortReport.click();
  assert.ok(copied.length < report.length);
  assert.ok(copied.startsWith(base + "awsUrlPrettier="));
  const compressed = copied;
  await elements.copyMessage.click();
  assert.ok(copied.includes("2026-06-01 to 2026-11-30 · 2 filters · By Pod · Monthly"));
  assert.ok(copied.includes("AWS URL Prettier 1.2+"));
  assert.ok(copied.includes("https://github.com/cheelim1/aws-url-prettier#chrome-extension"));
  assert.ok(copied.endsWith(compressed));
  assert.ok(!copied.includes("123456789012"));
  const script = source("report.js") + "\n" + source("open-report.js");
  let restored;
  const location = { pathname: "/costmanagement/home", hash: new URL(compressed).hash, replace: hash => { restored = hash; } };
  const context = { ...codecs, window: { addEventListener() {} }, location, document: { querySelector: () => null } };
  await runInNewContext(script, { ...context });
  assert.equal(restored, new URL(fixed).hash);
  let handleHash;
  context.window.addEventListener = (event, handler) => {
    assert.equal(event, "hashchange");
    handleHash = handler;
  };
  await runInNewContext(script, { ...context });
  assert.equal(restored, new URL(fixed).hash);
  restored = undefined;
  await handleHash();
  assert.equal(restored, new URL(fixed).hash);
  let warned = false;
  context.alert = () => { warned = true; };
  location.hash = "#/cost-explorer?awsUrlPrettier=broken";
  await runInNewContext(script, { ...context });
  assert.ok(warned);
  await elements.copyBtn.click();
  assert.equal(copied, fixed);
  tab.url = "https://other.us-east-1.console.aws.amazon.com/costmanagement/home?region=us-east-1#/cost-explorer";
  await init();
  assert.equal(elements.reportForm.hidden, false);
  const submit = () => elements.reportForm.submit({ preventDefault() {} });
  document.getElementById("reportUrl").value = report.replace("amazon.com", "amazon.com.example.org");
  await submit();
  assert.equal(updated, undefined);
  elements.reportUrl.value = "invalid";
  await submit();
  assert.equal(updated, undefined);
  elements.reportUrl.value = base + "awsUrlPrettier=broken";
  await submit();
  assert.equal(updated, undefined);
  elements.reportUrl.value = base + "filter=%5B";
  await submit();
  assert.equal(updated, undefined);
  elements.reportUrl.value = compressed;
  await submit();
  assert.equal(updated, fixed.replace("https://", "https://other."));
  updated = undefined;
  elements.reportUrl.value = copied;
  await submit();
  assert.equal(updated, fixed.replace("https://", "https://other."));

  chrome.storage.sync.get = (_, done) => done({ ssoPortal: "example" });
  await init();
  assert.equal(elements.ssoStatus.hidden, true);
  assert.ok(elements.urlDisplay.textContent.startsWith("https://example.awsapps.com/start/"));
  elements.cleanModeBtn.click();
  assert.equal(elements.urlDisplay.textContent, base.slice(0, -1));
  elements.ssoModeBtn.click();
  assert.ok(elements.urlDisplay.textContent.endsWith(encodeURIComponent(base.slice(0, -1))));
});

test("share message escapes report text and falls back when rich copy fails", async () => {
  let rich, plain;
  const clipboard = {
    write: async ([item]) => { rich = item; },
    writeText: async text => { plain = text; },
  };
  const write = runInNewContext(popup + "\nwriteReportMessage", {
    document: { addEventListener() {} }, navigator: { clipboard },
    URL, URLSearchParams, Blob, ClipboardItem: class { constructor(data) { return data; } },
  });
  const report = "https://us-east-1.console.aws.amazon.com/costmanagement/home#/cost-explorer?";
  const link = report + "awsUrlPrettier=abc";
  const url = report + "historicalRelativeRange=LAST_6_MONTHS&groupBy=%5B%22%3Cb%3EPod%3C%2Fb%3E%22%5D";
  await write(url, link);
  const html = await rich["text/html"].text();
  assert.ok(html.includes("Rolling dates · By &lt;b&gt;Pod&lt;/b&gt;"));
  assert.ok(html.includes(`href="${link}"`));
  assert.ok(html.indexOf("unfiltered costs") < html.indexOf(link));
  clipboard.write = async () => { throw new Error("Unsupported format"); };
  await write(url, link);
  assert.equal(plain, await rich["text/plain"].text());
  assert.ok(plain.endsWith(link));
});
