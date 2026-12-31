import assert from "node:assert/strict";
import { chromium } from "playwright";

const baseUrl = process.env.BASE_URL ?? "http://127.0.0.1:4173";
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await context.newPage();
const pageErrors = [];
const consoleErrors = [];
const failedRequests = [];
const badResponses = [];
const checks = [];

page.on("pageerror", error => pageErrors.push(error.message));
page.on("console", message => {
  if (message.type() === "error") consoleErrors.push(message.text());
});
page.on("requestfailed", request => failedRequests.push(
  `${request.method()} ${request.url()} :: ${request.failure()?.errorText ?? "unknown"}`
));
page.on("response", response => {
  if (response.status() >= 400) badResponses.push(`${response.status()} ${response.url()}`);
});

async function expectHeading(name) {
  await page.getByRole("heading", { name, exact: true }).waitFor({ state: "visible", timeout: 20000 });
  checks.push(`workspace:${name}`);
}

async function backToTruss(buttonName) {
  await page.getByRole("button", { name: new RegExp(buttonName, "i") }).click();
  await expectHeading("Model & Analysis");
}

async function assertCapabilityOptIn() {
  const gate = page.locator(".solver-capability-gate");
  await gate.waitFor({ state: "visible" });
  const acknowledgement = gate.getByRole("checkbox");
  await acknowledgement.waitFor();
  const solveButton = page.locator("button.solve-button");
  assert.equal(await solveButton.isDisabled(), true, "Experimental solve button must be disabled before acknowledgement");
  await acknowledgement.check();
  assert.equal(await solveButton.isEnabled(), true, "Experimental solve button should enable after acknowledgement");
  await acknowledgement.uncheck();
  assert.equal(await solveButton.isDisabled(), true, "Unchecking acknowledgement must disable experimental solve");
  checks.push("capability-gate:explicit-opt-in");
}

async function assertNoHorizontalOverflow(label) {
  const dimensions = await page.evaluate(() => {
    const viewport = document.documentElement.clientWidth;
    const offenders = [...document.querySelectorAll("body *")]
      .map(element => {
        const rect = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        return {
          tag: element.tagName.toLowerCase(),
          id: element.id,
          className: typeof element.className === "string" ? element.className : "",
          right: Math.round(rect.right),
          width: Math.round(rect.width),
          scrollWidth: element.scrollWidth,
          clientWidth: element.clientWidth,
          overflowX: style.overflowX,
          text: (element.textContent ?? "").trim().slice(0, 80)
        };
      })
      .filter(item => item.width > 0 && item.right > viewport + 1)
      .sort((a, b) => b.right - a.right)
      .slice(0, 12);
    return {
      viewport,
      document: document.documentElement.scrollWidth,
      body: document.body.scrollWidth,
      offenders
    };
  });
  assert.ok(
    Math.max(dimensions.document, dimensions.body) <= dimensions.viewport + 1,
    `${label} horizontal overflow: ${JSON.stringify(dimensions)}`
  );
  checks.push(`mobile-layout:${label}`);
}

