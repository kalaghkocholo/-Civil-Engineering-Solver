/**
 * Computes a least-squares observed order from positive error measurements.
 *
 * The caller supplies characteristic mesh sizes h (strictly decreasing) and
 * corresponding positive errors. This is a diagnostic fit, not a convergence
 * certificate: users must ensure the meshes represent the same problem and
 * that the sequence is in an asymptotic refinement regime.
 */
export type ObservedOrderResult = {
  order: number;
  rSquared: number;
  levels: number;
  fittedErrors: number[];
};

/**
 * Fits log(error) = intercept + order * log(h).
 * At least three levels are required; two-point slopes are too fragile for
 * reporting an observed order as a study diagnostic.
 */
export function computeObservedOrder(
  meshSizes: number[],
  errors: number[]
): ObservedOrderResult {
  if (!Array.isArray(meshSizes) || !Array.isArray(errors)
    || meshSizes.length !== errors.length || meshSizes.length < 3) {
    throw new Error("Observed-order calculation requires at least three paired mesh sizes and errors.");
  }
  if (meshSizes.some(value => !Number.isFinite(value) || value <= 0)
    || errors.some(value => !Number.isFinite(value) || value <= 0)) {
    throw new Error("Observed-order calculation requires finite, strictly positive mesh sizes and errors.");
  }
  for (let index = 1; index < meshSizes.length; index++) {
    if (!(meshSizes[index] < meshSizes[index - 1])) {
      throw new Error("Observed-order mesh sizes must strictly decrease at every refinement level.");
    }
  }

  const x = meshSizes.map(Math.log);
  const y = errors.map(Math.log);
  const meanX = x.reduce((sum, value) => sum + value, 0) / x.length;
  const meanY = y.reduce((sum, value) => sum + value, 0) / y.length;
  const sxx = x.reduce((sum, value) => sum + (value - meanX) ** 2, 0);
  if (!(sxx > 0) || !Number.isFinite(sxx)) {
    throw new Error("Observed-order mesh sizes do not define a numerically resolvable refinement range.");
  }
  const sxy = x.reduce((sum, value, index) => sum + (value - meanX) * (y[index] - meanY), 0);
  const order = sxy / sxx;
  const intercept = meanY - order * meanX;
  const fittedErrors = x.map(value => Math.exp(intercept + order * value));
  const total = y.reduce((sum, value) => sum + (value - meanY) ** 2, 0);
  const residual = y.reduce((sum, value, index) => sum + (value - (intercept + order * x[index])) ** 2, 0);
  const rSquared = total <= Number.EPSILON
    ? (residual <= Number.EPSILON ? 1 : 0)
    : Math.max(0, Math.min(1, 1 - residual / total));

  if (![order, rSquared, ...fittedErrors].every(Number.isFinite)) {
    throw new Error("Observed-order fit produced a non-finite result.");
  }
  return { order, rSquared, levels: meshSizes.length, fittedErrors };
}
