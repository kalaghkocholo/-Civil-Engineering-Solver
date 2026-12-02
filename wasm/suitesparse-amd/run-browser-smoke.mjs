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
  await page.goto("http://127.0.0.1:4174/wasm/suitesparse-amd/browser-smoke.html", {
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
    throw new Error("Real AMD browser Worker smoke failed: " + (payloadText ?? "no result"));
  }
  assert.equal(pageErrors.length, 0, pageErrors.join("\n"));
  const payload = JSON.parse(payloadText ?? "{}");
  assert.equal(payload.version, "3.3.4");
  assert.equal(payload.status, "ok");
  assert.equal(payload.dimension, 4);
  assert.deepEqual([...payload.permutation].sort((a, b) => a - b), [0, 1, 2, 3]);
  assert.equal(payload.inversePermutation.length, 4);
  console.log("Real Chromium SuiteSparse AMD 3.3.4 browser Worker smoke passed.");
} finally {
  await browser.close();
}
