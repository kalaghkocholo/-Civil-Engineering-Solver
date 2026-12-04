import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { chromium, firefox, webkit } from "playwright";

const browserName = process.env.CIVIL_Q4_BROWSER ?? "chromium";
const browserType = { chromium, firefox, webkit }[browserName];
if (!browserType) throw new Error("Unsupported browser engine: " + browserName);
const skipResourceBenchmark = process.env.CIVIL_Q4_SKIP_RESOURCE_BENCHMARK === "1";
const browser = await browserType.launch({
  headless: true,
  ...(browserName === "chromium"
    ? { args: ["--no-sandbox", "--disable-dev-shm-usage", "--enable-precise-memory-info"] }
    : {})
});
let chromiumSampleTimer = null;
try {
  const page = await browser.newPage();
  const pageErrors = [];
  const chromiumMemorySamples = new Map();
  let activeChromiumSample = null;

  function sampleChromiumProcessMemory() {
    const listing = execFileSync("ps", ["-eo", "pid=,rss=,args="], { encoding: "utf8" });
    let rssBytes = 0;
    let pssBytes = 0;
    let pssAvailable = true;
    let processCount = 0;
    for (const line of listing.split("\n")) {
      const match = line.trim().match(/^(\d+)\s+(\d+)\s+(.+)$/);
      if (!match) continue;
      const pid = Number(match[1]);
      const args = match[3];
      if (!/\/chrome-linux64\/chrome(?:\s|$)|\/chrome-headless-shell-linux64\/chrome-headless-shell(?:\s|$)/.test(args)) continue;
      rssBytes += Number(match[2]) * 1024;
      processCount += 1;
      try {
        const rollup = readFileSync("/proc/" + pid + "/smaps_rollup", "utf8");
        const pss = rollup.match(/^Pss:\s+(\d+)\s+kB$/m);
        if (pss) pssBytes += Number(pss[1]) * 1024;
        else pssAvailable = false;
      } catch {
        pssAvailable = false;
      }
    }
    if (activeChromiumSample && processCount > 0) {
      activeChromiumSample.peakRssBytes = Math.max(activeChromiumSample.peakRssBytes, rssBytes);
      activeChromiumSample.processCountPeak = Math.max(activeChromiumSample.processCountPeak, processCount);
      if (pssAvailable) {
        activeChromiumSample.peakPssBytes = Math.max(activeChromiumSample.peakPssBytes ?? 0, pssBytes);
      } else {
        activeChromiumSample.pssAvailable = false;
      }
    }
  }

  if (!skipResourceBenchmark) {
    await page.exposeFunction("reportQ4ResourceBenchmarkPhase", (phase, divisions) => {
      if (phase === "start") {
        if (activeChromiumSample) throw new Error("A Chromium resource benchmark phase is already active.");
        activeChromiumSample = {
          divisions,
          peakRssBytes: 0,
          peakPssBytes: null,
          pssAvailable: true,
          processCountPeak: 0
        };
        sampleChromiumProcessMemory();
        chromiumSampleTimer = setInterval(sampleChromiumProcessMemory, 25);
        return;
      }
      if (phase !== "end" || !activeChromiumSample || activeChromiumSample.divisions !== divisions) {
        throw new Error("Chromium resource benchmark phase end did not match its active mesh.");
      }
      clearInterval(chromiumSampleTimer);
      chromiumSampleTimer = null;
      sampleChromiumProcessMemory();
      chromiumMemorySamples.set(divisions, { ...activeChromiumSample });
      activeChromiumSample = null;
    });
  }

  page.on("pageerror", error => pageErrors.push(error.message));
  page.on("console", message => {
    if (message.type() === "error") pageErrors.push(message.text());
  });
  const origin = process.env.CIVIL_Q4_SMOKE_ORIGIN ?? "http://127.0.0.1:4173";
  const basePath = process.env.CIVIL_Q4_SMOKE_BASE_PATH ?? "/";
  const normalizedBasePath = basePath.endsWith("/") ? basePath : basePath + "/";
  const smokeUrl = new URL(
    normalizedBasePath + "rust/wasm-q4-prototype/browser-smoke.html",
    origin
  );
  if (skipResourceBenchmark) smokeUrl.searchParams.set("skipResourceBenchmark", "1");
  const response = await page.goto(smokeUrl.href, { waitUntil: "domcontentloaded" });
  assert.equal(response?.status(), 200, "Production browser smoke page must return HTTP 200.");
  if (process.env.CIVIL_Q4_REQUIRE_CSP === "1") {
    const csp = response?.headers()["content-security-policy"] ?? "";
    assert.ok(csp.includes("script-src 'self' 'wasm-unsafe-eval'"),
      "Vercel CSP must allow same-origin scripts and WebAssembly compilation.");
    assert.ok(csp.includes("worker-src 'self'"),
      "Vercel CSP must allow the same-origin module Worker.");
    assert.ok(csp.includes("connect-src 'self'"),
      "Vercel CSP must allow same-origin WASM module loading.");
  }
  await page.waitForFunction(
    () => document.body.dataset.status === "passed" || document.body.dataset.status === "failed",
    null,
    { timeout: 180_000 }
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
  assert.equal(envelopes.resourceBenchmark === null, skipResourceBenchmark);
  if (!skipResourceBenchmark) {
    assert.equal(envelopes.resourceBenchmark.measurements.length, 4);
    const matchedEngineComparisons = envelopes.resourceBenchmark.measurements
      .map(measurement => measurement.engineComparison)
      .filter(Boolean);
    assert.equal(matchedEngineComparisons.length, 3,
      "Matched Rust/TypeScript sparse-direct comparisons are required at 8x8, 16x16 and 24x24.");
    for (const comparison of matchedEngineComparisons) {
      assert.equal(comparison.sameModelAndLoads, true);
      assert.equal(comparison.sampleCount, 7);
      assert.ok(comparison.parityComparedQuantities >= 50);
      assert.ok(comparison.maximumNormalizedParityDifference <= 1,
        "Matched sparse-direct engines exceeded cross-engine numerical tolerances.");
      assert.ok(comparison.typescriptRelativeResidual <= 1e-8);
      assert.ok(comparison.typescriptSolveMsP95NearestRank >= comparison.typescriptSolveMsMedian);
      assert.ok(comparison.rustSolverRuntimeMsP95NearestRank >= comparison.rustSolverRuntimeMsMedian);
      assert.ok(comparison.rustWorkerRoundTripMsP95NearestRank >= comparison.rustWorkerRoundTripMsMedian);
      assert.ok(comparison.timingScopeNote.includes("do not infer a single speedup ratio"));
    }
  }
  assert.equal(envelopes.multiElement?.status, "completed");
  assert.equal(envelopes.multiElement.results.displacements.length, 9);
  assert.equal(envelopes.multiElement.results.stresses.length, 16);
  assert.equal(envelopes.multiElement.results.strains.length, 16);
  assert.equal(envelopes.multiElement.results.elementResults.length, 4);
  assert.ok(envelopes.multiElement.results.elementResults.every(element =>
    element.integrationPoints.length === 4));
  assert.equal(envelopes.distortedMesh?.status, "completed");
  assert.equal(envelopes.distortedMesh.results.displacements.length, 9);
  assert.equal(envelopes.distortedMesh.results.stresses.length, 16);
  assert.equal(envelopes.distortedMesh.results.strains.length, 16);
  assert.equal(envelopes.distortedMesh.results.elementResults.length, 4);
  assert.ok(envelopes.distortedMesh.results.elementResults.every(element =>
    element.integrationPoints.length === 4));
  assert.equal(envelopes.twoMaterialInterface?.status, "completed");
  assert.equal(envelopes.twoMaterialInterface.results.displacements.length, 9);
  assert.equal(envelopes.twoMaterialInterface.results.stresses.length, 16);
  assert.equal(envelopes.twoMaterialInterface.results.strains.length, 16);
  assert.equal(envelopes.twoMaterialInterface.results.elementResults.length, 4);
  assert.ok(envelopes.twoMaterialInterface.results.elementResults.every(element =>
    element.integrationPoints.length === 4));
  assert.equal(envelopes.combinedLoads?.status, "completed");
  assert.equal(envelopes.combinedLoads.results.displacements.length, 4);
  assert.equal(envelopes.combinedLoads.results.stresses.length, 4);
  assert.equal(envelopes.crossEngineParity.length, 7,
    "Four single-element cases plus regular, distorted and mesh-aligned two-material multi-element parity cases are required.");
  for (const parity of envelopes.crossEngineParity) {
    assert.ok(parity.comparedQuantities >= 50,
      "Each cross-engine case must compare displacements, reactions, Gauss states, energy and equilibrium.");
    assert.ok(parity.maximumNormalizedDifference <= 1,
      "A Rust/TypeScript parity comparison exceeded its stated absolute/relative tolerance.");
  }

  let resourceEvidence = null;
  if (!skipResourceBenchmark) {
    const measurements = envelopes.resourceBenchmark.measurements.map(measurement => {
      const memory = chromiumMemorySamples.get(measurement.divisions);
      assert.ok(memory && memory.peakRssBytes > 0,
        "Chromium RSS was not sampled for " + measurement.divisions + "x" + measurement.divisions);
      assert.ok(memory.processCountPeak > 0);
      assert.ok(measurement.estimatedMemoryBytes <= measurement.maxMemoryBudgetBytes);
      assert.ok(measurement.peakWasmLinearMemoryBytes <= measurement.maxWasmLinearMemoryBytes);
      assert.ok(measurement.runtimeMsP95NearestRank >= measurement.runtimeMsMedian);
      assert.ok(measurement.wallClockMsP95NearestRank >= measurement.wallClockMsMedian);
      return {
        ...measurement,
        chromiumProcessRssSumPeakBytes: memory.peakRssBytes,
        chromiumProcessPssSumPeakBytes: memory.pssAvailable ? memory.peakPssBytes : null,
        chromiumProcessCountPeak: memory.processCountPeak
      };
    });

    resourceEvidence = {
      ...envelopes.resourceBenchmark,
      crossEngineParity: envelopes.crossEngineParity,
      environment: {
        browserEngine: browserName,
        browserVersion: browser.version(),
        userAgent: await page.evaluate(() => navigator.userAgent),
        chromiumProcessMemoryMethod: "25 ms sampling of Chromium process-tree RSS sum and /proc/<pid>/smaps_rollup PSS sum; RSS sum may double-count shared pages"
      },
      measurements
    };
    const evidencePath = process.env.Q4_RESOURCE_BENCHMARK_EVIDENCE_PATH;
    if (evidencePath) {
      mkdirSync(path.dirname(evidencePath), { recursive: true });
      writeFileSync(evidencePath, JSON.stringify(resourceEvidence, null, 2));
    }
  }
  console.log("Q4_CROSS_ENGINE_PARITY_JSON=" + JSON.stringify(envelopes.crossEngineParity));
  if (resourceEvidence) {
    console.log("Q4_RESOURCE_BENCHMARK_EVIDENCE_JSON=" + JSON.stringify(resourceEvidence));
  }
  console.log(`Real ${browserName} browser Worker contract smoke passed.`);
} finally {
  if (chromiumSampleTimer) clearInterval(chromiumSampleTimer);
  await browser.close();
}
