import { assessSolverModelScope, type SolverAnalysis } from "./fem/solver-contract";

type SolverCapabilityGateProps = {
  analysis: SolverAnalysis;
  engineId: string;
  engineLabel: string;
  engineExperimental: boolean;
  allowExperimental: boolean;
  onAllowExperimentalChange: (enabled: boolean) => void;
  disabled?: boolean;
};

const scopeLabels = {
  "implemented-case-bounded": "IMPLEMENTED · CASE-BOUNDED",
  experimental: "EXPERIMENTAL CAPABILITY",
  unsupported: "UNSUPPORTED SCOPE",
  invalid: "INVALID ANALYSIS DEFINITION"
} as const;

/**
 * Shows the requested physics scope separately from the selected engine's
 * maturity status. Experimental execution always requires an explicit,
 * per-workspace user acknowledgement; the Registry independently enforces it.
 */
export default function SolverCapabilityGate({
  analysis,
  engineId,
  engineLabel,
  engineExperimental,
  allowExperimental,
  onAllowExperimentalChange,
  disabled = false
}: SolverCapabilityGateProps) {
  const assessment = assessSolverModelScope({ analysis });
  const capabilityExperimental = assessment.status === "experimental";
  const requiresOptIn = engineExperimental || capabilityExperimental;
  const blocked = assessment.status === "unsupported" || assessment.status === "invalid";

  return (
    <section className="solver-capability-gate" aria-live="polite">
      <div className="solver-capability-status">
        <strong>{scopeLabels[assessment.status]}</strong>
        <span>{engineExperimental ? "EXPERIMENTAL ENGINE" : "ENGINE NOT MARKED EXPERIMENTAL"}</span>
      </div>
      <p className="hint">
        Scope: {assessment.message}
      </p>
      <p className="hint">
        Engine: {engineLabel} ({engineId}). Engine maturity and model-scope status are separate checks.
        {capabilityExperimental ? " This element/formulation is itself experimental." : ""}
      </p>
      {assessment.reasons.length > 0 && (
        <p className="hint">Scope flags: {assessment.reasons.join(", ")}</p>
      )}
      {blocked ? (
        <p className="error" role="alert">This analysis is blocked before solver dispatch because its scope is invalid or unsupported.</p>
      ) : requiresOptIn ? (
        <label className="solver-capability-optin">
          <input
            type="checkbox"
            checked={allowExperimental}
            disabled={disabled}
            onChange={event => onAllowExperimentalChange(event.currentTarget.checked)}
          />
          I explicitly enable this experimental engine/capability for this analysis.
          This acknowledgement is not validation, qualification or approval for safety-critical design.
        </label>
      ) : (
        <p className="hint">No experimental opt-in is required for the declared engine and model scope. Intended-use qualification must still be checked separately.</p>
      )}
    </section>
  );
}
