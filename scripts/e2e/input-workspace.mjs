import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";

const baseUrlValue = new URL(process.env.BASE_URL ?? "http://127.0.0.1:4174");
baseUrlValue.searchParams.set("inputStorageTrace", "1");
const baseUrl = baseUrlValue.toString();
const browserName = process.env.PLAYWRIGHT_BROWSER === "webkit" ? "webkit" : "chromium";
const browserType = browserName === "webkit" ? webkit : chromium;
const browser = await browserType.launch({ headless: true });
const suiteWatchdog = setTimeout(() => {
  console.error("INPUT_E2E_WATCHDOG: suite exceeded 7 minutes; force-exiting to prevent a hung CI job.");
  process.exit(124);
}, 7 * 60 * 1000);
async function createTestContext(options) {
  const testContext = await browser.newContext(options);
  // Apply the same finite timeout to every isolated browser context. The
  // workspace suite creates several contexts for stale-tab, v2, and
  // page-hide/return scenarios; leaving any one unbounded can stall CI.
  testContext.setDefaultTimeout(15000);
  testContext.setDefaultNavigationTimeout(90000);
  return testContext;
}

const context = await createTestContext({ viewport: { width: 1440, height: 1000 } });
const page = await context.newPage();
const pageErrors = [];
const consoleErrors = [];
const storageTraceMessages = [];
const autosaveTraceMessages = [];
const freehandGeometryMessages = [];
const failedRequests = [];
const checks = [];
const skipped = [];

let diagnosticPage = page;

function observePage(target, label) {
  target.on("pageerror", error => pageErrors.push(label + ": " + error.message));
  target.on("console", message => {
    const text = message.text();
    if (text.includes("[civil-input-storage-trace]")) storageTraceMessages.push(label + ": " + text);
    if (text.includes("[civil-input-autosave-trace]")) autosaveTraceMessages.push(label + ": " + text);
    if (text.includes("FREEHAND_STROKE_GEOMETRY")) freehandGeometryMessages.push(label + ": " + text);
    if (message.type() === "error") consoleErrors.push(label + ": " + text);
  });
  target.on("requestfailed", request => failedRequests.push(
    label + ": " + request.method() + " " + request.url() + " :: " + (request.failure()?.errorText ?? "unknown")
  ));
}

observePage(page, "main");

async function openInputWorkspace() {
  await page.getByRole("button", { name: /ورود مسئله آزاد/ }).click();
  await page.getByRole("heading", { name: "صورت مسئله را آزادانه وارد کنید", exact: true })
    .waitFor({ state: "visible", timeout: 20000 });
  await page.locator("svg.input-canvas").waitFor({ state: "visible" });
}

async function addCanvasText(text, x, y = 150) {
  await page.getByRole("button", { name: "متن", exact: true }).click();
  await page.locator("svg.input-canvas").click({ position: { x, y } });
  const input = page.getByLabel("متن، مقدار یا فرمول موردنظر", { exact: true });
  await input.fill(text);
  await page.getByRole("button", { name: /درج در صفحه/ }).click();
  const rendered = page.locator("svg.input-canvas text").filter({ hasText: text }).last();
  await rendered.waitFor({ state: "attached" });
  return rendered;
}

async function waitForLocalSave() {
  const status = page.locator(".input-save-state");
  await status.waitFor({ state: "visible", timeout: 10000 });

  // The UI can briefly retain the previous "saved" label while React is
  // scheduling the next debounce. Compare the live editor revision to the
  // revision acknowledged by IndexedDB instead of trusting the label alone.
  await page.waitForFunction(() => {
    const element = document.querySelector(".input-save-state");
    if (!element) return false;
    if (element.classList.contains("error")) return true;
    const currentRevision = element.getAttribute("data-revision-id");
    const storedRevision = element.getAttribute("data-stored-revision-id");
    return Boolean(currentRevision && currentRevision === storedRevision);
  }, undefined, { timeout: 20000 });

  const className = await status.getAttribute("class");
  if (className?.includes("error")) {
    const detail = await status.getAttribute("title");
    const currentRevision = await status.getAttribute("data-revision-id");
    const storedRevision = await status.getAttribute("data-stored-revision-id");
    throw new Error(`Local save failed; state=${className}; currentRevision=${currentRevision}; storedRevision=${storedRevision}; detail=${detail || "not provided"}`);
  }
}

async function inspectImageBlobAtStage(stage) {
  const result = await page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("civil-input-workspaces", 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const records = await new Promise((resolve, reject) => {
      const transaction = db.transaction("assets", "readonly");
      const request = transaction.objectStore("assets").getAll();
      request.onsuccess = () => { /* Wait for transaction completion before closing. */ };
      request.onerror = () => reject(request.error);
      transaction.oncomplete = () => resolve(request.result);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
    db.close();

    const renderMode = document.querySelector("svg.input-canvas image")?.getAttribute("data-image-render-mode") ?? null;
    const asset = records.find(record => record.fileName === "نقشه-سازه.png");
    if (!asset) return { found: false, renderMode };

    try {
      let bytes;
      let payloadKind;
      if (asset.storage === "opfs") {
        if (typeof navigator.storage?.getDirectory !== "function") {
          throw new Error("OPFS is unavailable for an asset marked as OPFS-backed");
        }
        const root = await navigator.storage.getDirectory();
        const directory = await root.getDirectoryHandle("civil-input-assets");
        const file = await (await directory.getFileHandle(encodeURIComponent(asset.id))).getFile();
        bytes = new Uint8Array(await file.arrayBuffer());
        payloadKind = "opfs-file";
      } else if (asset.bytes instanceof ArrayBuffer) {
        bytes = new Uint8Array(asset.bytes);
        payloadKind = "indexeddb-arraybuffer";
      } else if (asset.blob instanceof Blob) {
        bytes = new Uint8Array(await asset.blob.arrayBuffer());
        payloadKind = "legacy-indexeddb-blob";
      } else {
        throw new Error("The IndexedDB asset record contains no supported binary payload");
      }

      const expectedSize = Number.isSafeInteger(asset.sizeBytes) ? asset.sizeBytes : null;
      const sizeMatches = expectedSize === null || expectedSize === bytes.byteLength;
      let digestMatches = null;
      if (typeof asset.sha256 === "string" && crypto?.subtle?.digest) {
        const digest = await crypto.subtle.digest("SHA-256", bytes);
        const actualDigest = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
        digestMatches = actualDigest === asset.sha256.toLowerCase();
      }
      return {
        found: true,
        storage: asset.storage ?? "indexeddb",
        payloadKind,
        payloadReadable: true,
        expectedSize,
        byteLength: bytes.byteLength,
        sizeMatches,
        digestMatches,
        renderMode,
      };
    } catch (error) {
      return {
        found: true,
        storage: asset.storage ?? "indexeddb",
        payloadReadable: false,
        readError: `${error?.name ?? "Error"}:${error?.message ?? String(error)}`,
        renderMode,
      };
    }
  });

  console.log("APP_BLOB_CHECKPOINT", JSON.stringify({ stage, ...result }));
  assert.ok(result.found, `Original image asset must exist at ${stage}`);
  assert.equal(result.payloadReadable, true, `Original image bytes must be readable from their declared storage at ${stage}: ${JSON.stringify(result)}`);
  assert.equal(result.sizeMatches, true, `Original image byte length must match storage metadata at ${stage}`);
  assert.notEqual(result.digestMatches, false, `Original image SHA-256 must match at ${stage}`);
  assert.ok(
    result.expectedSize === null || result.expectedSize >= 512 * 1024 || result.storage !== "opfs",
    `Small attachments must avoid OPFS setup and remain in IndexedDB at ${stage}`,
  );
}

async function assertNoHorizontalOverflow(label) {
  const dimensions = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    document: document.documentElement.scrollWidth,
    body: document.body.scrollWidth
  }));
  assert.ok(
    Math.max(dimensions.document, dimensions.body) <= dimensions.viewport + 1,
    `${label} horizontal overflow: ${JSON.stringify(dimensions)}`
  );
  checks.push(`mobile-layout:${label}`);
}

