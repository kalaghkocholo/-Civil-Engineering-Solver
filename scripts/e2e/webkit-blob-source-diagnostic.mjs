import { webkit } from "playwright";

const browser = await webkit.launch({ headless: true });
const page = await browser.newPage();
const baseUrl = process.env.BASE_URL ?? "http://127.0.0.1:4174";

try {
  await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
  const results = await page.evaluate(async () => {
    const sourceBytes = new TextEncoder().encode("%PDF-1.4\\n% input workspace browser test\\n");
    const file = new File([sourceBytes], "fixture.pdf", { type: "application/pdf" });
    const blob = new Blob([sourceBytes], { type: "application/pdf" });
    const cases = [
      { name: "picker-file", data: file, expectedBytes: sourceBytes.byteLength },
      { name: "blob", data: blob, expectedBytes: sourceBytes.byteLength },
      { name: "arraybuffer", data: sourceBytes.buffer.slice(0), expectedBytes: sourceBytes.byteLength },
      { name: "uint8array", data: sourceBytes.slice(), expectedBytes: sourceBytes.byteLength },
    ];
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("civil-webkit-blob-source-diagnostic", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("assets", { keyPath: "id" });
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const results = [];
    for (const testCase of cases) {
      const writeResult = await new Promise(resolve => {
        const tx = db.transaction("assets", "readwrite");
        const request = tx.objectStore("assets").put({
          id: testCase.name, data: testCase.data, expectedBytes: testCase.expectedBytes,
        });
        let requestError = null;
        request.onerror = () => { requestError = { name: request.error?.name, message: request.error?.message }; };
        tx.oncomplete = () => resolve({ transaction: "complete", requestError });
        tx.onabort = () => resolve({ transaction: "abort", requestError: requestError ?? { name: tx.error?.name, message: tx.error?.message } });
        tx.onerror = () => {};
      });
      let readback = null;
      if (writeResult.transaction === "complete") {
        readback = await new Promise(resolve => {
          const tx = db.transaction("assets", "readonly");
          const request = tx.objectStore("assets").get(testCase.name);
          request.onsuccess = () => {
            const value = request.result?.data;
            const byteLength = value instanceof Blob ? value.size
              : value instanceof ArrayBuffer ? value.byteLength
              : ArrayBuffer.isView(value) ? value.byteLength
              : null;
            resolve({ found: Boolean(request.result), constructor: value?.constructor?.name ?? null, byteLength });
          };
          request.onerror = () => resolve({ error: request.error?.message ?? "read failed" });
        });
      }
      results.push({ name: testCase.name, inputConstructor: testCase.data.constructor?.name, expectedBytes: testCase.expectedBytes, ...writeResult, readback });
    }
    db.close();
    return results;
  });
  console.log("WEBKIT_BLOB_SOURCE_DIAGNOSTIC " + JSON.stringify(results));
} catch (error) {
  console.log("WEBKIT_BLOB_SOURCE_DIAGNOSTIC_ERROR " + JSON.stringify({
    name: error?.name ?? "Error", message: error?.message ?? String(error),
  }));
} finally {
  await browser.close();
}