let screenshot = false;
try {
  const response = await page.goto(baseUrl, { waitUntil: "networkidle", timeout: 90000 });
  assert.equal(response?.status(), 200, "Production preview entry point must return HTTP 200");
  await expectHeading("Model & Analysis");

  await page.getByLabel("Project name", { exact: true }).fill("Civil E2E persistence smoke");
  await page.getByRole("button", { name: /^Save$/ }).click();
  await page.getByText("Project saved in this browser's IndexedDB.", { exact: true }).waitFor();
  await page.reload({ waitUntil: "networkidle" });
  const savedProjects = await page.locator('select[aria-label="Open saved truss project"] option').allTextContents();
  assert.ok(savedProjects.includes("Civil E2E persistence smoke"), "Saved project was not restored after reload");
  checks.push("storage:indexeddb-save-reload");

  const trussGate = page.locator(".solver-capability-gate");
  await trussGate.getByRole("checkbox").check();
  await page.locator("button.solve-button").click();
  await page.getByText("Truss analysis completed, result validation passed, and execution provenance was appended to the local Analysis Dossier.", { exact: true }).waitFor();
  await page.getByRole("button", { name: /Print \/ Save PDF/ }).waitFor();
  await page.emulateMedia({ media: "print" });
  await page.getByText("Execution identity and qualification", { exact: true }).waitFor({ state: "visible" });
  await page.getByText("NOT production-qualified", { exact: false }).waitFor({ state: "visible" });
  await page.emulateMedia({ media: "screen" });
  checks.push("truss-standalone:execution-provenance-printable");

  await page.getByRole("button", { name: /ورود مسئله آزاد/ }).click();
  await page.getByRole("heading", { name: "ساخت و بازبینی Draft مهندسی" }).waitFor();
  await page.getByLabel("شرح مسئله", { exact: true }).fill(
    "node A: (0 m, 0 m)\nnode B: (2 m, 0 m)\nmember AB: A-B, E=200 GPa, A=100 mm2, nu=0.3\nfixed A\nload B: (0 N, -10 kN)"
  );
  await page.getByRole("button", { name: "استخراج و ساخت Draft" }).click();
  await page.getByRole("button", { name: "تأیید صریح همه تغییرات Draft" }).click();
  await page.getByText("تحلیل اجرا نشد", { exact: true }).waitFor();
  await page.getByRole("button", { name: "چاپ گزارش تصمیم مهندسی / ذخیره PDF" }).waitFor();
  await page.getByText("Run ID: not executed", { exact: false }).waitFor({ state: "attached" });
  await page.emulateMedia({ media: "print" });
  await page.getByText("Run ID: not executed", { exact: false }).waitFor({ state: "visible" });
  await page.emulateMedia({ media: "screen" });
  checks.push("engineering-text-workflow:printable-blocked-decision-report-provenance");
  await page.getByRole("button", { name: "بازگشت", exact: true }).click();
  await expectHeading("Model & Analysis");

  await page.getByRole("button", { name: /2D CST FEM/ }).click();
  await expectHeading("2D Plane-Stress Model");
  await assertCapabilityOptIn();
  await backToTruss("Truss workspace");

  await page.getByRole("button", { name: /2D Q4 FEM/ }).click();
  await expectHeading("2D Plane-Stress · Q4");
  await assertCapabilityOptIn();
  await page.getByRole("button", { name: /2D Continuum/ }).click();
  await expectHeading("2D Plane-Stress Model");
  await page.getByRole("button", { name: /Truss workspace/ }).click();
  await expectHeading("Model & Analysis");

  await page.getByRole("button", { name: /2D Q8 FEM/ }).click();
  await expectHeading("Quadratic continuum analysis");
  await assertCapabilityOptIn();
  await page.getByRole("button", { name: /Back to workspaces/ }).click();
  await expectHeading("2D Plane-Stress · Q4");
  await page.getByRole("button", { name: /2D Continuum/ }).click();
  await expectHeading("2D Plane-Stress Model");
  await page.getByRole("button", { name: /Truss workspace/ }).click();
  await expectHeading("Model & Analysis");

  await page.getByRole("button", { name: /S235 DIC Benchmark/ }).click();
  await expectHeading("تحلیل نمونه فولاد S235");
  await page.getByRole("heading", { name: /مرجع نتایج ثبت‌شده S235/ }).waitFor();
  checks.push("workspace:S235-reference-panel");
  await page.getByRole("button", { name: "بازگشت" }).click();
  await expectHeading("Quadratic continuum analysis");
  await page.getByRole("button", { name: /Back to workspaces/ }).click();
  await expectHeading("2D Plane-Stress · Q4");
  await page.getByRole("button", { name: /2D Continuum/ }).click();
  await expectHeading("2D Plane-Stress Model");
  await page.getByRole("button", { name: /Truss workspace/ }).click();
  await expectHeading("Model & Analysis");

  await page.getByRole("button", { name: /Integral calculator/ }).click();
  await expectHeading("Integral calculator");
  await page.getByLabel("Integrand", { exact: true }).fill("x^2");
  await page.getByRole("button", { name: /CALCULATE INTEGRAL/ }).click();
  await page.getByText("0.3333333333", { exact: true }).waitFor();
  checks.push("integral:gauss-legendre-calculation");
  await page.getByRole("button", { name: /Back to workspaces/ }).click();
  await expectHeading("Model & Analysis");

  await page.setViewportSize({ width: 390, height: 844 });
  await assertNoHorizontalOverflow("truss");
  await page.getByRole("button", { name: /2D CST FEM/ }).click();
  await expectHeading("2D Plane-Stress Model");
  await assertNoHorizontalOverflow("CST");
  await backToTruss("Truss workspace");
  await page.getByRole("button", { name: /2D Q4 FEM/ }).click();
  await expectHeading("2D Plane-Stress · Q4");
  await assertNoHorizontalOverflow("Q4");
  await page.getByRole("button", { name: /2D Continuum/ }).click();
  await page.getByRole("button", { name: /Truss workspace/ }).click();
  await expectHeading("Model & Analysis");

  assert.deepEqual(pageErrors, [], "Uncaught browser exceptions were observed");
  assert.deepEqual(consoleErrors, [], "Browser console errors were observed");
  assert.deepEqual(failedRequests, [], "Failed browser requests were observed");
  assert.deepEqual(badResponses, [], "HTTP error responses were observed");

  const evidence = {
    baseUrl,
    checkedAt: new Date().toISOString(),
    httpStatus: response?.status(),
    checks,
    mobileViewport: { width: 390, height: 844 },
    pageErrors,
    consoleErrors,
    failedRequests,
    badResponses
  };
  await (await import("node:fs/promises")).writeFile(
    "product-browser-e2e.json",
    JSON.stringify(evidence, null, 2)
  );
  console.log(JSON.stringify(evidence, null, 2));
} catch (error) {
  console.error(error);
  console.error("Visible page text:", (await page.locator("body").innerText().catch(() => "")).slice(-4000));
  console.error("Browser errors:", pageErrors);
  console.error("Console errors:", consoleErrors);
  console.error("Failed requests:", failedRequests);
  console.error("Bad responses:", badResponses);
  process.exitCode = 1;
} finally {
  await page.screenshot({ path: "product-browser-e2e.png", fullPage: true })
    .then(() => { screenshot = true; }).catch(() => {});
  if (!screenshot) console.warn("Browser screenshot could not be captured");
  await browser.close();
}
