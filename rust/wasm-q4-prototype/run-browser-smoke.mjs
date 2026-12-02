import assert from "node:assert/strict";
import { chromium } from "playwright";

const browser = await chromium.launch({
  headless: true,
  args: ["--no-sandbox", "--disable-dev-shm-usage"]
});
try {
  const page = await browser.newPage();
  const pageErrors = [];
  page.on("pageerror", error => pageErrors.push(error.message));
  page.on("console", message => {
    if (message.type() === "error") pageErrors.push(message.text());
  });
  await page.goto("http://127.0.0.1:4173/rust/wasm-q4-prototype/browser-smoke.html", {
    waitUntil: "domcontentloaded"
  });
  await page.waitForFunction(
    () => document.body.dataset.status === "passed" || document.body.dataset.status === "failed",
    null,
    { timeout: 30_000 }
  );
  const status = await page.locator("body").getAttribute("data-status");
  const payloadText = await page.locator("#result").textContent();
  if (status !== "passed") {
    throw new Error("Real browser Worker smoke failed: " + (payloadText ?? "no result"));
  }
  assert.equal(pageErrors.length, 0, pageErrors.join("\n"));
  const envelope = JSON.parse(payloadText ?? "{}");
  assert.equal(envelope.status, "completed");
  assert.equal(envelope.requestId, "browser-worker-q4-smoke");
  assert.equal(envelope.results.displacements.length, 4);
  assert.equal(envelope.results.stresses.length, 4);
  assert.equal(envelope.results.elementResults[0].integrationPoints.length, 4);
  console.log("Real Chromium browser Worker WASM Q4 contract-v1 smoke passed.");
} finally {
  await browser.close();
}
