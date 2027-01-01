import { describe, expect, it } from "vitest";
import { TRUSS_CONDITION_FAIL, TRUSS_CONDITION_RAW_WARN, TRUSS_CONDITION_WARN } from "../solver";
import { assessTrussCondition } from "./truss-condition-screening";

describe("truss condition screening boundaries", () => {
  it("treats raw stiffness contrast as a non-failing warning at and above 1e12", () => {
    expect(TRUSS_CONDITION_RAW_WARN).toBe(1e12);
    expect(assessTrussCondition(TRUSS_CONDITION_RAW_WARN - 1, 1).rawStatus).toBe("below-warning");
    expect(assessTrussCondition(TRUSS_CONDITION_RAW_WARN, 1).rawStatus).toBe("warning");
    expect(assessTrussCondition(TRUSS_CONDITION_RAW_WARN + 1, 1).rawStatus).toBe("warning");
    expect(assessTrussCondition(TRUSS_CONDITION_RAW_WARN + 1, 1).scaledStatus).toBe("below-warning");
  });
  it("applies scaled-condition warning and failure thresholds inclusively", () => {
    expect(assessTrussCondition(1, TRUSS_CONDITION_WARN - 1).scaledStatus).toBe("below-warning");
    expect(assessTrussCondition(1, TRUSS_CONDITION_WARN).scaledStatus).toBe("warning");
    expect(assessTrussCondition(1, TRUSS_CONDITION_FAIL - 1).scaledStatus).toBe("warning");
    expect(assessTrussCondition(1, TRUSS_CONDITION_FAIL).scaledStatus).toBe("failed");
    expect(assessTrussCondition(1, Number.POSITIVE_INFINITY).scaledStatus).toBe("failed");
  });
});
