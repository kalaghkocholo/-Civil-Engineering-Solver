import assert from "node:assert/strict";
import { chromium } from "playwright";

const url = process.env.STORAGE_V2_TEST_URL
  ?? "http://127.0.0.1:4175/scripts/e2e/storage-v2-transaction.html";
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const response = await page.goto(url, { waitUntil: "networkidle", timeout: 60000 });
  assert.equal(response?.status(), 200, "The v2 storage transaction harness must load.");
  await page.waitForFunction(() => {
    const status = document.querySelector("#result")?.getAttribute("data-status");
    return status === "success" || status === "error";
  }, { timeout: 30000 });
  const result = await page.locator("#result").innerText();
  assert.equal(await page.locator("#result").getAttribute("data-status"), "success", result);
  assert.deepEqual(errors, [], "The v2 storage transaction harness raised browser exceptions.");
  console.log(result);
} finally {
  await browser.close();
}
