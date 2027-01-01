import {
  TRUSS_CONDITION_FAIL,
  TRUSS_CONDITION_RAW_WARN,
  TRUSS_CONDITION_WARN,
} from "../solver";

export type TrussConditionScreening = {
  rawStatus: "unavailable" | "warning" | "below-warning";
  scaledStatus: "failed" | "warning" | "below-warning";
};

/** Raw conditioning is informational; Jacobi-scaled conditioning screens solve reliability. */
export function assessTrussCondition(raw: number, scaled: number): TrussConditionScreening {
  return {
    rawStatus: !Number.isFinite(raw) ? "unavailable"
      : raw >= TRUSS_CONDITION_RAW_WARN ? "warning" : "below-warning",
    scaledStatus: !Number.isFinite(scaled) || scaled >= TRUSS_CONDITION_FAIL ? "failed"
      : scaled >= TRUSS_CONDITION_WARN ? "warning" : "below-warning",
  };
}
