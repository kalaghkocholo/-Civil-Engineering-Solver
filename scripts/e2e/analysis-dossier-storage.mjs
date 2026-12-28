import assert from "node:assert/strict";
import { chromium } from "playwright";

const url = process.env.ANALYSIS_DOSSIER_TEST_URL
  ?? "http://127.0.0.1:4175/scripts/e2e/analysis-dossier-storage.html";
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const response = await page.goto(url, { waitUntil: "networkidle", timeout: 60000 });
  assert.equal(response?.status(), 200, "The Analysis Dossier storage harness must load.");
  await page.waitForFunction(() => {
    const status = document.querySelector("#result")?.getAttribute("data-status");
    return status === "success" || status === "error";
  }, { timeout: 30000 });
  let result = await page.locator("#result").innerText();
  assert.equal(await page.locator("#result").getAttribute("data-status"), "success", result);
  await page.reload({ waitUntil: "networkidle" });
  await page.evaluate(() => { history.replaceState(null, "", "?verify=1"); });
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForFunction(() => {
    const status = document.querySelector("#result")?.getAttribute("data-status");
    return status === "success" || status === "error";
  }, { timeout: 30000 });
  result = await page.locator("#result").innerText();
  assert.equal(await page.locator("#result").getAttribute("data-status"), "success", result);
  assert.deepEqual(errors, [], "The Analysis Dossier storage harness raised browser exceptions.");
  console.log(result);
} finally {
  await browser.close();
}
