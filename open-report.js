async function openSharedReport() {
  const hash = location.hash;
  if (location.pathname !== "/costmanagement/home" || !hash.startsWith(compressedPrefix)) return;
  if (document.readyState === "loading") {
    await new Promise(resolve => document.addEventListener("DOMContentLoaded", resolve, { once: true }));
  }
  if (!document.querySelector('meta[name="awsc-session-data"]')) return;

  try {
    const report = await expandReport(hash);
    if (location.hash === hash || location.hash === "#/cost-explorer") {
      location.replace(report);
    } else if (location.hash.startsWith(reportPrefix) && location.hash !== report) {
      alert("The report changed before shared filters could load. Check the filters before using these costs.");
    }
  } catch {
    alert("AWS URL Prettier couldn't read this report. Ask the sender for the full Cost Explorer URL.");
  }
}

window.addEventListener("hashchange", openSharedReport);
openSharedReport();
