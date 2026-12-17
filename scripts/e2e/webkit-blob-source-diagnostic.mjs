import { webkit } from "playwright";

const browser = await webkit.launch({ headless: true });
const page = await browser.newPage();
const results = [];

try {
  const baseUrl = process.env.BASE_URL ?? "http://127.0.0.1:4174";
  await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
  await page.evaluate(() => {
    const input = document.createElement("input");
    input.id = "upload";
    input.type = "file";
    document.body.append(input);
  });
  await page.locator("#upload").setInputFiles({
    name: "fixture.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4\n% input workspace browser test\n"),
  });

  const cases = await page.evaluate(async () => {
    const file = document.querySelector("#upload").files[0];
    const bytes = await file.arrayBuffer();
    const cases = [
      ["picker-file", file],
      ["blob-from-arraybuffer", new Blob([bytes], { type: file.type })],
      ["blob-from-uint8array-copy", new Blob([new Uint8Array(bytes).slice()], { type: file.type })],
      ["blob-from-string", new Blob(["%PDF-1.4\\n% input workspace browser test\\n"], { type: file.type })],
    ];
    const canvas = document.createElement("canvas");
    canvas.width = 2;
    canvas.height = 2;
    const canvasBlob = await new Promise((resolve, reject) =>
      canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("canvas.toBlob returned null")), "image/png"));
    cases.push(["canvas-to-blob", canvasBlob]);

    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("civil-webkit-blob-source-diagnostic", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("assets", { keyPath: "id" });
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });

    const results = [];
    for (const [name, blob] of cases) {
      const result = await new Promise(resolve => {
        const tx = db.transaction("assets", "readwrite");
        const request = tx.objectStore("assets").put({
          id: name, blob, size: blob.size, type: blob.type,
        });
        request.onsuccess = () => results.push({ name, phase: "request-success", size: blob.size, type: blob.type, constructor: blob.constructor?.name });
        request.onerror = () => results.push({ name, phase: "request-error", errorName: request.error?.name, errorMessage: request.error?.message, size: blob.size, type: blob.type, constructor: blob.constructor?.name });
        tx.oncomplete = () => resolve("transaction-complete");
        tx.onabort = () => resolve("transaction-abort");
        tx.onerror = () => resolve("transaction-error");
      });
      const entry = results[results.length - 1];
      if (entry) entry.transaction = result;
    }
    db.close();
    return results;
  });
  results.push(...cases);
  console.log("WEBKIT_BLOB_SOURCE_DIAGNOSTIC " + JSON.stringify(cases));
} catch (error) {
  console.log("WEBKIT_BLOB_SOURCE_DIAGNOSTIC_ERROR " + JSON.stringify({
    name: error?.name ?? "Error", message: error?.message ?? String(error),
  }));
} finally {
  await browser.close();
}
