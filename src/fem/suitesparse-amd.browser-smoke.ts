import { disposeSuiteSparseAmdWorker, orderSparseMatrixWithSuiteSparseAmd } from "./suitesparse-amd-wasm";

const resultElement = document.querySelector<HTMLPreElement>("#result");
if (!resultElement) throw new Error("AMD browser smoke result element is missing.");

function finish(status: "passed" | "failed", payload: unknown): void {
  document.body.dataset.status = status;
  resultElement!.textContent = JSON.stringify(payload);
}

const matrix = [
  new Map<number, number>([[0, 3]]),
  new Map<number, number>([[0, -1], [1, 4]]),
  new Map<number, number>([[1, -1], [2, 4]]),
  new Map<number, number>([[2, -1], [3, 3]])
];

try {
  const result = await orderSparseMatrixWithSuiteSparseAmd(matrix, { timeoutMs: 20_000 });
  const sorted = [...result.permutation].sort((a, b) => a - b);
  const valid = sorted.length === matrix.length
    && sorted.every((value, index) => value === index)
    && result.version === "3.3.4"
    && result.status === "ok";
  if (!valid) throw new Error("Browser AMD Worker returned an invalid ordering result.");
  finish("passed", {
    version: result.version,
    status: result.status,
    dimension: matrix.length,
    inputNonzeros: result.inputNonzeros,
    permutation: result.permutation,
    inversePermutation: result.inversePermutation,
    info: result.info
  });
} catch (error) {
  finish("failed", { error: error instanceof Error ? error.message : String(error) });
} finally {
  disposeSuiteSparseAmdWorker();
}
