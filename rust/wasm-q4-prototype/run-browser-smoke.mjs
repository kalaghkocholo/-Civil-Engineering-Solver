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
  const envelopes = JSON.parse(payloadText ?? "{}");
  assert.equal(envelopes.planeStress.status, "completed");
  assert.equal(envelopes.planeStress.results.elementFormulation, "standard");
  assert.equal(envelopes.planeStress.requestId, "browser-worker-q4-smoke");
  assert.equal(envelopes.planeStress.results.displacements.length, 4);
  assert.equal(envelopes.planeStress.results.stresses.length, 4);
  assert.equal(envelopes.planeStress.results.elementResults[0].integrationPoints.length, 4);
  assert.equal(envelopes.planeStrain.status, "completed");
  assert.equal(envelopes.planeStrain.results.elementFormulation, "bbar");
  assert.equal(envelopes.planeStrain.requestId, "browser-worker-q4-plane-strain-smoke");
  assert.notEqual(envelopes.planeStrain.results.stresses[0].components.zz, 0);
  assert.equal(envelopes.planeStrain.results.strains[0].components.zz, 0);
  console.log("Real Chromium browser Worker plane-stress and plane-strain B-bar Q4 smokes passed.");
} finally {
  await browser.close();
}
