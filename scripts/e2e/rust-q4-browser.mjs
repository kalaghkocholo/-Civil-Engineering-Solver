import assert from "node:assert/strict";
import { chromium } from "playwright";

const baseUrl = process.env.BASE_URL ?? "http://127.0.0.1:4173";
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
const pageErrors = [];
const requestFailures = [];
const wasmRequests = [];
const wasmStatuses = [];

page.on("pageerror", error => pageErrors.push(error.message));
page.on("requestfailed", request => requestFailures.push(
  `${request.url()} :: ${request.failure()?.errorText ?? "unknown"}`
));
page.on("request", request => {
  if (request.url().includes(".wasm")) wasmRequests.push(request.url());
});
page.on("response", response => {
  if (response.url().includes(".wasm")) wasmStatuses.push(response.status());
});

function reportNumber(report, label) {
  const match = report.match(new RegExp(label + ":\\s*([0-9.eE+-]+)", "i"));
  assert.ok(match, `Missing report value: ${label}`);
  const value = Number(match[1]);
  assert.ok(Number.isFinite(value), `Non-finite report value: ${label}`);
  return value;
}

async function solveCurrentEngine() {
  const solveButton = page.locator("button.solve-button");
  await solveButton.waitFor();
  await solveButton.click();
  await page.waitForFunction(() => {
    const button = document.querySelector("button.solve-button");
    return button !== null && !button.disabled && !button.textContent?.includes("SOLVING");
  }, undefined, { timeout: 120000 });

  const notice = (await page.locator(".notice").allTextContents()).join(" ");
  const error = (await page.locator(".error").allTextContents()).join(" ");
  assert.equal(error, "", `Workspace reported a solve error: ${error}`);
  assert.match(notice, /completed in the background worker/i);

  const report = await page.locator(".engineering-print-report").textContent();
  assert.ok(report, "Engineering report was not rendered");
  const gaussHeading = page.getByRole("heading", { name: "Gauss-point stress and strain" });
  const gaussPanel = gaussHeading.locator("xpath=../../..");
  const stressValues = await gaussPanel.locator(
    ".continuum-result-table > .result-row > span:last-child"
  ).allTextContents();
  const gaussVonMisesMPa = stressValues.map(value => {
    const match = value.match(/[+-]?(?:\\d+\\.?\\d*|\\.\\d+)(?:[eE][+-]?\\d+)?/);
    return match ? Number(match[0]) : Number.NaN;
  });
  console.log("Gauss-point von Mises raw cells:", JSON.stringify(stressValues));
  assert.equal(gaussVonMisesMPa.length, 4, "Expected four Q4 Gauss-point stress rows");
  assert.ok(gaussVonMisesMPa.every(Number.isFinite),
    `Gauss-point stresses must be finite; raw cells: ${JSON.stringify(stressValues)}`);

  return {
    notice,
    report,
    maximumDisplacementMm: reportNumber(report, "Maximum displacement"),
    gaussVonMisesMPa
  };
}

let screenshotWritten = false;
try {
  const response = await page.goto(baseUrl, { waitUntil: "networkidle", timeout: 90000 });
  assert.equal(response?.status(), 200, "Application entry point did not return HTTP 200");

  await page.getByRole("button", { name: /2D Q4 FEM/ }).click();
  const engineSelect = page.locator('select[aria-label="Q4 solver engine"]');
  await engineSelect.waitFor();

  assert.equal(await engineSelect.inputValue(), "typescript-fem-continuum");
  const typescript = await solveCurrentEngine();
  assert.ok(typescript.report.includes("Solver: dense direct elimination"));

  await engineSelect.selectOption("rust-faer-q4");
  const rust = await solveCurrentEngine();
  assert.ok(rust.notice.includes("Experimental Rust/WASM Q4 sparse LLT"));
  assert.ok(rust.report.includes("Solver: experimental Rust/WASM faer sparse LLT"));

  assert.ok(wasmRequests.length > 0, "Rust WASM binary was not requested by the browser Worker");
  assert.ok(wasmStatuses.length > 0 && wasmStatuses.every(status => status === 200),
    `Rust WASM asset response was not successful: ${wasmStatuses.join(", ")}`);

  const displacementRelativeDifference =
    Math.abs(typescript.maximumDisplacementMm - rust.maximumDisplacementMm)
    / Math.max(Math.abs(typescript.maximumDisplacementMm), 1e-30);
  const stressRelativeDifference = Math.max(...rust.gaussVonMisesMPa.map((value, index) =>
    Math.abs(value - typescript.gaussVonMisesMPa[index])
      / Math.max(Math.abs(typescript.gaussVonMisesMPa[index]), 1e-30)
  ));

  assert.ok(typescript.maximumDisplacementMm > 0 && rust.maximumDisplacementMm > 0,
    "The baseline model must produce non-zero displacement");
  assert.ok(displacementRelativeDifference <= 0.02,
    `Displacement parity exceeded 2%: ${displacementRelativeDifference}`);
  assert.ok(stressRelativeDifference <= 5e-3,
    `Displayed Gauss-point stress parity exceeded 0.5%: ${stressRelativeDifference}`);
  assert.deepEqual(pageErrors, [], "Browser runtime raised an uncaught error");
  assert.deepEqual(requestFailures, [], "Browser had failed network requests");

  console.log(JSON.stringify({
    httpStatus: response?.status(),
    typescript: {
      engine: "typescript-fem-continuum",
      maximumDisplacementMm: typescript.maximumDisplacementMm,
      gaussVonMisesMPa: typescript.gaussVonMisesMPa
    },
    rust: {
      engine: "rust-faer-q4",
      maximumDisplacementMm: rust.maximumDisplacementMm,
      gaussVonMisesMPa: rust.gaussVonMisesMPa,
      notice: rust.notice
    },
    parity: { displacementRelativeDifference, stressRelativeDifference },
    wasm: { requests: wasmRequests, statuses: wasmStatuses },
    pageErrors,
    requestFailures
  }, null, 2));
} catch (error) {
  console.error(error);
  console.error("Visible page text:", (await page.locator("body").innerText().catch(() => "")).slice(-3000));
  console.error("Browser errors:", pageErrors);
  console.error("Network failures:", requestFailures);
  process.exitCode = 1;
} finally {
  await page.screenshot({ path: "rust-q4-browser-e2e.png", fullPage: true })
    .then(() => { screenshotWritten = true; }).catch(() => {});
  if (!screenshotWritten) console.warn("Browser screenshot could not be captured");
  await browser.close();
}