let screenshot = false;
try {
  const response = await page.goto(baseUrl, { waitUntil: "networkidle", timeout: 90000 });
  assert.equal(response?.status(), 200, "Production preview must return HTTP 200");
  // A failed IndexedDB read must not create and autosave a blank replacement workspace.
  const recoveryPage = await context.newPage();
  await recoveryPage.addInitScript(() => {
    let openAttempts = 0;
    Object.defineProperty(window, "__civilInputDbOpenAttempts", { get: () => openAttempts });
    const indexedDbFactory = Object.getPrototypeOf(window.indexedDB);
    Object.defineProperty(indexedDbFactory, "open", {
      configurable: true,
      value: () => {
        openAttempts += 1;
        throw new DOMException("Simulated IndexedDB recovery failure", "UnknownError");
      }
    });
  });
  await recoveryPage.goto(baseUrl, { waitUntil: "networkidle" });
  await recoveryPage.waitForTimeout(500);
  const openAttemptsBeforeInput = await recoveryPage.evaluate(() => window.__civilInputDbOpenAttempts);
  await recoveryPage.getByRole("button", { name: /ورود مسئله آزاد/ }).click();
  await recoveryPage.getByRole("alert").getByText("بازیابی اطلاعات قبلی انجام نشد").waitFor({ state: "visible" });
  await recoveryPage.waitForTimeout(1000);
  assert.equal(await recoveryPage.evaluate(() => window.__civilInputDbOpenAttempts), openAttemptsBeforeInput + 1,
    "A failed workspace read must not trigger a blank workspace autosave");
  await recoveryPage.getByRole("button", { name: "تلاش دوباره", exact: true }).click();
  await recoveryPage.getByRole("alert").getByText("بازیابی اطلاعات قبلی انجام نشد").waitFor({ state: "visible" });
  assert.equal(await recoveryPage.evaluate(() => window.__civilInputDbOpenAttempts), openAttemptsBeforeInput + 2,
    "Retry must perform one new read attempt and remain guarded after failure");
  await recoveryPage.close();
  checks.push("storage:failed-recovery-never-autosaves-blank-workspace");


  // Isolated browser profiles verify schema compatibility without touching the
  // main regression profile or any real user workspace.
  async function seedWorkspace(context, document) {
    const seedPage = await context.newPage();
    await seedPage.goto(baseUrl, { waitUntil: "networkidle" });
    await seedPage.evaluate(async value => {
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open("civil-input-workspaces", 1);
        request.onupgradeneeded = () => {
          const database = request.result;
          if (!database.objectStoreNames.contains("workspaces")) {
            database.createObjectStore("workspaces", { keyPath: "metadata.id" });
          }
          if (!database.objectStoreNames.contains("assets")) {
            const assets = database.createObjectStore("assets", { keyPath: "id" });
            assets.createIndex("workspaceId", "workspaceId", { unique: false });
          }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      let regionImageBlob = null;
      if (value.assets.some(asset => asset.id === "region-photo")) {
        const canvas = document.createElement("canvas");
        canvas.width = 240;
        canvas.height = 120;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Could not create source-region PNG fixture");
        context.fillStyle = "#d6e4ec";
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.fillStyle = "#234b63";
        context.fillRect(24, 18, 192, 84);
        context.fillStyle = "#f4c77b";
        context.fillRect(60, 36, 120, 48);
        regionImageBlob = await new Promise((resolve, reject) => canvas.toBlob(blob =>
          blob ? resolve(blob) : reject(new Error("Could not encode source-region PNG fixture")), "image/png"));
      }
      let regionPdfBlob = null;
      if (value.assets.some(asset => asset.id === "region-pdf")) {
        const stream = content => `<< /Length ${content.length} >>\nstream\n${content}\nendstream`;
        const objects = [
          "<< /Type /Catalog /Pages 2 0 R >>",
          "<< /Type /Pages /Kids [3 0 R 5 0 R] /Count 2 >>",
          "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Resources << >> /Contents 4 0 R >>",
          stream("q 0.93 0.95 0.97 rg 0 0 300 200 re f 0.1 0.25 0.4 rg 30 30 240 140 re f Q"),
          "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /CropBox [20 10 280 190] /Rotate 90 /Resources << >> /Contents 6 0 R >>",
          stream("q 0.95 0.9 0.8 rg 20 10 260 180 re f 0.2 0.3 0.5 RG 2 w 30 20 m 260 170 l S Q")
        ];
        let pdf = "%PDF-1.7\n";
        const offsets = [0];
        for (let index = 0; index < objects.length; index += 1) {
          offsets.push(new TextEncoder().encode(pdf).length);
          pdf += `${index + 1} 0 obj\n${objects[index]}\nendobj\n`;
        }
        const xrefOffset = new TextEncoder().encode(pdf).length;
        pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
        for (const offset of offsets.slice(1)) pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
        pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
        regionPdfBlob = new Blob([pdf], { type: "application/pdf" });
      }
      await new Promise((resolve, reject) => {
        const transaction = db.transaction(["workspaces", "assets"], "readwrite");
        const requestErrors = [];
        const trackRequest = (request, label) => {
          request.addEventListener("error", () => {
            requestErrors.push(`${label}:${request.error?.name ?? "unknown"}:${request.error?.message ?? ""}`);
          });
        };
        trackRequest(transaction.objectStore("workspaces").put(value), "workspace");
        trackRequest(transaction.objectStore("assets").put({
          id: "asset-original",
          workspaceId: value.metadata.id,
          fileName: "original-source.txt",
          mimeType: "text/plain",
          blob: new Blob(["original-source-bytes"], { type: "text/plain" })
        }), "original-blob");
        if (regionImageBlob) {
          trackRequest(transaction.objectStore("assets").put({
            id: "region-photo",
            workspaceId: value.metadata.id,
            fileName: "region-source.png",
            mimeType: "image/png",
            blob: regionImageBlob
          }), "region-image-blob");
        }
        if (regionPdfBlob) {
          trackRequest(transaction.objectStore("assets").put({
            id: "region-pdf",
            workspaceId: value.metadata.id,
            fileName: "source-pages.pdf",
            mimeType: "application/pdf",
            blob: regionPdfBlob
          }), "region-pdf-blob");
        }
        transaction.oncomplete = resolve;
        transaction.onerror = () => reject(new Error(
          `IndexedDB seed transaction error: ${transaction.error?.name ?? "unknown"}; requests=${requestErrors.join(",") || "none"}`
        ));
        transaction.onabort = () => reject(new Error(
          `IndexedDB seed transaction aborted: ${transaction.error?.name ?? "unknown"}; requests=${requestErrors.join(",") || "none"}`
        ));
      });
      db.close();
    }, document);
    await seedPage.close();
  }

  const compatibilityBase = {
    format: "CIVIL_INPUT_WORKSPACE",
    metadata: {
      id: "compatibility-workspace",
      title: "Compatibility fixture",
      createdAt: "2026-12-16T00:00:00.000Z",
      updatedAt: "2026-12-16T00:01:00.000Z"
    },
    revision: { id: "compatibility-revision-v1", number: 1 },
    coordinateSpace: { kind: "logical-canvas", unit: "logical-unit", origin: "top-left" },
    items: [{
      id: "compatibility-text",
      kind: "text",
      sequence: 17,
      createdAt: "2026-12-16T00:00:01.000Z",
      position: { x: 80, y: 100 },
      text: "legacy item remains readable"
    }],
    assets: [{
      id: "asset-original",
      fileName: "original-source.txt",
      mimeType: "text/plain",
      sizeBytes: 21,
      acquisition: "file-picker",
      createdAt: "2026-12-16T00:00:02.000Z"
    }]
  };
  const v1Context = await createTestContext({ viewport: { width: 1440, height: 1000 } });
  let runBlobSeededCompatibility = true;
  try {
    await seedWorkspace(v1Context, { ...compatibilityBase, schemaVersion: 1 });
  } catch (error) {
    const isKnownWebKitBlobFixtureFailure = browserName === "webkit"
      && error instanceof Error
      && /requests=.*original-blob:UnknownError:Error preparing Blob\/File data to be stored/.test(error.message);
    if (!isKnownWebKitBlobFixtureFailure) throw error;
    runBlobSeededCompatibility = false;
    skipped.push("legacy-v1-v2-ui-fixtures:webkit-idb-blob-seed-unsupported-in-playwright");
    console.warn("WEBKIT_LEGACY_BLOB_FIXTURE_SKIPPED", JSON.stringify({
      reason: error.message,
      scope: "Only the isolated Blob-seeded v1/v2 compatibility UI fixtures are skipped.",
      retainedCoverage: "Live WebKit workspace regression and the independent v2 transaction harness remain enabled."
    }));
    await v1Context.close();
  }
  if (runBlobSeededCompatibility) {
  const v1Page = await v1Context.newPage();
  diagnosticPage = v1Page;
  observePage(v1Page, "v1-stale-tab");
  await v1Page.goto(baseUrl, { waitUntil: "networkidle" });
  await v1Page.getByRole("button", { name: /ورود مسئله آزاد/ }).click();
  await v1Page.getByRole("heading", { name: "صورت مسئله را آزادانه وارد کنید", exact: true })
    .waitFor({ state: "visible", timeout: 20000 });
  await v1Page.locator("svg.input-canvas text").filter({ hasText: "legacy item remains readable" }).waitFor();
  await v1Page.getByText("ذخیره‌شده روی دستگاه", { exact: false }).waitFor({ state: "visible", timeout: 15000 });
  const v1AfterOpen = await v1Page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("civil-input-workspaces", 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const result = await new Promise((resolve, reject) => {
      const transaction = db.transaction(["workspaces", "assets"], "readonly");
      const workspaceRequest = transaction.objectStore("workspaces").get("compatibility-workspace");
      const assetRequest = transaction.objectStore("assets").get("asset-original");
      transaction.oncomplete = async () => resolve({
        document: workspaceRequest.result,
        assetText: await assetRequest.result.blob.text()
      });
      transaction.onerror = () => reject(transaction.error);
    });
    db.close();
    return result;
  });
  assert.equal(v1AfterOpen.document.schemaVersion, 1, "Opening a legacy v1 workspace must not trigger migration");
  assert.equal(v1AfterOpen.document.revision.id, "compatibility-revision-v1");
  assert.deepEqual(v1AfterOpen.document.items.map(item => [item.id, item.sequence]), [["compatibility-text", 17]]);
  assert.equal(v1AfterOpen.assetText, "original-source-bytes", "The original stored Blob must survive a v1 open unchanged");
  checks.push("storage:v1-open-preserves-schema-revision-item-order-and-original-blob");

  // Simulate another tab completing v1→v2 migration while this V1 editor
  // remains open. Its later autosave must be rejected rather than downgrading v2.
  const concurrentlyMigrated = {
    ...v1AfterOpen.document,
    schemaVersion: 2,
    revision: {
      id: "compatibility-revision-v2",
      number: 2,
      parentRevisionId: "compatibility-revision-v1"
    },
    zOrder: ["compatibility-text"],
    groups: [],
    groupMemberships: [],
    sourceRegions: [],
    spatialRelationships: [],
    provenance: []
  };
  await v1Page.evaluate(async documentV2 => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("civil-input-workspaces", 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise((resolve, reject) => {
      const transaction = db.transaction("workspaces", "readwrite");
      transaction.objectStore("workspaces").put(documentV2);
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
    db.close();
  }, concurrentlyMigrated);
  await v1Page.getByRole("button", { name: "متن", exact: true }).click();
  await v1Page.locator("svg.input-canvas").click({ position: { x: 180, y: 180 } });
  await v1Page.getByLabel("متن، مقدار یا فرمول موردنظر", { exact: true }).fill("stale tab write must be rejected");
  await v1Page.getByRole("button", { name: /درج در صفحه/ }).click();
  await v1Page.locator(".input-save-state.error").waitFor({ state: "visible", timeout: 15000 });
  await v1Page.getByText(/ساختار پروژه در برگهٔ دیگری تغییر کرده است/).waitFor({ state: "visible" });
  const afterStaleTabSave = await v1Page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("civil-input-workspaces", 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const result = await new Promise((resolve, reject) => {
      const transaction = db.transaction(["workspaces", "assets"], "readonly");
      const workspaceRequest = transaction.objectStore("workspaces").get("compatibility-workspace");
      const assetRequest = transaction.objectStore("assets").get("asset-original");
      transaction.oncomplete = async () => resolve({
        document: workspaceRequest.result,
        assetText: await assetRequest.result.blob.text()
      });
      transaction.onerror = () => reject(transaction.error);
    });
    db.close();
    return result;
  });
  assert.equal(afterStaleTabSave.document.schemaVersion, 2, "A stale v1 tab must not downgrade a migrated v2 document");
  assert.equal(afterStaleTabSave.document.revision.id, "compatibility-revision-v2");
  assert.deepEqual(afterStaleTabSave.document.zOrder, ["compatibility-text"]);
  assert.equal(afterStaleTabSave.assetText, "original-source-bytes");
  checks.push("storage:stale-v1-tab-save-is-rejected-after-cross-tab-v2-migration");
  await v1Context.close();

  const v2Context = await createTestContext({ viewport: { width: 1440, height: 1000 } });
  await v2Context.addInitScript(() => {
    const originalTransaction = IDBDatabase.prototype.transaction;
    IDBDatabase.prototype.transaction = function (...args) {
      const transaction = originalTransaction.apply(this, args);
      const stores = Array.isArray(args[0]) ? args[0] : [args[0]];
      if (window.__failNextWorkspaceWrite === true && args[1] === "readwrite" && stores.includes("workspaces")) {
        window.__failNextWorkspaceWrite = false;
        queueMicrotask(() => { try { transaction.abort(); } catch { /* transaction already completed */ } });
      }
      return transaction;
    };
  });
  const v2Document = {
    ...compatibilityBase,
    items: [
      ...compatibilityBase.items,
      {
        id: "compatibility-text-2",
        kind: "text",
        sequence: 23,
        createdAt: "2026-12-16T00:00:03.000Z",
        position: { x: 180, y: 160 },
        text: "second V2 layer"
      },
      {
        id: "compatibility-text-3",
        kind: "text",
        sequence: 31,
        createdAt: "2026-12-16T00:00:04.000Z",
        position: { x: 280, y: 260 },
        text: "third V2 layer"
      }
    ],
    schemaVersion: 2,
    assets: [
      ...compatibilityBase.assets,
      {
        id: "region-photo",
        fileName: "region-source.png",
        mimeType: "image/png",
        sizeBytes: 500,
        acquisition: "file-picker",
        createdAt: "2026-12-16T00:00:05.000Z",
        pixelSize: { width: 240, height: 120 }
      },
      {
        id: "region-pdf",
        fileName: "source-pages.pdf",
        mimeType: "application/pdf",
        sizeBytes: 1200,
        acquisition: "file-picker",
        createdAt: "2026-12-16T00:00:06.000Z",
        pageCount: 2
      }
    ],
    zOrder: ["compatibility-text", "compatibility-text-2", "compatibility-text-3"],
    groups: [],
    groupMemberships: [],
    sourceRegions: [],
    spatialRelationships: [],
    provenance: []
  };
  await seedWorkspace(v2Context, v2Document);
  const v2Page = await v2Context.newPage();
  diagnosticPage = v2Page;
  await v2Page.goto(baseUrl, { waitUntil: "networkidle" });
  await v2Page.getByRole("button", { name: /ورود مسئله آزاد/ }).click();
  await v2Page.getByText("پروژه با ساختار نسخهٔ ۲ بازیابی شد", { exact: true }).waitFor({ state: "visible" });
  await v2Page.getByText(/ترتیب لایه‌ها، گروه‌بندی اجزا، ناحیه‌های منبع تصویر و واگرد\/ازنو فعال‌اند/).waitFor({ state: "visible" });
  assert.equal(await v2Page.locator("svg.input-canvas").count(), 0,
    "A V2 document must not enter the legacy V1 editing canvas");
  assert.equal(await v2Page.getByRole("button", { name: "متن", exact: true }).count(), 0,
    "V2 documents must not expose legacy V1 editing controls");
  await v2Page.getByRole("button", { name: "واگرد", exact: true }).waitFor({ state: "visible" });
  assert.equal(await v2Page.getByRole("button", { name: "واگرد", exact: true }).isDisabled(), true,
    "Undo must be disabled until a V2 operation succeeds");
  assert.equal(await v2Page.getByRole("button", { name: "ازنو", exact: true }).isDisabled(), true,
    "Redo must be disabled until a V2 operation has been undone");
  await v2Page.getByTestId("v2-layer-row-compatibility-text").waitFor({ state: "visible" });
  await v2Page.getByTestId("v2-layer-row-compatibility-text-2").waitFor({ state: "visible" });
  await v2Page.getByTestId("v2-layer-row-compatibility-text-3").waitFor({ state: "visible" });

  async function readV2Storage() {
    return v2Page.evaluate(async () => {
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open("civil-input-workspaces", 1);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const result = await new Promise((resolve, reject) => {
        const transaction = db.transaction(["workspaces", "assets"], "readonly");
        const workspaceRequest = transaction.objectStore("workspaces").get("compatibility-workspace");
        const assetRequest = transaction.objectStore("assets").get("asset-original");
        transaction.oncomplete = async () => resolve({
          document: workspaceRequest.result,
          assetText: await assetRequest.result.blob.text()
        });
        transaction.onerror = () => reject(transaction.error);
      });
      db.close();
      return result;
    });
  }

  const v2BeforeEdit = await readV2Storage();
  assert.equal(v2BeforeEdit.document.schemaVersion, 2);
  assert.equal(v2BeforeEdit.document.revision.id, "compatibility-revision-v1");
  assert.deepEqual(v2BeforeEdit.document.zOrder, ["compatibility-text", "compatibility-text-2", "compatibility-text-3"]);
  assert.equal(v2BeforeEdit.assetText, "original-source-bytes");
  checks.push("storage:v2-native-load-does-not-migrate-or-rewrite-original-blob");

  await v2Page.getByRole("button", { name: "بردن legacy item remains readable به جلو" }).click();
  await v2Page.locator(".input-save-state.saved").waitFor({ state: "visible", timeout: 15000 });
  await v2Page.waitForFunction(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("civil-input-workspaces", 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const document = await new Promise((resolve, reject) => {
      const transaction = db.transaction("workspaces", "readonly");
      const request = transaction.objectStore("workspaces").get("compatibility-workspace");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    db.close();
    return document?.zOrder?.join(",") === "compatibility-text-2,compatibility-text,compatibility-text-3";
  }, null, { timeout: 15000 });
  const v2AfterEdit = await readV2Storage();
  assert.deepEqual(v2AfterEdit.document.zOrder, ["compatibility-text-2", "compatibility-text", "compatibility-text-3"]);
  assert.equal(v2AfterEdit.document.revision.parentRevisionId, v2BeforeEdit.document.revision.id);
  assert.equal(v2AfterEdit.document.revision.number, v2BeforeEdit.document.revision.number + 1);
  assert.equal(v2AfterEdit.assetText, "original-source-bytes");
  checks.push("v2-ui:layer-order-action-persists-before-editor-commit");

  await v2Page.getByRole("button", { name: "واگرد", exact: true }).click();
  await v2Page.waitForFunction(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("civil-input-workspaces", 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const document = await new Promise((resolve, reject) => {
      const transaction = db.transaction("workspaces", "readonly");
      const request = transaction.objectStore("workspaces").get("compatibility-workspace");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    db.close();
    return document?.zOrder?.join(",") === "compatibility-text,compatibility-text-2,compatibility-text-3";
  }, null, { timeout: 15000 });
  const v2AfterUndo = await readV2Storage();
  assert.equal(v2AfterUndo.document.revision.parentRevisionId, v2AfterEdit.document.revision.id);
  assert.equal(v2AfterUndo.document.revision.number, v2AfterEdit.document.revision.number + 1);
  assert.equal(v2AfterUndo.assetText, "original-source-bytes");
  checks.push("v2-ui:undo-persists-as-new-revision");

  await v2Page.getByRole("button", { name: "ازنو", exact: true }).click();
  await v2Page.waitForFunction(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("civil-input-workspaces", 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const document = await new Promise((resolve, reject) => {
      const transaction = db.transaction("workspaces", "readonly");
      const request = transaction.objectStore("workspaces").get("compatibility-workspace");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    db.close();
    return document?.zOrder?.join(",") === "compatibility-text-2,compatibility-text,compatibility-text-3";
  }, null, { timeout: 15000 });
  const v2AfterRedo = await readV2Storage();
  assert.equal(v2AfterRedo.document.revision.parentRevisionId, v2AfterUndo.document.revision.id);
  assert.equal(v2AfterRedo.document.revision.number, v2AfterUndo.document.revision.number + 1);
  assert.equal(v2AfterRedo.assetText, "original-source-bytes");
  checks.push("v2-ui:redo-persists-as-new-revision");

  await v2Page.reload({ waitUntil: "networkidle" });
  await v2Page.getByRole("button", { name: /ورود مسئله آزاد/ }).click();
  await v2Page.getByText("پروژه با ساختار نسخهٔ ۲ بازیابی شد", { exact: true }).waitFor({ state: "visible" });
  const v2AfterReload = await readV2Storage();
  assert.equal(v2AfterReload.document.revision.id, v2AfterRedo.document.revision.id);
  assert.deepEqual(v2AfterReload.document.zOrder, ["compatibility-text-2", "compatibility-text", "compatibility-text-3"]);
  assert.equal(v2AfterReload.assetText, "original-source-bytes");
  checks.push("v2-ui:reload-recovers-persisted-layer-order-and-history-head");

  // D5: create, rename, extend and remove memberships through the rendered V2 UI.
  const selectV2Item = id => v2Page.getByTestId(`v2-layer-row-${id}`).getByRole("checkbox");
  const v2GroupList = v2Page.getByLabel("فهرست گروه‌ها");
  await selectV2Item("compatibility-text").check();
  await selectV2Item("compatibility-text-2").check();
  await v2Page.getByLabel("نام گروه جدید").fill("Primary set");
  await v2Page.getByRole("button", { name: "ایجاد گروه از انتخاب‌ها" }).click();
  await v2GroupList.getByRole("button", { name: /^Primary set/ }).waitFor({ state: "visible", timeout: 15000 });
  let groupState = await readV2Storage();
  assert.equal(groupState.document.groups.length, 1);
  const primaryGroupId = groupState.document.groups[0].id;
  assert.equal(groupState.document.groups[0].label, "Primary set");
  assert.equal(groupState.document.groupMemberships.length, 2);
  assert.equal(groupState.document.revision.parentRevisionId, v2AfterReload.document.revision.id);
  assert.equal(groupState.assetText, "original-source-bytes");
  checks.push("v2-groups:create-persists-group-and-memberships-as-one-revision");

  await v2Page.getByLabel("نام گروه انتخاب‌شده").fill("Core geometry");
  await v2Page.getByTestId(`v2-group-detail-${primaryGroupId}`).getByRole("button", { name: "تغییر نام", exact: true }).click();
  await v2GroupList.getByRole("button", { name: /^Core geometry/ }).waitFor({ state: "visible", timeout: 15000 });
  groupState = await readV2Storage();
  assert.equal(groupState.document.groups[0].label, "Core geometry");
  checks.push("v2-groups:rename-persists-trimmed-label");

  await selectV2Item("compatibility-text-3").check();
  await v2Page.getByRole("button", { name: "افزودن انتخاب‌ها به گروه" }).click();
  await v2Page.getByText("عضویت‌های این گروه (3)", { exact: true }).waitFor({ state: "visible", timeout: 15000 });
  groupState = await readV2Storage();
  assert.equal(groupState.document.groupMemberships.length, 3);
  assert.equal(groupState.document.groupMemberships.some(membership => membership.itemId === "compatibility-text-3"), true);
  checks.push("v2-groups:add-selected-items-in-one-atomic-operation");

  await v2Page.getByTestId(`v2-group-detail-${primaryGroupId}`)
    .getByRole("button", { name: "حذف third V2 layer از گروه" }).click();
  await v2Page.getByText("عضویت‌های این گروه (2)", { exact: true }).waitFor({ state: "visible", timeout: 15000 });
  const groupAfterRemove = await readV2Storage();
  assert.equal(groupAfterRemove.document.groupMemberships.length, 2);
  assert.equal(groupAfterRemove.document.revision.parentRevisionId, groupState.document.revision.id);
  checks.push("v2-groups:remove-membership-respects-minimum-size");

  await v2Page.getByRole("button", { name: "واگرد", exact: true }).click();
  await v2Page.getByText("عضویت‌های این گروه (3)", { exact: true }).waitFor({ state: "visible", timeout: 15000 });
  const groupAfterUndo = await readV2Storage();
  assert.equal(groupAfterUndo.document.revision.parentRevisionId, groupAfterRemove.document.revision.id);
  await v2Page.getByRole("button", { name: "ازنو", exact: true }).click();
  await v2Page.getByText("عضویت‌های این گروه (2)", { exact: true }).waitFor({ state: "visible", timeout: 15000 });
  const groupAfterRedo = await readV2Storage();
  assert.equal(groupAfterRedo.document.revision.parentRevisionId, groupAfterUndo.document.revision.id);
  assert.equal(groupAfterRedo.assetText, "original-source-bytes");
  checks.push("v2-groups:undo-redo-persist-membership-as-child-revisions");

  // Create and delete a second group. Deleting a group never deletes its canvas items.
  await selectV2Item("compatibility-text").check();
  await selectV2Item("compatibility-text-2").check();
  await v2Page.getByLabel("نام گروه جدید").fill("Temporary group");
  await v2Page.getByRole("button", { name: "ایجاد گروه از انتخاب‌ها" }).click();
  await v2GroupList.getByRole("button", { name: /^Temporary group/ }).waitFor({ state: "visible", timeout: 15000 });
  const beforeGroupDelete = await readV2Storage();
  assert.equal(beforeGroupDelete.document.groups.length, 2);
  v2Page.once("dialog", dialog => dialog.accept());
  await v2Page.getByRole("button", { name: "حذف گروه انتخاب‌شده" }).click();
  await v2Page.getByTestId(`v2-group-${primaryGroupId}`).waitFor({ state: "visible", timeout: 15000 });
  const afterGroupDelete = await readV2Storage();
  assert.equal(afterGroupDelete.document.groups.length, 1);
  assert.equal(afterGroupDelete.document.groups[0].id, primaryGroupId);
  assert.equal(afterGroupDelete.document.items.length, 3);
  assert.equal(afterGroupDelete.assetText, "original-source-bytes");
  checks.push("v2-groups:delete-removes-only-group-and-membership-records");

  await v2Page.reload({ waitUntil: "networkidle" });
  await v2Page.getByRole("button", { name: /ورود مسئله آزاد/ }).click();
  await v2Page.getByText("پروژه با ساختار نسخهٔ ۲ بازیابی شد", { exact: true }).waitFor({ state: "visible" });
  await v2GroupList.getByRole("button", { name: /^Core geometry/ }).waitFor({ state: "visible" });
  const groupsAfterReload = await readV2Storage();
  assert.equal(groupsAfterReload.document.groups.length, 1);
  assert.equal(groupsAfterReload.document.groups[0].label, "Core geometry");
  assert.equal(groupsAfterReload.document.groupMemberships.length, 2);
  assert.equal(groupsAfterReload.assetText, "original-source-bytes");
  checks.push("v2-groups:reload-recovers-group-memberships-and-original-blob");

  // D6-A: draw normalized source polygons over the original image frame.
  const sourceBlobBefore = await v2Page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("civil-input-workspaces", 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const blob = await new Promise((resolve, reject) => {
      const transaction = db.transaction("assets", "readonly");
      const request = transaction.objectStore("assets").get("region-photo");
      request.onsuccess = () => resolve(request.result?.blob ?? null);
      request.onerror = () => reject(request.error);
    });
    db.close();
    if (!blob) throw new Error("Source image Blob fixture is missing");
    return { type: blob.type, size: blob.size, bytes: Array.from(new Uint8Array(await blob.arrayBuffer())) };
  });
  await v2Page.getByLabel("تصویر مرجع", { exact: true }).selectOption("region-photo");
  const sourceCanvas = v2Page.getByTestId("v2-source-region-canvas");
  await sourceCanvas.locator("image").waitFor({ state: "visible" });
  // boundingBox() does not scroll an off-screen element into the viewport.
  // Scroll first so the coordinate-based pointer clicks reach the SVG canvas.
  await sourceCanvas.scrollIntoViewIfNeeded();
  const sourceBounds = await sourceCanvas.boundingBox();
  assert.ok(sourceBounds, "Source image editor must be measurable");
  for (const [x, y] of [[0.12, 0.15], [0.82, 0.16], [0.78, 0.82], [0.16, 0.78]]) {
    await v2Page.mouse.click(sourceBounds.x + sourceBounds.width * x, sourceBounds.y + sourceBounds.height * y);
  }
  const sourceRegionSaveButton = v2Page
    .getByRole("region", { name: "مدیریت ناحیه‌های منبع", exact: true })
    .getByRole("button", { name: "ذخیره ناحیه جدید", exact: true });
  assert.equal(
    await sourceCanvas.locator("[data-source-region-vertex]").count(),
    4,
    "Four pointer clicks must create four source-region vertices before saving",
  );
  assert.equal(await sourceRegionSaveButton.isEnabled(), true, "Source-region save must be enabled after three or more vertices");
  await sourceRegionSaveButton.click();
  let regionState = await readV2Storage();
  assert.equal(regionState.document.sourceRegions.length, 1);
  const sourceRegionId = regionState.document.sourceRegions[0].id;
  assert.equal(regionState.document.sourceRegions[0].assetId, "region-photo");
  assert.deepEqual(regionState.document.sourceRegions[0].sourceFrame,
    { kind: "image-pixels", widthPx: 240, heightPx: 120, origin: "top-left" });
  assert.equal(regionState.document.sourceRegions[0].polygon.length, 4);
  assert.equal(regionState.document.revision.parentRevisionId, groupsAfterReload.document.revision.id);
  await v2Page.getByRole("button", { name: /ناحیه 1 · ویرایش/ }).waitFor({ state: "visible" });
  checks.push("v2-source-regions:create-persists-normalized-image-polygon");

  const regionBeforeEdit = regionState.document.sourceRegions[0].polygon;
  const regionBeforeEditRevisionId = regionState.document.revision.id;
  await v2Page.getByRole("button", { name: /ناحیه 1 · ویرایش/ }).click();
  const firstVertex = sourceCanvas.locator('[data-source-region-vertex="0"]');
  const firstVertexBounds = await firstVertex.boundingBox();
  assert.ok(firstVertexBounds, "Selected region vertices must be editable");
  await v2Page.mouse.move(firstVertexBounds.x + firstVertexBounds.width / 2, firstVertexBounds.y + firstVertexBounds.height / 2);
  await v2Page.mouse.down();
  await v2Page.mouse.move(firstVertexBounds.x + firstVertexBounds.width / 2 + 12, firstVertexBounds.y + firstVertexBounds.height / 2 + 8, { steps: 3 });
  await v2Page.mouse.up();
  await v2Page.getByRole("button", { name: "ذخیره تغییرات ناحیه" }).click();
  regionState = await readV2Storage();
  assert.equal(regionState.document.sourceRegions[0].id, sourceRegionId);
  assert.equal(regionState.document.sourceRegions[0].polygon.length, 4);
  assert.equal(regionState.document.revision.parentRevisionId, regionBeforeEditRevisionId);
  checks.push("v2-source-regions:drag-vertex-updates-same-region-id");

  const regionAfterEdit = regionState.document.sourceRegions[0].polygon;
  await v2Page.getByRole("button", { name: "واگرد", exact: true }).click();
  await v2Page.waitForFunction(async expected => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("civil-input-workspaces", 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const result = await new Promise((resolve, reject) => {
      const transaction = db.transaction("workspaces", "readonly");
      const request = transaction.objectStore("workspaces").get("compatibility-workspace");
      request.onsuccess = () => resolve(request.result?.sourceRegions?.[0]?.polygon);
      request.onerror = () => reject(request.error);
    });
    db.close();
    return JSON.stringify(result) === JSON.stringify(expected);
  }, regionBeforeEdit, { timeout: 15000 });
  await v2Page.getByRole("button", { name: "ازنو", exact: true }).click();
  await v2Page.waitForFunction(async expected => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("civil-input-workspaces", 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const result = await new Promise((resolve, reject) => {
      const transaction = db.transaction("workspaces", "readonly");
      const request = transaction.objectStore("workspaces").get("compatibility-workspace");
      request.onsuccess = () => resolve(request.result?.sourceRegions?.[0]?.polygon);
      request.onerror = () => reject(request.error);
    });
    db.close();
    return JSON.stringify(result) === JSON.stringify(expected);
  }, regionAfterEdit, { timeout: 15000 });
  await v2Page.reload({ waitUntil: "networkidle" });
  await v2Page.getByRole("button", { name: /ورود مسئله آزاد/ }).click();
  await v2Page.getByTestId("v2-source-region-canvas").waitFor({ state: "visible" });
  await v2Page.getByRole("button", { name: /ناحیه 1 · ویرایش/ }).waitFor({ state: "visible" });
  regionState = await readV2Storage();
  assert.deepEqual(regionState.document.sourceRegions[0].polygon, regionAfterEdit);
  const sourceBlobAfter = await v2Page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("civil-input-workspaces", 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const blob = await new Promise((resolve, reject) => {
      const transaction = db.transaction("assets", "readonly");
      const request = transaction.objectStore("assets").get("region-photo");
      request.onsuccess = () => resolve(request.result?.blob ?? null);
      request.onerror = () => reject(request.error);
    });
    db.close();
    if (!blob) throw new Error("Source image Blob disappeared after reload");
    return { type: blob.type, size: blob.size, bytes: Array.from(new Uint8Array(await blob.arrayBuffer())) };
  });
  assert.deepEqual(sourceBlobAfter, sourceBlobBefore, "Creating source regions must never rewrite original image Blob bytes");
  checks.push("v2-source-regions:undo-redo-reload-preserve-polygon-and-original-blob");

  await v2Page.getByRole("button", { name: /ناحیه 1 · ویرایش/ }).click();
  v2Page.once("dialog", dialog => dialog.accept());
  await v2Page.getByRole("button", { name: "حذف ناحیه", exact: true }).click();
  regionState = await readV2Storage();
  assert.equal(regionState.document.sourceRegions.length, 0);
  const sourceBlobAfterDelete = await v2Page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("civil-input-workspaces", 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const blob = await new Promise((resolve, reject) => {
      const transaction = db.transaction("assets", "readonly");
      const request = transaction.objectStore("assets").get("region-photo");
      request.onsuccess = () => resolve(request.result?.blob ?? null);
      request.onerror = () => reject(request.error);
    });
    db.close();
    return blob ? { type: blob.type, size: blob.size, bytes: Array.from(new Uint8Array(await blob.arrayBuffer())) } : null;
  });
  assert.deepEqual(sourceBlobAfterDelete, sourceBlobBefore);
  checks.push("v2-source-regions:delete-removes-metadata-only-and-preserves-original-blob");

  // D6-B: render real local PDF pages, preserve rotation/crop geometry, and
  // persist independent normalized regions for separate pages.
  const pdfBlobBefore = await v2Page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("civil-input-workspaces", 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const blob = await new Promise((resolve, reject) => {
      const transaction = db.transaction("assets", "readonly");
      const request = transaction.objectStore("assets").get("region-pdf");
      request.onsuccess = () => resolve(request.result?.blob ?? null);
      request.onerror = () => reject(request.error);
    });
    db.close();
    if (!blob) throw new Error("PDF source Blob fixture is missing");
    return { type: blob.type, size: blob.size, bytes: Array.from(new Uint8Array(await blob.arrayBuffer())) };
  });
  await v2Page.getByLabel("سند PDF مرجع", { exact: true }).selectOption("region-pdf");
  const pdfCanvas = v2Page.getByTestId("v2-pdf-page-canvas");
  await pdfCanvas.waitFor({ state: "visible", timeout: 30000 });
  await v2Page.waitForFunction(() => {
    const canvas = document.querySelector('[data-testid="v2-pdf-page-canvas"]');
    return canvas instanceof HTMLCanvasElement && canvas.width === 450 && canvas.height === 300
      && canvas.getContext("2d")?.getImageData(5, 5, 1, 1).data[3] > 0;
  }, { timeout: 30000 });
  const firstPdfSize = await pdfCanvas.evaluate(canvas => ({ width: canvas.width, height: canvas.height }));
  assert.ok(firstPdfSize.width > 0 && firstPdfSize.height > 0, "PDF page 1 must render into a canvas");
  checks.push("v2-pdf-source-regions:real-pdf-first-page-renders");

  await v2Page.getByLabel("صفحهٔ PDF", { exact: true }).selectOption("1");
  await v2Page.waitForFunction(() => {
    const canvas = document.querySelector('[data-testid="v2-pdf-page-canvas"]');
    return canvas instanceof HTMLCanvasElement && canvas.width === 270 && canvas.height === 390
      && canvas.getContext("2d")?.getImageData(5, 5, 1, 1).data[3] > 0;
  }, { timeout: 30000 });
  const secondPdfSize = await pdfCanvas.evaluate(canvas => ({ width: canvas.width, height: canvas.height }));
  assert.ok(secondPdfSize.height > secondPdfSize.width && secondPdfSize.width < firstPdfSize.width,
    `Rotated/cropped PDF page should use its effective viewport dimensions: ${JSON.stringify({ firstPdfSize, secondPdfSize })}`);
  const pdfOverlay = v2Page.getByTestId("v2-pdf-region-overlay");
  await pdfOverlay.scrollIntoViewIfNeeded();
  const pdfBounds = await pdfOverlay.boundingBox();
  assert.ok(pdfBounds && pdfBounds.width > 0 && pdfBounds.height > 0,
    `PDF source-region overlay must have a positive screen rectangle: ${JSON.stringify(pdfBounds)}`);
  await v2Page.getByText("در حال بارگذاری و نمایش صفحهٔ PDF…", { exact: true })
    .waitFor({ state: "detached", timeout: 15000 });
  for (const [x, y] of [[0.12, 0.15], [0.82, 0.16], [0.78, 0.82], [0.16, 0.78]]) {
    await v2Page.mouse.click(pdfBounds.x + pdfBounds.width * x, pdfBounds.y + pdfBounds.height * y);
  }
  assert.equal(await pdfOverlay.locator("[data-pdf-region-vertex]").count(), 4,
    "Four PDF region vertices must be registered by the SVG overlay before save");
  await v2Page.getByRole("button", { name: "ذخیره ناحیه جدید" }).last().click();
  let pdfState = await readV2Storage();
  const pdfPageTwoRegion = pdfState.document.sourceRegions.find(region =>
    region.assetId === "region-pdf" && region.sourceFrame.kind === "pdf-visible-page" && region.sourceFrame.pageIndex === 1);
  assert.ok(pdfPageTwoRegion, "Page 2 region must be persisted against the zero-based second page index");
  assert.deepEqual(pdfPageTwoRegion.sourceFrame.visibleBox, { x: 20, y: 10, width: 260, height: 180 });
  assert.equal(pdfPageTwoRegion.sourceFrame.rotationDeg, 90);
  assert.equal(pdfPageTwoRegion.sourceFrame.normalizedAgainst, "visible-box-after-rotation");
  assert.equal(pdfPageTwoRegion.polygon.length, 4);
  checks.push("v2-pdf-source-regions:rotated-cropbox-page-frame-and-region-persist");

  await v2Page.getByLabel("صفحهٔ PDF", { exact: true }).selectOption("0");
  await v2Page.waitForFunction(() => {
    const canvas = document.querySelector('[data-testid="v2-pdf-page-canvas"]');
    return canvas instanceof HTMLCanvasElement && canvas.width > 0 && canvas.height > 0;
  }, { timeout: 30000 });
  await pdfOverlay.scrollIntoViewIfNeeded();
  const pageOneBounds = await pdfOverlay.boundingBox();
  assert.ok(pageOneBounds, "PDF page 1 overlay must remain available");
  for (const [x, y] of [[0.2, 0.2], [0.7, 0.2], [0.7, 0.7], [0.2, 0.7]]) {
    await v2Page.mouse.click(pageOneBounds.x + pageOneBounds.width * x, pageOneBounds.y + pageOneBounds.height * y);
  }
  await v2Page.getByRole("button", { name: "ذخیره ناحیه جدید" }).last().click();
  pdfState = await readV2Storage();
  assert.equal(pdfState.document.sourceRegions.filter(region =>
    region.assetId === "region-pdf" && region.sourceFrame.kind === "pdf-visible-page").length, 2,
  "Two page-specific PDF regions must coexist");
  assert.ok(pdfState.document.sourceRegions.some(region =>
    region.assetId === "region-pdf" && region.sourceFrame.kind === "pdf-visible-page" && region.sourceFrame.pageIndex === 0));
  checks.push("v2-pdf-source-regions:multi-page-regions-remain-page-scoped");

  const pdfRegionsBeforeUndo = pdfState.document.sourceRegions.filter(region => region.assetId === "region-pdf").length;
  await v2Page.getByRole("button", { name: "واگرد", exact: true }).click();
  await v2Page.waitForFunction(async expected => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("civil-input-workspaces", 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const result = await new Promise((resolve, reject) => {
      const transaction = db.transaction("workspaces", "readonly");
      const request = transaction.objectStore("workspaces").get("compatibility-workspace");
      request.onsuccess = () => resolve(request.result?.sourceRegions?.filter(region => region.assetId === "region-pdf").length);
      request.onerror = () => reject(request.error);
    });
    db.close();
    return result === expected;
  }, pdfRegionsBeforeUndo - 1, { timeout: 15000 });
  await v2Page.getByRole("button", { name: "ازنو", exact: true }).click();
  await v2Page.waitForFunction(async expected => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("civil-input-workspaces", 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const result = await new Promise((resolve, reject) => {
      const transaction = db.transaction("workspaces", "readonly");
      const request = transaction.objectStore("workspaces").get("compatibility-workspace");
      request.onsuccess = () => resolve(request.result?.sourceRegions?.filter(region => region.assetId === "region-pdf").length);
      request.onerror = () => reject(request.error);
    });
    db.close();
    return result === expected;
  }, pdfRegionsBeforeUndo, { timeout: 15000 });
  await v2Page.reload({ waitUntil: "networkidle" });
  await v2Page.getByRole("button", { name: /ورود مسئله آزاد/ }).click();
  await v2Page.getByLabel("سند PDF مرجع", { exact: true }).selectOption("region-pdf");
  await v2Page.getByLabel("صفحهٔ PDF", { exact: true }).selectOption("1");
  await v2Page.getByTestId("v2-pdf-page-canvas").waitFor({ state: "visible", timeout: 30000 });
  await v2Page.getByRole("button", { name: /ناحیه 1 · ویرایش/ }).last().waitFor({ state: "visible" });
  const pdfBlobAfter = await v2Page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("civil-input-workspaces", 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const blob = await new Promise((resolve, reject) => {
      const transaction = db.transaction("assets", "readonly");
      const request = transaction.objectStore("assets").get("region-pdf");
      request.onsuccess = () => resolve(request.result?.blob ?? null);
      request.onerror = () => reject(request.error);
    });
    db.close();
    return blob ? { type: blob.type, size: blob.size, bytes: Array.from(new Uint8Array(await blob.arrayBuffer())) } : null;
  });
  assert.deepEqual(pdfBlobAfter, pdfBlobBefore, "PDF source regions must never rewrite original PDF Blob bytes");
  checks.push("v2-pdf-source-regions:undo-redo-reload-and-byte-preservation");

  // Edit a persisted page-specific PDF polygon after reload, then delete only
  // that region. The original PDF Blob must remain byte-for-byte unchanged.
  pdfState = await readV2Storage();
  const pdfRegionBeforeEdit = pdfState.document.sourceRegions.find(region =>
    region.assetId === "region-pdf" && region.sourceFrame.kind === "pdf-visible-page" && region.sourceFrame.pageIndex === 1);
  assert.ok(pdfRegionBeforeEdit, "Reloaded PDF page 2 region must be available for editing");
  const pdfRegionBeforeEditRevisionId = pdfState.document.revision.id;
  const pdfOverlayAfterReload = v2Page.getByTestId("v2-pdf-region-overlay");
  await pdfOverlayAfterReload.scrollIntoViewIfNeeded();
  await v2Page.getByRole("button", { name: /ناحیه 1 · ویرایش/ }).last().click();
  const pdfVertex = pdfOverlayAfterReload.locator('[data-pdf-region-vertex="0"]');
  await pdfVertex.scrollIntoViewIfNeeded();
  const pdfVertexBounds = await pdfVertex.boundingBox();
  assert.ok(pdfVertexBounds, "Persisted PDF polygon vertices must be editable after reload");
  await v2Page.mouse.move(pdfVertexBounds.x + pdfVertexBounds.width / 2, pdfVertexBounds.y + pdfVertexBounds.height / 2);
  await v2Page.mouse.down();
  await v2Page.mouse.move(pdfVertexBounds.x + pdfVertexBounds.width / 2 + 12,
    pdfVertexBounds.y + pdfVertexBounds.height / 2 + 8, { steps: 3 });
  await v2Page.mouse.up();
  await v2Page.getByRole("button", { name: "ذخیره تغییرات ناحیه" }).last().click();
  pdfState = await readV2Storage();
  const pdfRegionAfterEdit = pdfState.document.sourceRegions.find(region => region.id === pdfRegionBeforeEdit.id);
  assert.ok(pdfRegionAfterEdit, "Editing a PDF source region must retain its stable ID");
  assert.notDeepEqual(pdfRegionAfterEdit.polygon, pdfRegionBeforeEdit.polygon,
    "Dragging a PDF source vertex must update the normalized polygon");
  assert.equal(pdfState.document.revision.parentRevisionId, pdfRegionBeforeEditRevisionId,
    "PDF region edit must persist as the next child revision");
  checks.push("v2-pdf-source-regions:reload-edit-drag-preserves-region-id");

  v2Page.once("dialog", dialog => dialog.accept());
  await v2Page.getByRole("button", { name: "حذف ناحیه", exact: true }).last().click();
  pdfState = await readV2Storage();
  assert.equal(pdfState.document.sourceRegions.some(region => region.id === pdfRegionBeforeEdit.id), false,
    "Deleting page 2 source region must remove only the selected metadata record");
  assert.equal(pdfState.document.sourceRegions.filter(region =>
    region.assetId === "region-pdf" && region.sourceFrame.kind === "pdf-visible-page").length, 1,
  "The page 1 PDF source region must remain after deleting page 2 region");
  const pdfBlobAfterDelete = await v2Page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("civil-input-workspaces", 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const blob = await new Promise((resolve, reject) => {
      const transaction = db.transaction("assets", "readonly");
      const request = transaction.objectStore("assets").get("region-pdf");
      request.onsuccess = () => resolve(request.result?.blob ?? null);
      request.onerror = () => reject(request.error);
    });
    db.close();
    return blob ? { type: blob.type, size: blob.size, bytes: Array.from(new Uint8Array(await blob.arrayBuffer())) } : null;
  });
  assert.deepEqual(pdfBlobAfterDelete, pdfBlobBefore, "Deleting a PDF region must preserve the original PDF Blob");
  checks.push("v2-pdf-source-regions:delete-page-region-preserves-other-pages-and-original-blob");

  const afterRegions = await readV2Storage();

  // An aborted WORKSPACES transaction must not commit a group rename or editor history.
  await v2Page.evaluate(() => { window.__failNextWorkspaceWrite = true; });
  await v2Page.getByLabel("نام گروه انتخاب‌شده").fill("Failed rename");
  await v2Page.getByTestId(`v2-group-detail-${primaryGroupId}`).getByRole("button", { name: "تغییر نام", exact: true }).click();
  await v2Page.locator(".input-save-state.error").waitFor({ state: "visible", timeout: 15000 });
  const afterFailedGroupWrite = await readV2Storage();
  assert.equal(afterFailedGroupWrite.document.groups[0].label, "Core geometry");
  assert.equal(afterFailedGroupWrite.document.revision.id, afterRegions.document.revision.id);
  assert.equal(afterFailedGroupWrite.assetText, "original-source-bytes");
  checks.push("v2-groups:aborted-transaction-rolls-back-document-and-preserves-blob");

  // A stale tab must not overwrite an external group revision.
  const externalGroupRevision = {
    ...afterFailedGroupWrite.document,
    revision: {
      id: "compatibility-group-external",
      number: afterFailedGroupWrite.document.revision.number + 1,
      parentRevisionId: afterFailedGroupWrite.document.revision.id
    },
    groups: afterFailedGroupWrite.document.groups.map(group => ({ ...group, label: "External group name" }))
  };
  await v2Page.evaluate(async documentV2 => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("civil-input-workspaces", 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise((resolve, reject) => {
      const transaction = db.transaction("workspaces", "readwrite");
      transaction.objectStore("workspaces").put(documentV2);
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
    db.close();
  }, externalGroupRevision);
  await v2Page.getByLabel("نام گروه انتخاب‌شده").fill("Local stale name");
  await v2Page.getByTestId(`v2-group-detail-${primaryGroupId}`).getByRole("button", { name: "تغییر نام", exact: true }).click();
  await v2Page.getByText(/نسخهٔ ذخیره‌شدهٔ پروژه در برگهٔ دیگری تغییر کرده است/).waitFor({ state: "visible", timeout: 15000 });
  const afterGroupConflict = await readV2Storage();
  assert.equal(afterGroupConflict.document.revision.id, "compatibility-group-external");
  assert.equal(afterGroupConflict.document.groups[0].label, "External group name");
  assert.equal(afterGroupConflict.assetText, "original-source-bytes");
  checks.push("v2-groups:cross-tab-conflict-does-not-overwrite-group-state");
  await v2Context.close();
  }

  // A just-created edit must be committed before leaving, even while the 650 ms
  // autosave debounce is still pending. Reopen in the same isolated profile.
  const backFlushContext = await createTestContext({ viewport: { width: 390, height: 844 } });
  const backFlushPage = await backFlushContext.newPage();
  await backFlushPage.goto(baseUrl, { waitUntil: "networkidle" });
  await backFlushPage.getByRole("button", { name: /ورود مسئله آزاد/ }).click();
  await backFlushPage.getByRole("heading", { name: "صورت مسئله را آزادانه وارد کنید", exact: true })
    .waitFor({ state: "visible", timeout: 20000 });
  await backFlushPage.getByRole("button", { name: "متن", exact: true }).click();
  await backFlushPage.locator("svg.input-canvas").click({ position: { x: 180, y: 180 } });
  await backFlushPage.getByLabel("متن، مقدار یا فرمول موردنظر", { exact: true }).fill("saved before leaving");
  await backFlushPage.getByRole("button", { name: /درج در صفحه/ }).click();
  await backFlushPage.locator("svg.input-canvas text").filter({ hasText: "saved before leaving" }).waitFor({ state: "visible" });
  await backFlushPage.locator(".input-back").click();
  await backFlushPage.getByRole("button", { name: /ورود مسئله آزاد/ }).waitFor({ state: "visible" });
  await backFlushPage.getByRole("button", { name: /ورود مسئله آزاد/ }).click();
  await backFlushPage.locator("svg.input-canvas text").filter({ hasText: "saved before leaving" })
    .waitFor({ state: "visible", timeout: 15000 });
  const backFlushDocument = await backFlushPage.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("civil-input-workspaces", 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const document = await new Promise((resolve, reject) => {
      const transaction = db.transaction("workspaces", "readonly");
      const request = transaction.objectStore("workspaces").getAll();
      request.onsuccess = () => resolve(request.result[0]);
      request.onerror = () => reject(request.error);
    });
    db.close();
    return document;
  });
  assert.ok(backFlushDocument.items.some(item => item.kind === "text" && item.text === "saved before leaving"),
    "Leaving immediately after an edit must flush the debounced edit to IndexedDB");
  checks.push("storage:back-navigation-flushes-pending-debounced-edit");
  await backFlushContext.close();

  await openInputWorkspace();

  const dossierPanel = page.locator(".analysis-dossier-panel");
  await dossierPanel.waitFor({ state: "visible" });
  await dossierPanel.getByText("پرونده ذخیره شد", { exact: true }).waitFor({ state: "visible", timeout: 15000 });
  await dossierPanel.getByText("ثبت نسخهٔ ورودی", { exact: true }).waitFor({ state: "visible" });
  await dossierPanel.getByLabel("سناریوی جدید از نسخهٔ فعلی").fill("تغییر شرایط تکیه‌گاهی");
  await dossierPanel.getByRole("button", { name: "ایجاد سناریو", exact: true }).click();
  await dossierPanel.getByText("تغییر شرایط تکیه‌گاهی", { exact: true }).waitFor({ state: "visible" });
  checks.push("analysis-dossier:workspace-source-is-recorded-and-scenario-is-created");

  const createdDossierId = await dossierPanel.getAttribute("data-dossier-id");
  assert.ok(createdDossierId, "The dossier panel must expose its stable local dossier identity");

  await page.reload({ waitUntil: "networkidle" });
  const persistedDossier = await page.evaluate(async (dossierId) => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("civil-analysis-dossiers", 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      const transaction = db.transaction(["dossiers", "events", "scenarios"], "readonly");
      const metadata = await new Promise((resolve, reject) => {
        const request = transaction.objectStore("dossiers").get(dossierId);
        request.onsuccess = () => resolve(request.result ?? null);
        request.onerror = () => reject(request.error);
      });
      const events = await new Promise((resolve, reject) => {
        const request = transaction.objectStore("events").index("byDossier").getAll(IDBKeyRange.only(dossierId));
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const scenarios = await new Promise((resolve, reject) => {
        const request = transaction.objectStore("scenarios").index("byDossier").getAll(IDBKeyRange.only(dossierId));
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      await new Promise((resolve, reject) => {
        transaction.oncomplete = resolve;
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error);
      });
      return { metadata, events, scenarios };
    } finally {
      db.close();
    }
  }, createdDossierId);
  assert.ok(persistedDossier.metadata, "Dossier metadata must survive a full page reload");
  assert.equal(persistedDossier.scenarios.length, 1, "Exactly one scenario must persist after reload");
  assert.equal(persistedDossier.scenarios[0].label, "تغییر شرایط تکیه‌گاهی");
  assert.equal(persistedDossier.events.filter(event => event.kind === "scenario-created").length, 1);
  checks.push("analysis-dossier:scenario-persists-in-indexeddb-after-reload-without-duplication");

  await openInputWorkspace();
  const storagePanel = page.getByRole("region", { name: "وضعیت فضای ذخیره‌سازی" });
  await storagePanel.waitFor({ state: "visible" });
  await storagePanel.getByText("مصرف تخمینی:", { exact: false }).waitFor({ state: "visible" });
  const protectButton = storagePanel.getByRole("button", { name: "درخواست حفاظت از داده‌های محلی" });
  if (await protectButton.isVisible().catch(() => false)) {
    await protectButton.click();
    await storagePanel.getByRole("status").waitFor({ state: "visible" });
  }
  checks.push("storage:usage-quota-status-and-explicit-persistence-request");

  const persian = await addCanvasText("تیر با نیروی ۲۰ کیلونیوتن", 130);
  assert.equal(await persian.getAttribute("direction"), "rtl");
  assert.equal(await persian.getAttribute("unicode-bidi"), "plaintext");
  checks.push("canvas-text:persian-rtl");

  const mixed = await addCanvasText("P = ۲۰ kN و نیروی قائم", 330);
  assert.equal(await mixed.getAttribute("direction"), "ltr");
  assert.equal(await mixed.getAttribute("unicode-bidi"), "plaintext");
  checks.push("canvas-text:mixed-first-strong-direction");

  const zoomCanvas = page.locator("svg.input-canvas");
  const zoomBounds = await zoomCanvas.boundingBox();
  assert.ok(zoomBounds, "Canvas must be measurable for focal zoom validation");
  const focalClient = { x: zoomBounds.x + zoomBounds.width * 0.37, y: zoomBounds.y + zoomBounds.height * 0.43 };
  const contentPointBeforeZoom = await zoomCanvas.evaluate((svg, point) => {
    const group = svg.querySelector("g[transform^='translate']");
    const local = new DOMPoint(point.x, point.y);
    return local.matrixTransform(group.getScreenCTM().inverse()).toJSON();
  }, focalClient);
  const zoomLabel = page.locator(".input-zoom");
  const zoomBefore = await zoomLabel.innerText();
  const gridBeforeZoom = await zoomCanvas.evaluate(svg => {
    const group = svg.querySelector("g[transform^='translate']");
    const grid = group?.querySelector('rect[fill="url(#input-grid-large)"]');
    const matrix = grid?.getScreenCTM();
    return { insideViewportGroup: Boolean(group && grid?.parentElement === group),
      scale: matrix ? Math.hypot(matrix.a, matrix.b) : 0 };
  });
  assert.equal(gridBeforeZoom.insideViewportGroup, true, "The background grid must share the transformed content group");
  assert.ok(gridBeforeZoom.scale > 0, "The grid must have a measurable viewport transform");
  await page.mouse.move(focalClient.x, focalClient.y);
  await page.mouse.wheel(0, -420);
  await page.waitForFunction(previous => document.querySelector(".input-zoom")?.textContent?.trim() !== previous, zoomBefore);
  const contentPointAfterZoom = await zoomCanvas.evaluate((svg, point) => {
    const group = svg.querySelector("g[transform^='translate']");
    const local = new DOMPoint(point.x, point.y);
    return local.matrixTransform(group.getScreenCTM().inverse()).toJSON();
  }, focalClient);
  assert.ok(Math.abs(contentPointAfterZoom.x - contentPointBeforeZoom.x) < 1.5);
  assert.ok(Math.abs(contentPointAfterZoom.y - contentPointBeforeZoom.y) < 1.5);
  const gridAfterZoom = await zoomCanvas.evaluate(svg => {
    const group = svg.querySelector("g[transform^='translate']");
    const grid = group?.querySelector('rect[fill="url(#input-grid-large)"]');
    const matrix = grid?.getScreenCTM();
    return matrix ? Math.hypot(matrix.a, matrix.b) : 0;
  });
  assert.ok(gridAfterZoom > gridBeforeZoom.scale, "The grid spacing and size must scale with canvas zoom");
  await page.locator('button[title="بازنشانی نما"]').click();
  checks.push("canvas-viewport:wheel-zoom-keeps-pointer-focal-point");
  checks.push("canvas-viewport:grid-scales-with-content-zoom");

  const file = {
    name: "مسئله-آزمایش.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4\n% input workspace browser test\n")
  };
  const filePickerInput = page.getByTestId("input-file-picker");
  assert.equal(await filePickerInput.count(), 1, "Expected exactly one multi-file PDF picker");
  assert.ok(await filePickerInput.getAttribute("multiple") !== null, "The file picker must remain multi-file");
  assert.match(await filePickerInput.getAttribute("accept") ?? "", /application\/pdf|\.pdf/, "The file picker must accept PDFs");
  await filePickerInput.setInputFiles(file);
  await page.locator(".input-attachment-meta strong").filter({ hasText: "مسئله-آزمایش.pdf" }).waitFor({ state: "visible" });
  assert.equal(
    await page.locator(".input-attachment-meta strong").filter({ hasText: "مسئله-آزمایش.pdf" }).count(),
    1,
    "The selected PDF must appear exactly once in the attachment list"
  );
  const largeImageDataUrl = await page.evaluate(() => {
    // Create deterministic, high-entropy image content. The previous flat
    // colour fixture compressed to ~14 KB and never exercised the >=512 KiB
    // OPFS branch despite its 2400x1200 pixel dimensions.
    const texture = document.createElement("canvas");
    texture.width = 800;
    texture.height = 400;
    const textureContext = texture.getContext("2d");
    if (!textureContext) throw new Error("Could not create large image texture");
    const pixels = textureContext.createImageData(texture.width, texture.height);
    let seed = 0x6d2b79f5;
    for (let index = 0; index < pixels.data.length; index += 4) {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      pixels.data[index] = seed & 255;
      pixels.data[index + 1] = (seed >>> 8) & 255;
      pixels.data[index + 2] = (seed >>> 16) & 255;
      pixels.data[index + 3] = 255;
    }
    textureContext.putImageData(pixels, 0, 0);

    const canvas = document.createElement("canvas");
    canvas.width = 2400;
    canvas.height = 1200;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Could not create large image fixture");
    context.imageSmoothingEnabled = false;
    context.drawImage(texture, 0, 0, canvas.width, canvas.height);
    context.fillStyle = "#f4c77b";
    context.fillRect(300, 300, 180, 60);
    return canvas.toDataURL("image/png");
  });
  const image = {
    name: "نقشه-سازه.png",
    mimeType: "image/png",
    buffer: Buffer.from(largeImageDataUrl.split(",")[1], "base64")
  };
  assert.ok(image.buffer.length >= 512 * 1024,
    `The large-image fixture must exceed the OPFS threshold; actual bytes=${image.buffer.length}`);
  await filePickerInput.setInputFiles(image);
  await page.locator(".input-attachment-meta strong").filter({ hasText: "نقشه-سازه.png" }).waitFor({ state: "visible" });
  const canvasImage = page.locator("svg.input-canvas image").first();
  await page.waitForFunction(() => {
    const image = document.querySelector("svg.input-canvas image");
    return image?.getAttribute("data-image-render-mode") === "optimized-preview";
  });
  assert.equal(await canvasImage.getAttribute("data-preview-width"), "1600");
  assert.equal(await canvasImage.getAttribute("data-preview-height"), "800");
  for (let index = 0; index < 5; index += 1) {
    await page.locator('button[title="بزرگ‌نمایی"]').click();
  }
  await page.waitForFunction(() => document.querySelector("svg.input-canvas image")?.getAttribute("data-image-render-mode") === "original");
  await page.locator('button[title="بازنشانی نما"]').click();
  await page.waitForFunction(() => document.querySelector("svg.input-canvas image")?.getAttribute("data-image-render-mode") === "optimized-preview");
  checks.push("attachments:downsampled-preview-and-original-at-detail-zoom");
  const pdfAttachment = page.locator(".input-attachment").filter({ hasText: "مسئله-آزمایش.pdf" });
  await pdfAttachment.locator(".input-attachment-meta span").filter({ hasText: /انتخاب فایل$/ }).waitFor({ state: "visible" });
  const imageAttachment = page.locator(".input-attachment").filter({ hasText: "نقشه-سازه.png" });
  await imageAttachment.locator(".input-attachment-meta span").filter({ hasText: /انتخاب فایل$/ }).waitFor({ state: "visible" });
  checks.push("attachments:file-picker-image-and-persian-filename");

  await page.getByText("ذخیره‌شده روی دستگاه", { exact: false }).waitFor({ state: "visible", timeout: 15000 });
  await page.reload({ waitUntil: "networkidle" });
  await openInputWorkspace();
  await page.locator("svg.input-canvas text").filter({ hasText: "تیر با نیروی ۲۰ کیلونیوتن" }).waitFor();
  await page.locator("svg.input-canvas text").filter({ hasText: "P = ۲۰ kN و نیروی قائم" }).waitFor();
  await page.locator(".input-attachment-meta strong").filter({ hasText: "مسئله-آزمایش.pdf" }).waitFor({ state: "visible" });
  await page.locator(".input-attachment-meta strong").filter({ hasText: "نقشه-سازه.png" }).waitFor({ state: "visible" });
  await inspectImageBlobAtStage("after-first-reload");
  checks.push("storage:indexeddb-restore-mixed-content-and-file");

  await page.getByRole("button", { name: "انتخاب", exact: true }).click();
  const movableText = page.locator("svg.input-canvas text").filter({ hasText: "تیر با نیروی ۲۰ کیلونیوتن" });
  const originalX = Number(await movableText.getAttribute("x"));
  const textBox = await movableText.boundingBox();
  assert.ok(textBox, "Persian text should have a measurable canvas position");
  await page.mouse.move(textBox.x + textBox.width / 2, textBox.y + textBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(textBox.x + textBox.width / 2 + 48, textBox.y + textBox.height / 2 + 32, { steps: 4 });
  await page.mouse.up();
  await page.waitForFunction(({ originalX }) => {
    const node = [...document.querySelectorAll("svg.input-canvas text")]
      .find(element => element.textContent?.includes("تیر با نیروی ۲۰ کیلونیوتن"));
    return node && Number(node.getAttribute("x")) > originalX + 10;
  }, { originalX });
  const movedX = Number(await movableText.getAttribute("x"));
  assert.ok(movedX > originalX + 10, "Dragging a selected text item should update its saved canvas coordinate");
  await waitForLocalSave();
  checks.push("canvas-selection:drag-moves-text-and-persists-coordinate");

  await page.getByLabel("ویرایش متن انتخاب‌شده", { exact: true }).fill("تیر ویرایش‌شده با نیروی ۲۵ کیلونیوتن");
  await page.getByRole("button", { name: "اعمال متن و اندازه", exact: true }).click();
  await page.locator("svg.input-canvas text").filter({ hasText: "تیر ویرایش‌شده با نیروی ۲۵ کیلونیوتن" }).waitFor();
  await waitForLocalSave();
  checks.push("canvas-edit:updates-selected-persian-text");

  await page.getByRole("button", { name: "حذف جزء", exact: true }).click();
  await page.locator("svg.input-canvas text").filter({ hasText: "تیر ویرایش‌شده با نیروی ۲۵ کیلونیوتن" }).waitFor({ state: "detached" });
  await page.getByRole("button", { name: "واگرد", exact: true }).click();
  await page.locator("svg.input-canvas text").filter({ hasText: "تیر ویرایش‌شده با نیروی ۲۵ کیلونیوتن" }).waitFor();
  await waitForLocalSave();
  checks.push("canvas-delete:removes-selected-item-and-undo-restores-it");

  // Create two visible text items after the image so the first is a true middle item
  // and is not occluded by the earlier image placement.
  const middleTextValue = "جزء میانی برای آزمون توالی";
  const trailingTextValue = "جزء بعدی که باید حفظ شود";
  await addCanvasText(middleTextValue, 560, 150);
  await addCanvasText(trailingTextValue, 560, 240);

  await page.getByRole("button", { name: "انتخاب", exact: true }).click();
  const middleText = page.locator("svg.input-canvas text").filter({ hasText: middleTextValue });
  const middleTextGroup = middleText.locator("xpath=..");
  await middleTextGroup.click();
  await page.waitForFunction(expected => {
    const node = [...document.querySelectorAll("svg.input-canvas g[data-item-id]")]
      .find(element => element.querySelector("text")?.textContent?.includes(expected));
    return node?.classList.contains("canvas-item-selected");
  }, middleTextValue);
  await page.getByRole("button", { name: "حذف جزء", exact: true }).click();
  await middleText.waitFor({ state: "detached" });
  await page.locator("svg.input-canvas text").filter({ hasText: trailingTextValue }).waitFor({ state: "visible" });
  await waitForLocalSave();

  const postDeleteText = "پس از حذف جزء میانی";
  await addCanvasText(postDeleteText, 560);
  await waitForLocalSave();

  const sequenceCanvas = page.locator("svg.input-canvas");
  await sequenceCanvas.scrollIntoViewIfNeeded();
  await page.getByRole("button", { name: "قلم", exact: true }).click();
  const drawToolSelected = await page.locator(".input-toolbar button").filter({ hasText: "قلم" }).evaluate(element =>
    element.classList.contains("selected")
  );
  assert.equal(drawToolSelected, true, "The freehand tool must be active before drawing");
  const sequenceCanvasBox = await sequenceCanvas.boundingBox();
  assert.ok(sequenceCanvasBox, "Canvas should be measurable for post-delete stroke");
  const pathCountBeforeStroke = await page.locator("svg.input-canvas g[data-item-id] path").count();
  const sequenceStrokeStart = {
    x: sequenceCanvasBox.x + sequenceCanvasBox.width * 0.68,
    y: sequenceCanvasBox.y + sequenceCanvasBox.height * 0.62
  };
  await page.mouse.move(sequenceStrokeStart.x, sequenceStrokeStart.y);
  await page.mouse.down();
  await page.mouse.move(sequenceStrokeStart.x + 96, sequenceStrokeStart.y + 44, { steps: 8 });
  await page.mouse.up();
  await page.waitForFunction(previousCount =>
    document.querySelectorAll("svg.input-canvas g[data-item-id] path").length > previousCount,
    pathCountBeforeStroke
  );
  await page.locator("svg.input-canvas g[data-item-id] path").last().waitFor({ state: "visible" });
  await waitForLocalSave();

  await filePickerInput.setInputFiles({
    name: "پس-از-حذف.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("new source after deleting a middle canvas item")
  });
  await page.locator(".input-attachment-meta strong").filter({ hasText: "پس-از-حذف.txt" }).waitFor({ state: "visible" });
  await waitForLocalSave();

  const sequenceAudit = await page.evaluate(async () => new Promise((resolve, reject) => {
    const request = indexedDB.open("civil-input-workspaces");
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const transaction = db.transaction("workspaces", "readonly");
      const records = transaction.objectStore("workspaces").getAll();
      records.onerror = () => reject(records.error);
      records.onsuccess = () => {
        const saved = records.result.sort((a, b) => Date.parse(b.metadata.updatedAt) - Date.parse(a.metadata.updatedAt))[0];
        db.close();
        resolve({ sequences: saved.items.map(item => item.sequence), kinds: [...new Set(saved.items.map(item => item.kind))] });
      };
    };
  }));
  assert.equal(new Set(sequenceAudit.sequences).size, sequenceAudit.sequences.length, "Persisted item sequence values must remain unique after deletion and new insertions");
  assert.ok(sequenceAudit.kinds.includes("text") && sequenceAudit.kinds.includes("stroke") && sequenceAudit.kinds.includes("asset-placement"));
  await page.reload({ waitUntil: "networkidle" });
  await openInputWorkspace();
  await page.locator("svg.input-canvas text").filter({ hasText: postDeleteText }).waitFor({ state: "visible" });
  await page.locator("svg.input-canvas text").filter({ hasText: trailingTextValue }).waitFor({ state: "visible" });
  await page.locator("svg.input-canvas g[data-item-id] path").last().waitFor({ state: "visible" });
  await page.locator(".input-attachment-meta strong").filter({ hasText: "پس-از-حذف.txt" }).waitFor({ state: "visible" });
  checks.push("canvas-sequence:delete-middle-add-text-stroke-asset-validate-and-reload");


  await page.getByRole("button", { name: "انتخاب", exact: true }).click();
  const imageGroup = page.locator("svg.input-canvas g[data-item-id]").filter({ hasText: "نقشه-سازه.png" });
  await imageGroup.waitFor({ state: "visible" });
  // Capture the real browser hit-test stack at the exact point Playwright will click.
  // This distinguishes SVG geometry/stacking issues from locator targeting issues.
  // The image itself is painted above the backing rectangle and receives the
  // real pointer event. Clicking the rectangle is correctly intercepted by it.
  const imagePreview = imageGroup.locator(":scope > g > image");
  const imageBox = await imagePreview.boundingBox();
  assert.ok(imageBox, "Image preview must have a measurable bounding box");
  const intendedClickPoint = { x: imageBox.x + imageBox.width / 2, y: imageBox.y + imageBox.height / 2 };
  const browserGeometry = await page.evaluate(async ({ x, y }) => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("civil-input-workspaces");
      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolve(request.result);
    });
    const saved = await new Promise((resolve, reject) => {
      const request = db.transaction("workspaces", "readonly").objectStore("workspaces").getAll();
      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolve(request.result.sort((a, b) =>
        Date.parse(b.metadata.updatedAt) - Date.parse(a.metadata.updatedAt))[0]);
    });
    db.close();
    const groups = [...document.querySelectorAll("svg.input-canvas g[data-item-id]")].map(group => {
      const inner = group.querySelector(":scope > g");
      const box = group.getBBox();
      const matrix = inner?.getScreenCTM();
      return {
        itemId: group.getAttribute("data-item-id"),
        transform: inner?.getAttribute("transform"),
        localBox: { x: box.x, y: box.y, width: box.width, height: box.height },
        screenOrigin: matrix ? new DOMPoint(0, 0).matrixTransform(matrix).toJSON() : null,
        screenBox: group.getBoundingClientRect().toJSON()
      };
    });
    return {
      savedPlacements: saved.items.filter(item => item.kind === "asset-placement").map(item => ({
        id: item.id, assetId: item.assetId, position: item.position, size: item.size, rotationDeg: item.rotationDeg,
        fileName: saved.assets.find(asset => asset.id === item.assetId)?.fileName
      })),
      groups,
      hitTestStack: document.elementsFromPoint(x, y).slice(0, 12).map(element => ({
        tag: element.tagName.toLowerCase(),
        itemId: element.closest("[data-item-id]")?.getAttribute("data-item-id") ?? null,
        pointerEvents: getComputedStyle(element).pointerEvents,
        text: (element.textContent ?? "").trim().slice(0, 80)
      }))
    };
  }, intendedClickPoint);
  console.log("IMAGE_SELECTION_HIT_TEST", JSON.stringify({
    imageBox,
    intendedClickPoint,
    imageItemId: await imageGroup.getAttribute("data-item-id"),
    browserGeometry
  }));
  // Preserve the real browser pointer path, but split it into bounded actions.
  // This identifies whether the renderer stalls on move, pointerdown, pointerup,
  // or React's selection/resize-handle render.
  await page.evaluate(() => {
    const svg = document.querySelector("svg.input-canvas");
    window.__civilImagePointerTrace = [];
    for (const type of ["pointermove", "pointerdown", "gotpointercapture", "pointerup", "lostpointercapture", "click"]) {
      svg?.addEventListener(type, event => {
        const target = event.target instanceof Element ? event.target : null;
        window.__civilImagePointerTrace.push({
          type,
          target: target?.tagName.toLowerCase() ?? null,
          itemId: target?.closest("[data-item-id]")?.getAttribute("data-item-id") ?? null,
          pointerId: "pointerId" in event ? event.pointerId : null,
          isPrimary: "isPrimary" in event ? event.isPrimary : null
        });
      }, true);
    }
  });
  const bounded = async (label, operation, timeoutMs = 8000) => {
    let timer;
    try {
      return await Promise.race([
        operation,
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error(`Timed out after ${timeoutMs}ms at ${label}`)), timeoutMs);
        })
      ]);
    } finally {
      clearTimeout(timer);
    }
  };
  console.log("INPUT_E2E_STAGE", JSON.stringify({ stage: "before-image-pointer-move", imageItemId: await imageGroup.getAttribute("data-item-id"), intendedClickPoint }));
  await bounded("image-pointer-move", page.mouse.move(intendedClickPoint.x, intendedClickPoint.y));
  console.log("INPUT_E2E_STAGE", JSON.stringify({ stage: "before-image-pointer-down" }));
  await bounded("image-pointer-down", page.mouse.down());
  console.log("INPUT_E2E_STAGE", JSON.stringify({
    stage: "after-image-pointer-down",
    pointerTrace: await bounded("read-pointer-trace-after-down", page.evaluate(() => window.__civilImagePointerTrace), 3000)
  }));
  await bounded("image-pointer-up", page.mouse.up());
  console.log("INPUT_E2E_STAGE", JSON.stringify({
    stage: "after-image-pointer-up",
    pointerTrace: await bounded("read-pointer-trace-after-up", page.evaluate(() => window.__civilImagePointerTrace), 3000)
  }));
  const selectedImageId = await bounded("read-selected-image-id", imageGroup.getAttribute("data-item-id"));
  const resizeHandle = page.locator("svg.input-canvas [data-resize-handle]");
  console.log("INPUT_E2E_STAGE", JSON.stringify({
    stage: "after-image-pointer-sequence",
    selectedImageId,
    resizeHandleCount: await bounded("count-resize-handles", resizeHandle.count()),
    selectedClass: await bounded("read-selected-image-class", imageGroup.getAttribute("class"))
  }));
  await bounded("wait-for-image-resize-handle", resizeHandle.waitFor({ state: "visible", timeout: 10000 }), 12000);
  console.log("INPUT_E2E_STAGE", JSON.stringify({ stage: "resize-handle-visible", itemId: await resizeHandle.getAttribute("data-item-id") }));
  const outline = page.locator("svg.input-canvas [data-resize-outline]");
  assert.equal(await resizeHandle.getAttribute("data-item-id"), selectedImageId, "Resize handle must belong to the requested image, not an overlapping attachment");
  const originalWidth = Number(await outline.getAttribute("width"));
  const originalHeight = Number(await outline.getAttribute("height"));
  assert.ok(originalWidth > 400 && originalHeight > 150, `Selected image must use image placement dimensions, received ${originalWidth}x${originalHeight}`);
  const handleBox = await resizeHandle.boundingBox();
  assert.ok(handleBox, "Selected image resize handle should be visible");
  await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(handleBox.x + handleBox.width / 2 + 70, handleBox.y + handleBox.height / 2 + 50, { steps: 5 });
  await page.mouse.up();
  await page.waitForFunction(({ originalWidth }) => {
    const node = document.querySelector("svg.input-canvas [data-resize-outline]");
    return node && Number(node.getAttribute("width")) > originalWidth + 20;
  }, { originalWidth });
  const resizedWidth = Number(await outline.getAttribute("width"));
  const resizedHeight = Number(await outline.getAttribute("height"));
  assert.ok(resizedWidth > originalWidth + 20, "Dragging the image corner should increase its width");
  assert.ok(Math.abs(resizedWidth / resizedHeight - originalWidth / originalHeight) < 0.01, `Image resizing must preserve its aspect ratio (before ${originalWidth}x${originalHeight}, after ${resizedWidth}x${resizedHeight})`);
  await waitForLocalSave();
  await page.reload({ waitUntil: "networkidle" });
  await openInputWorkspace();
  await page.getByRole("button", { name: "انتخاب", exact: true }).click();
  const restoredImageGroup = page.locator("svg.input-canvas g[data-item-id]").filter({ hasText: "نقشه-سازه.png" });
  await restoredImageGroup.waitFor({ state: "visible" });
  await restoredImageGroup.locator(":scope > g > image").click();
  const restoredImageId = await restoredImageGroup.getAttribute("data-item-id");
  const restoredOutline = page.locator("svg.input-canvas [data-resize-outline]");
  const restoredHandle = page.locator("svg.input-canvas [data-resize-handle]");
  await restoredHandle.waitFor({ state: "visible" });
  assert.equal(await restoredHandle.getAttribute("data-item-id"), restoredImageId, "Reloaded resize handle must belong to the image");
  await restoredOutline.waitFor({ state: "visible" });
  const persistedWidth = Number(await restoredOutline.getAttribute("width"));
  const persistedHeight = Number(await restoredOutline.getAttribute("height"));
  assert.ok(Math.abs(persistedWidth - resizedWidth) < 0.1 && Math.abs(persistedHeight - resizedHeight) < 0.1, "Resized image dimensions must persist in IndexedDB");
  checks.push("canvas-resize:image-aspect-ratio-and-indexeddb-persistence");
  console.log("INPUT_E2E_STAGE", JSON.stringify({ stage: "after-image-resize-persistence" }));

  // Exercise the full attachment lifecycle after each state reaches IndexedDB.
  const imageAttachmentForRemoval = page.locator(".input-attachment").filter({ hasText: "نقشه-سازه.png" });
  await imageAttachmentForRemoval.locator('button[title="حذف فایل"]').click();
  await imageAttachmentForRemoval.waitFor({ state: "detached" });
  await waitForLocalSave();

  await page.getByRole("button", { name: "واگرد", exact: true }).click();
  await imageAttachment.waitFor({ state: "visible" });
  await waitForLocalSave();

  await page.getByRole("button", { name: "ازنو", exact: true }).click();
  await imageAttachment.waitFor({ state: "detached" });
  await waitForLocalSave();

  await page.getByRole("button", { name: "واگرد", exact: true }).click();
  await imageAttachment.waitFor({ state: "visible" });
  await waitForLocalSave();
  await page.reload({ waitUntil: "networkidle" });
  await openInputWorkspace();
  await imageAttachment.waitFor({ state: "visible" });
  await page.locator("svg.input-canvas image").first().waitFor({ state: "visible" });
  await inspectImageBlobAtStage("after-undo-redo-reload");
  checks.push("storage:attachment-delete-save-undo-redo-undo-reload-restores-original");

  await page.getByRole("button", { name: "قلم", exact: true }).click();
  // The canvas can sit below the viewport after attachment resize/undo cycles.
  // Bring it into the actual browser viewport before deriving pointer coordinates.
  const freehandCanvas = page.locator("svg.input-canvas");
  await freehandCanvas.scrollIntoViewIfNeeded();
  const drawToolState = await page.locator('button[title="قلم آزاد"]').evaluate(button => ({
    selected: button.classList.contains("selected"),
    disabled: button.hasAttribute("disabled"),
    bounds: (() => { const rect = button.getBoundingClientRect(); return { x: rect.x, y: rect.y, width: rect.width, height: rect.height }; })(),
  }));
  assert.equal(drawToolState.selected, true, `Freehand tool must be active before drawing: ${JSON.stringify(drawToolState)}`);
  const strokeCountBeforeDrawing = await page.locator("svg.input-canvas path[data-raw-point-count]").count();
  const canvasBox = await freehandCanvas.boundingBox();
  const viewport = page.viewportSize();
  assert.ok(canvasBox && viewport, "Freehand canvas and viewport should be measurable");
  const visibleTop = Math.max(canvasBox.y, 12);
  const visibleBottom = Math.min(canvasBox.y + canvasBox.height, viewport.height - 12);
  const visibleHeight = visibleBottom - visibleTop;
  assert.ok(visibleHeight >= 220,
    `Freehand canvas must have a sufficiently large visible drawing area: canvas=${JSON.stringify(canvasBox)}; viewport=${JSON.stringify(viewport)}`);
  await page.evaluate(() => {
    const svg = document.querySelector("svg.input-canvas");
    if (!svg) throw new Error("Freehand SVG is missing before pointer diagnostics");
    window.__civilFreehandPointerTrace = [];
    const capture = event => {
      let coalescedCount = null;
      if (event.type === "pointermove" && typeof event.getCoalescedEvents === "function") {
        try { coalescedCount = event.getCoalescedEvents().length; } catch { coalescedCount = "throws"; }
      }
      const target = event.target instanceof Element ? event.target : null;
      window.__civilFreehandPointerTrace.push({
        type: event.type,
        pointerType: event.pointerType,
        pointerId: event.pointerId,
        isPrimary: event.isPrimary,
        buttons: event.buttons,
        clientX: event.clientX,
        clientY: event.clientY,
        timeStamp: event.timeStamp,
        coalescedCount,
        target: target?.tagName ?? null,
        itemId: target?.closest("[data-item-id]")?.getAttribute("data-item-id") ?? null,
      });
    };
    for (const type of ["pointerdown", "pointermove", "pointerup", "pointercancel", "gotpointercapture", "lostpointercapture"]) {
      svg.addEventListener(type, capture, true);
    }
  });
  // Keep the complete synthetic gesture inside the visible SVG viewport.
  // page.mouse coordinates outside the viewport are silently ignored by
  // Chromium/WebKit and would produce an empty pointer trace, not an app bug.
  const drawStart = {
    x: Math.max(12, Math.min(viewport.width - 112, canvasBox.x + canvasBox.width * 0.64)),
    y: visibleTop + visibleHeight * 0.36,
  };
  assert.ok(drawStart.x >= 0 && drawStart.x + 100 < viewport.width
    && drawStart.y >= 0 && drawStart.y + 100 < viewport.height
    && drawStart.y + 100 < visibleBottom,
  `Freehand pointer path must remain visible: start=${JSON.stringify(drawStart)}; canvas=${JSON.stringify(canvasBox)}; viewport=${JSON.stringify(viewport)}`);
  await page.mouse.move(drawStart.x, drawStart.y);
  await page.mouse.down();
  // Use a deliberate right-angle path so the corner-preservation assertion
  // tests the simplifier's contract rather than a browser-dependent shallow turn.
  await page.mouse.move(drawStart.x + 100, drawStart.y, { steps: 10 });
  await page.waitForTimeout(80);
  await page.mouse.move(drawStart.x + 100, drawStart.y + 100, { steps: 10 });
  await page.mouse.up();
  try {
    await page.waitForFunction(previousCount =>
      document.querySelectorAll("svg.input-canvas path[data-raw-point-count]").length > previousCount,
      strokeCountBeforeDrawing,
      { timeout: 10000 },
    );
  } catch (cause) {
    const pointerDiagnostic = await page.evaluate(() => {
      const svg = document.querySelector("svg.input-canvas");
      const paths = [...document.querySelectorAll("svg.input-canvas path[data-raw-point-count]")];
      const drawTool = document.querySelector('button[title="قلم آزاد"]');
      return {
        toolSelected: drawTool?.classList.contains("selected") ?? false,
        strokePathCount: paths.length,
        liveStrokeVisible: Boolean(svg?.querySelector("path:not([data-raw-point-count])")),
        capturedPointerIds: svg ? [...Array(8)].map((_, index) => index).filter(id => {
          try { return svg.hasPointerCapture(id); } catch { return false; }
        }) : [],
        pointerTrace: window.__civilFreehandPointerTrace ?? [],
        svgBounds: svg ? (() => { const rect = svg.getBoundingClientRect(); return { x: rect.x, y: rect.y, width: rect.width, height: rect.height }; })() : null,
        bodyText: document.body.innerText.slice(0, 500),
      };
    });
    const detail = { strokeCountBeforeDrawing, pointerDiagnostic };
    freehandGeometryMessages.push("FREEHAND_POINTER_FAILURE " + JSON.stringify(detail));
    throw new Error(`No new freehand stroke was committed: ${JSON.stringify(detail)}; cause=${cause instanceof Error ? cause.message : String(cause)}`);
  }
  const createdStrokeCandidate = page.locator("svg.input-canvas path[data-raw-point-count]").last();
  await createdStrokeCandidate.waitFor({ state: "visible" });
  const createdStrokeItemId = await createdStrokeCandidate.evaluate(path => path.closest("g[data-item-id]")?.getAttribute("data-item-id"));
  assert.ok(createdStrokeItemId, "Created freehand stroke should expose a stable item identity");
  const createdStrokeItem = page.locator(`svg.input-canvas g[data-item-id="${createdStrokeItemId}"]`);
  const createdStroke = createdStrokeItem.locator("path[data-raw-point-count]");
  await waitForLocalSave();
  const savedStrokeEvidence = await page.evaluate(async itemId => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("civil-input-workspaces", 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const documents = await new Promise((resolve, reject) => {
      const transaction = db.transaction("workspaces", "readonly");
      const request = transaction.objectStore("workspaces").getAll();
      request.onsuccess = () => { /* Resolve only when the transaction completes. */ };
      request.onerror = () => reject(request.error);
      transaction.oncomplete = () => resolve(request.result);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
    db.close();
    const document = documents.find(candidate => candidate.items?.some(item => item.id === itemId));
    const item = document?.items.find(candidate => candidate.id === itemId);
    const points = item?.kind === "stroke" ? item.points : [];
    const turns = points.slice(1, -1).map((point, index) => {
      const previous = points[index];
      const next = points[index + 2];
      const ax = point.x - previous.x;
      const ay = point.y - previous.y;
      const bx = next.x - point.x;
      const by = next.y - point.y;
      const denominator = Math.hypot(ax, ay) * Math.hypot(bx, by);
      return denominator > 0 ? Math.acos(Math.max(-1, Math.min(1, (ax * bx + ay * by) / denominator))) * 180 / Math.PI : 0;
    });
    return {
      found: Boolean(item),
      pointCount: points.length,
      first: points[0] ?? null,
      middle: points[Math.floor(points.length / 2)] ?? null,
      last: points[points.length - 1] ?? null,
      bounds: points.length ? {
        minX: Math.min(...points.map(point => point.x)),
        maxX: Math.max(...points.map(point => point.x)),
        minY: Math.min(...points.map(point => point.y)),
        maxY: Math.max(...points.map(point => point.y)),
      } : null,
      maximumLocalTurnDeg: turns.length ? Math.max(...turns) : 0,
      sample: points.length <= 24 ? points : [...points.slice(0, 10), ...points.slice(-10)],
    };
  }, createdStrokeItemId);
  const createdPathData = await createdStroke.getAttribute("d");
  const renderedPointCount = (createdPathData?.match(/[ML]\s/g) ?? []).length;
  const rawPointCount = Number(await createdStroke.getAttribute("data-raw-point-count"));
  const declaredRenderPointCount = Number(await createdStroke.getAttribute("data-render-point-count"));
  console.log("FREEHAND_STROKE_GEOMETRY", JSON.stringify({
    itemId: createdStrokeItemId,
    savedStrokeEvidence,
    rawPointCount,
    renderedPointCount,
    declaredRenderPointCount,
    pathData: createdPathData,
  }));
  assert.ok(rawPointCount >= 5, "The original freehand stroke must retain its captured raw samples");
  assert.ok(savedStrokeEvidence.found && savedStrokeEvidence.pointCount >= 5,
    `The raw freehand samples must be committed before rendering validation: ${JSON.stringify(savedStrokeEvidence)}`);
  assert.ok(renderedPointCount >= 3,
    `The rendered path must retain its endpoints and meaningful corner; saved geometry: ${JSON.stringify(savedStrokeEvidence)}; path: ${createdPathData}`);
  assert.ok(renderedPointCount < rawPointCount, "The display path should simplify redundant samples without changing raw data");
  assert.equal(renderedPointCount, declaredRenderPointCount, "The rendered path count must match its render-only metadata");
  checks.push("canvas-stroke:raw-samples-preserved-and-render-path-simplified");
  console.log("INPUT_E2E_STAGE", JSON.stringify({ stage: "after-freehand-stroke-save", rawPointCount, renderedPointCount }));

  await page.getByRole("button", { name: "انتخاب", exact: true }).click();
  assert.equal(await page.getByTestId("input-tool-select").getAttribute("aria-pressed"), "true",
    "The object selector must expose its active state accessibly");
  const strokePoint = await createdStroke.evaluate(path => {
    const match = path.getAttribute("d")?.match(/^M\s*([-+\d.]+)[,\s]+([-+\d.]+)/);
    if (!match) return null;
    const point = new DOMPoint(Number(match[1]), Number(match[2])).matrixTransform(path.getScreenCTM());
    return { x: point.x, y: point.y };
  });
  assert.ok(strokePoint, "Created freehand stroke should expose a selectable point");
  await page.mouse.click(strokePoint.x, strokePoint.y);
  await page.getByLabel("رنگ دست‌خط انتخاب‌شده", { exact: true }).waitFor({ state: "visible" });
  await createdStrokeItem.locator("rect").waitFor({ state: "visible" });
  checks.push("canvas-selection:tap-selects-item-and-shows-selection-bounds");
  const strokeWidthBeforeEdit = Number(await createdStroke.getAttribute("stroke-width"));
  await page.getByLabel("رنگ دست‌خط انتخاب‌شده", { exact: true }).evaluate(element => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(element, "#ff8844");
    element.dispatchEvent(new Event("input", { bubbles: true }));
    element.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await page.getByLabel("ضخامت دست‌خط انتخاب‌شده", { exact: true }).evaluate(element => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(element, "6");
    element.dispatchEvent(new Event("input", { bubbles: true }));
    element.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await page.getByRole("button", { name: "اعمال تغییرات", exact: true }).click();
  await page.waitForFunction(({ itemId, previousWidth }) => {
    const path = document.querySelector(`svg.input-canvas g[data-item-id="${itemId}"] path[data-raw-point-count]`);
    return path?.getAttribute("stroke") === "#ff8844"
      && Number(path?.getAttribute("stroke-width")) > previousWidth + 1;
  }, { itemId: createdStrokeItemId, previousWidth: strokeWidthBeforeEdit });
  await waitForLocalSave();
  const editedStrokeWidth = await createdStroke.getAttribute("stroke-width");
  checks.push("canvas-stroke:edit-color-and-width");
  console.log("INPUT_E2E_STAGE", JSON.stringify({ stage: "after-freehand-style-edit", editedStrokeWidth }));

  await page.getByRole("button", { name: "حذف جزء", exact: true }).click();
  await createdStroke.waitFor({ state: "detached" });
  await page.getByRole("button", { name: "واگرد", exact: true }).click();
  const restoredStroke = page.locator(`svg.input-canvas g[data-item-id="${createdStrokeItemId}"] path[data-raw-point-count]`);
  await restoredStroke.waitFor({ state: "visible" });
  assert.equal(await restoredStroke.getAttribute("stroke"), "#ff8844");
  assert.equal(await restoredStroke.getAttribute("stroke-width"), editedStrokeWidth);
  await waitForLocalSave();
  checks.push("canvas-stroke:delete-and-undo-restores-style");
  console.log("INPUT_E2E_STAGE", JSON.stringify({ stage: "after-freehand-undo" }));

  // The eraser must update the visible stroke segments before the pointer is released.
  const strokePathCountBeforeEraser = await page.locator("svg.input-canvas g[data-item-id] path[data-raw-point-count]").count();
  const eraserCenter = await restoredStroke.evaluate(path => {
    const local = path.getPointAtLength(path.getTotalLength() / 2);
    const screen = local.matrixTransform(path.getScreenCTM());
    return { x: screen.x, y: screen.y };
  });
  await page.getByRole("button", { name: "پاک‌کن", exact: true }).click();
  await page.mouse.move(eraserCenter.x, eraserCenter.y - 42);
  await page.mouse.down();
  await page.mouse.move(eraserCenter.x, eraserCenter.y + 42, { steps: 10 });
  await page.waitForFunction(itemId =>
    document.querySelectorAll(`svg.input-canvas g[data-item-id="${itemId}"] path[data-raw-point-count]`).length >= 2,
    createdStrokeItemId);
  const liveErasedSegmentCount = await createdStrokeItem.locator("path[data-raw-point-count]").count();
  assert.ok(liveErasedSegmentCount >= 2, "The erased gap must be visible while the pointer is still down");
  await page.mouse.up();
  await waitForLocalSave();
  const committedErasedSegmentCount = await page.locator("svg.input-canvas g[data-item-id] path[data-raw-point-count]").count();
  assert.ok(committedErasedSegmentCount > strokePathCountBeforeEraser,
    "The live eraser preview must commit as separate remaining stroke items");
  checks.push("canvas-eraser:live-preview-visible-before-pointer-up-and-committed");
  console.log("INPUT_E2E_STAGE", JSON.stringify({ stage: "after-live-eraser", liveErasedSegmentCount, committedErasedSegmentCount }));

  await page.setViewportSize({ width: 390, height: 844 });

  // Exercise the real two-pointer touch path in Chromium, not only the pure viewport math.
  const touchCanvas = page.locator("svg.input-canvas");
  const touchBounds = await touchCanvas.boundingBox();
  assert.ok(touchBounds, "Mobile canvas must be measurable for pinch validation");
  const touchY = touchBounds.y + touchBounds.height * 0.52;
  const touchCenter = touchBounds.x + touchBounds.width * 0.48;
  const touchStart = [
    { x: touchCenter - 45, y: touchY, id: 11, radiusX: 2, radiusY: 2, force: 1 },
    { x: touchCenter + 45, y: touchY, id: 12, radiusX: 2, radiusY: 2, force: 1 }
  ];
  const touchExpanded = [
    { x: touchCenter - 95, y: touchY - 8, id: 11, radiusX: 2, radiusY: 2, force: 1 },
    { x: touchCenter + 95, y: touchY + 8, id: 12, radiusX: 2, radiusY: 2, force: 1 }
  ];
  if (browserName === "chromium") {
    const touchZoomBefore = await zoomLabel.innerText();
    const strokeCountBeforePinch = await page.locator("svg.input-canvas g[data-item-id] path").count();
    const cdp = await context.newCDPSession(page);
    const sendTouch = async (label, method, params) => {
      console.log("INPUT_E2E_STAGE", JSON.stringify({ stage: `before-${label}` }));
      let timer;
      try {
        await Promise.race([
          cdp.send(method, params),
          new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error(`Timed out during ${label}`)), 5000);
          })
        ]);
        console.log("INPUT_E2E_STAGE", JSON.stringify({ stage: `after-${label}` }));
      } finally {
        clearTimeout(timer);
      }
    };
    console.log("INPUT_E2E_STAGE", JSON.stringify({ stage: "before-mobile-pinch", touchZoomBefore }));
    await sendTouch("enable-touch-emulation", "Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 2 });
    await sendTouch("touch-start", "Input.dispatchTouchEvent", { type: "touchStart", touchPoints: touchStart });
    await sendTouch("touch-move", "Input.dispatchTouchEvent", { type: "touchMove", touchPoints: touchExpanded });
    await sendTouch("touch-end", "Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await page.waitForFunction(previous => document.querySelector(".input-zoom")?.textContent?.trim() !== previous, touchZoomBefore);
    const strokeCountAfterPinch = await page.locator("svg.input-canvas g[data-item-id] path").count();
    assert.equal(strokeCountAfterPinch, strokeCountBeforePinch, "Pinch gesture must not create an accidental freehand stroke");
    checks.push("mobile-viewport:two-finger-pinch-zooms-without-drawing");
    console.log("INPUT_E2E_STAGE", JSON.stringify({ stage: "after-mobile-pinch" }));
    await cdp.detach();
  } else {
    // Playwright CDP touch injection is Chromium-only. WebKit still validates
    // the same mobile viewport, editor layout, attachments and persistence.
    console.log("INPUT_E2E_STAGE", JSON.stringify({ stage: "webkit-mobile-layout-checked; cdp-pinch-not-supported" }));
    checks.push("mobile-viewport:webkit-responsive-layout-checked");
  }

  // Force a tiny reported quota and verify upload preflight rejects new data without removing existing attachments.
  const attachmentCountBeforeQuotaCheck = await page.locator(".input-attachment").count();
  const quotaOverride = await page.evaluate(async () => {
    const nativeStorage = navigator.storage;
    const originalOwnDescriptor = Object.getOwnPropertyDescriptor(navigator, "storage");
    // WebKit may expose a fresh StorageManager wrapper on each property read.
    // Shadow Navigator.storage with one stable proxy so the application and
    // this assertion observe the same deterministic quota estimate.
    const quotaStorage = new Proxy(nativeStorage, {
      get(target, property) {
        if (property === "estimate") return async () => ({ usage: 1024, quota: 1024 });
        const value = Reflect.get(target, property, target);
        return typeof value === "function" ? value.bind(target) : value;
      }
    });
    Object.defineProperty(navigator, "storage", {
      configurable: true,
      value: quotaStorage
    });
    const estimate = await navigator.storage.estimate();
    return {
      usage: estimate.usage,
      quota: estimate.quota,
      stable: navigator.storage === quotaStorage,
      hadOwnDescriptor: Boolean(originalOwnDescriptor)
    };
  });
  if (quotaOverride.usage === 1024 && quotaOverride.quota === 1024 && quotaOverride.stable) {
    try {
      await filePickerInput.setInputFiles({
        name: "oversized-by-quota.txt",
        mimeType: "text/plain",
        buffer: Buffer.from("must not be attached")
      });
      await page.getByText(/حجم فایل‌های انتخاب‌شده از فضای باقی‌مانده تخمینی بیشتر است/).waitFor({ state: "visible" });
      assert.equal(await page.locator(".input-attachment").count(), attachmentCountBeforeQuotaCheck, "Quota preflight must not add files or remove existing attachments");
      await page.locator(".input-attachment-meta strong").filter({ hasText: "مسئله-آزمایش.pdf" }).waitFor({ state: "visible" });
      checks.push("storage:quota-preflight-rejects-upload-without-data-loss");
    } finally {
      await page.evaluate(() => { delete navigator.storage; });
    }
  } else {
    await page.evaluate(() => { delete navigator.storage; });
    skipped.push("storage:quota-preflight:storage-estimate-override-unsupported");
  }

  // Snapshot the committed workspace metadata and original binary assets before fault injection.
  const readCommittedStorage = async () => page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("civil-input-workspaces", 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(["workspaces", "assets"], "readonly");
      const workspacesRequest = transaction.objectStore("workspaces").getAll();
      const assetsRequest = transaction.objectStore("assets").getAll();
      transaction.oncomplete = async () => {
        const documents = workspacesRequest.result.map(document => ({
          metadata: document.metadata,
          revision: document.revision,
          items: document.items,
          assetIds: document.assets.map(asset => asset.id).sort()
        }));
        try {
          const opfsDirectory = assetsRequest.result.some(asset => asset.storage === "opfs")
            ? await (await navigator.storage.getDirectory()).getDirectoryHandle("civil-input-assets")
            : null;
          const assets = await Promise.all(assetsRequest.result.map(async asset => {
            let source = asset.blob;
            if (asset.storage === "opfs") {
              if (!opfsDirectory) throw new Error(`OPFS directory unavailable for ${asset.fileName}`);
              source = await (await opfsDirectory.getFileHandle(encodeURIComponent(asset.id))).getFile();
            } else if (asset.bytes instanceof ArrayBuffer) {
              source = new Blob([asset.bytes], { type: asset.mimeType || "application/octet-stream" });
            }
            if (!(source instanceof Blob)) throw new Error(`Stored bytes missing for ${asset.fileName}`);
            return {
              id: asset.id,
              fileName: asset.fileName,
              mimeType: asset.mimeType,
              size: source.size,
              type: source.type
            };
          }));
          db.close();
          resolve({ documents, assets: assets.sort((a, b) => a.id.localeCompare(b.id)) });
        } catch (error) {
          db.close();
          reject(error);
        }
      };
      transaction.onerror = () => { db.close(); reject(transaction.error); };
      transaction.onabort = () => { db.close(); reject(transaction.error); };
    });
  });
  const committedBeforeAbort = await readCommittedStorage();
  assert.ok(committedBeforeAbort.documents.length > 0, "A previously committed workspace must exist before fault injection");
  assert.ok(committedBeforeAbort.assets.length >= 2, "Original PDF and image bytes must be committed before fault injection");

  // Abort the next workspace write after its first request is queued; IndexedDB must roll back the whole transaction.
  await page.getByRole("button", { name: "متن", exact: true }).click();
  await page.locator("svg.input-canvas").click({ position: { x: 145, y: 150 } });
  await page.getByLabel("متن، مقدار یا فرمول موردنظر", { exact: true }).fill("متن آزمایشی که نباید ذخیره شود");
  await page.evaluate(() => {
    const prototype = IDBObjectStore.prototype;
    const originalPut = prototype.put;
    window.__civilAbortNextWorkspaceSave = true;
    prototype.put = function (...args) {
      const request = Reflect.apply(originalPut, this, args);
      if (window.__civilAbortNextWorkspaceSave
        && this.transaction.db.name === "civil-input-workspaces"
        && this.name === "workspaces") {
        window.__civilAbortNextWorkspaceSave = false;
        queueMicrotask(() => {
          try { this.transaction.abort(); } catch {}
          prototype.put = originalPut;
        });
      }
      return request;
    };
  });
  await page.getByRole("button", { name: /درج در صفحه/ }).click();
  await page.locator(".input-save-state.error").waitFor({ state: "visible", timeout: 15000 });
  await page.locator(".input-error").waitFor({ state: "visible" });
  const committedAfterAbort = await readCommittedStorage();
  assert.deepEqual(committedAfterAbort, committedBeforeAbort,
    "An aborted IndexedDB transaction must leave the previously committed workspace and every original Blob unchanged");
  await page.reload({ waitUntil: "networkidle" });
  await openInputWorkspace();
  await page.locator("svg.input-canvas text").filter({ hasText: "تیر ویرایش‌شده با نیروی ۲۵ کیلونیوتن" }).waitFor({ state: "visible" });
  await page.locator("svg.input-canvas text").filter({ hasText: "متن آزمایشی که نباید ذخیره شود" }).waitFor({ state: "detached" });
  await page.locator(".input-attachment-meta strong").filter({ hasText: "مسئله-آزمایش.pdf" }).waitFor({ state: "visible" });
  await page.locator(".input-attachment-meta strong").filter({ hasText: "نقشه-سازه.png" }).waitFor({ state: "visible" });
  checks.push("storage:aborted-write-rolls-back-document-and-preserves-original-blobs-after-reload");

  // Simulate a quota-caused transaction abort and verify both the Persian recovery message and rollback.
  const committedBeforeQuota = await readCommittedStorage();
  await page.getByRole("button", { name: "متن", exact: true }).click();
  await page.locator("svg.input-canvas").click({ position: { x: 235, y: 150 } });
  await page.getByLabel("متن، مقدار یا فرمول موردنظر", { exact: true }).fill("متن آزمایشی خطای کمبود فضا");
  await page.evaluate(() => {
    const prototype = IDBObjectStore.prototype;
    const originalPut = prototype.put;
    window.__civilQuotaAbortNextWorkspaceSave = true;
    prototype.put = function (...args) {
      const request = Reflect.apply(originalPut, this, args);
      if (window.__civilQuotaAbortNextWorkspaceSave
        && this.transaction.db.name === "civil-input-workspaces"
        && this.name === "workspaces") {
        window.__civilQuotaAbortNextWorkspaceSave = false;
        const transaction = this.transaction;
        Object.defineProperty(transaction, "error", {
          configurable: true,
          value: new DOMException("Simulated storage quota exhaustion", "QuotaExceededError")
        });
        queueMicrotask(() => {
          try { transaction.abort(); } catch {}
          prototype.put = originalPut;
        });
      }
      return request;
    };
  });
  await page.getByRole("button", { name: /درج در صفحه/ }).click();
  await page.locator(".input-save-state.error").waitFor({ state: "visible", timeout: 15000 });
  const quotaMessage = await page.locator(".input-error").innerText();
  assert.ok(quotaMessage.includes("فضای ذخیره‌سازی دستگاه کافی نیست"),
    `Quota abort must show the Persian storage-capacity guidance; received: ${quotaMessage}`);
  assert.ok(quotaMessage.includes("فایل‌های اصلی حذف نشده‌اند"),
    "Quota guidance must reassure the user that original files were not deleted");
  const committedAfterQuota = await readCommittedStorage();
  assert.deepEqual(committedAfterQuota, committedBeforeQuota,
    "A quota-caused abort must leave the previously committed workspace and every original Blob unchanged");
  await page.reload({ waitUntil: "networkidle" });
  await openInputWorkspace();
  await page.locator("svg.input-canvas text").filter({ hasText: "تیر ویرایش‌شده با نیروی ۲۵ کیلونیوتن" }).waitFor({ state: "visible" });
  await page.locator("svg.input-canvas text").filter({ hasText: "متن آزمایشی خطای کمبود فضا" }).waitFor({ state: "detached" });
  await page.locator(".input-attachment-meta strong").filter({ hasText: "مسئله-آزمایش.pdf" }).waitFor({ state: "visible" });
  await page.locator(".input-attachment-meta strong").filter({ hasText: "نقشه-سازه.png" }).waitFor({ state: "visible" });
  checks.push("storage:quota-abort-shows-recovery-guidance-and-preserves-committed-workspace-and-blobs-after-reload");

  await assertNoHorizontalOverflow("freeform-input");
  await page.locator('button[title="قلم آزاد"]').waitFor({ state: "visible" });
  await page.locator('button[title="افزودن متن"]').waitFor({ state: "visible" });
  checks.push("mobile-input:toolbar-visible");

  assert.ok(storageTraceMessages.length > 0, "Storage tracing was enabled but no storage-stage events were captured");
  assert.ok(autosaveTraceMessages.length > 0, "Autosave tracing was enabled but no debounce/queue/import events were captured");
  checks.push("storage:stage-timing-trace-captured");
  checks.push("autosave:debounce-queue-and-import-traces-captured");
  assert.deepEqual(pageErrors, [], "Uncaught browser exceptions were observed");
  assert.deepEqual(consoleErrors, [], "Browser console errors were observed");
  assert.deepEqual(failedRequests, [], "Failed browser requests were observed");

  const evidence = {
    baseUrl,
    checkedAt: new Date().toISOString(),
    httpStatus: response?.status(),
    checks,
    skipped,
    storageTraceMessages,
    autosaveTraceMessages,
    freehandGeometryMessages,
    mobileViewport: { width: 390, height: 844 },
    pageErrors,
    consoleErrors,
    failedRequests
  };
  await (await import("node:fs/promises")).writeFile(
    browserName === "chromium" ? "input-workspace-e2e.json" : `input-workspace-e2e-${browserName}.json`,
    JSON.stringify(evidence, null, 2)
  );
  console.log(JSON.stringify(evidence, null, 2));
} catch (error) {
  console.error(error);
  console.error("Diagnostic page URL:", diagnosticPage.url());
  console.error("Diagnostic page title:", await diagnosticPage.title().catch(() => "unavailable"));
  console.error("Visible diagnostic page text:", (await diagnosticPage.locator("body").innerText().catch(() => "")).slice(-6000));
  console.error("Browser errors:", pageErrors);
  console.error("Console errors:", consoleErrors);
  console.error("Failed requests:", failedRequests);
  const failureEvidence = {
    baseUrl,
    checkedAt: new Date().toISOString(),
    checks,
    skipped,
    failure: error instanceof Error ? { name: error.name, message: error.message, stack: error.stack } : String(error),
    storageTraceMessages,
    autosaveTraceMessages,
    freehandGeometryMessages,
    pageErrors,
    consoleErrors,
    failedRequests
  };
  const evidencePath = browserName === "chromium" ? "input-workspace-e2e.json" : `input-workspace-e2e-${browserName}.json`;
  await (await import("node:fs/promises")).writeFile(evidencePath, JSON.stringify(failureEvidence, null, 2))
    .catch(writeError => console.error("Could not write partial browser evidence:", writeError));
  console.error("PARTIAL_AUTOSAVE_EVIDENCE", JSON.stringify({
    autosaveTraceCount: autosaveTraceMessages.length,
    storageTraceCount: storageTraceMessages.length,
    freehandGeometryMessages,
    autosaveTail: autosaveTraceMessages.slice(-100),
    storageTail: storageTraceMessages.slice(-100)
  }));
  process.exitCode = 1;
} finally {
  await diagnosticPage.screenshot({ path: browserName === "chromium" ? "input-workspace-e2e.png" : `input-workspace-e2e-${browserName}.png`, fullPage: true })
    .then(() => { screenshot = true; }).catch(() => {});
  if (!screenshot) console.warn("Input workspace screenshot could not be captured");
  await browser.close();
  clearTimeout(suiteWatchdog);
}
