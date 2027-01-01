import type { ReactNode } from "react";

export type EngineeringReportTable = {
  title: string;
  columns: string[];
  rows: string[][];
};

export type EngineeringRunProvenance = {
  runId: string | null;
  requestHash: string | null;
  modelHash?: string | null;
  modelRevisionId: string;
  engineId: string | null;
  engineVersion: string | null;
  formulation: string;
  algorithm: string | null;
  qualificationStatus: string;
  resultValidationOutcome: string;
  condRaw: number | null;
  condScaled: number | null;
  conditioningStatus: string;
  rawConditioningStatus: string;
  rMemberMax: number | null;
  rU: number | null;
  worstMemberId: string | null;
  physicalValidityStatus: string;
  timestamp: string;
  unitsLabel?: string;
  analysisScope?: string;
};

export default function EngineeringReport({
  title,
  subtitle,
  generatedAt,
  summary,
  tables,
  notes,
  provenance,
  unitsLabel = "Internal units: SI"
}: {
  title: string;
  subtitle: string;
  generatedAt: string;
  summary: string[];
  tables: EngineeringReportTable[];
  notes: ReactNode;
  provenance?: EngineeringRunProvenance;
  unitsLabel?: string;
}) {
  return <section className="engineering-print-report" aria-label="Engineering analysis report">
    <header className="report-header">
      <div className="report-brand">CIVIL ENGINEERING SOLVER</div>
      <h1>{title}</h1>
      <p>{subtitle}</p>
      <small>Generated: {generatedAt} · {unitsLabel}</small>
    </header>
    <section className="report-summary">
      <h2>Analysis summary</h2>
      <ul>{summary.map((item, index) => <li key={index}>{item}</li>)}</ul>
    </section>
    {provenance && <section className="report-summary">
      <h2>Execution identity and qualification</h2>
      <ul>
        <li>Run ID: {provenance.runId ?? "not executed"}</li>
        <li>Timestamp / decision time: {provenance.timestamp}</li>
        <li>Exact solver request SHA-256: {provenance.requestHash ?? "not generated — blocked before solver dispatch"}</li>
        {provenance.modelHash && <li>Model SHA-256: {provenance.modelHash}</li>}
        <li>Model revision: {provenance.modelRevisionId}</li>
        <li>Engine: {provenance.engineId ?? "not dispatched"} · version {provenance.engineVersion ?? "not available"}</li>
        <li>Formulation: {provenance.formulation} · algorithm: {provenance.algorithm ?? "not selected"}</li>
        <li>Units: {provenance.unitsLabel ?? "SI"} · analysis scope: {provenance.analysisScope ?? "2D linear-static truss"}</li>
        <li>Qualification: Experimental — NOT production-qualified</li>
        <li>Result validation: {provenance.resultValidationOutcome}</li>
        <li>cond_raw: {provenance.condRaw === null ? "not assessed" : provenance.condRaw.toExponential(4)} · {provenance.rawConditioningStatus} · raw warning is non-failing (threshold 1e12)</li>
        <li>cond_scaled: {provenance.condScaled === null ? "not assessed" : provenance.condScaled.toExponential(4)} · {provenance.conditioningStatus}</li>
        <li>r_member_max: {provenance.rMemberMax === null ? "not assessed" : provenance.rMemberMax.toExponential(4)}</li>
        <li>r_u: {provenance.rU === null ? "not assessed" : provenance.rU.toExponential(4)}</li>
        <li>Worst member: {provenance.worstMemberId ?? "not reported"} · physical validity: {provenance.physicalValidityStatus}</li>
      </ul>
      <p>These are execution diagnostics and screening outcomes, not certification or production qualification. Local records are not tamper-evident.</p>
    </section>}
    {tables.map((table, index) => <section className="report-table-section" key={index}>
      <h2>{table.title}</h2>
      <table>
        <thead><tr>{table.columns.map((column, columnIndex) => <th key={columnIndex}>{column}</th>)}</tr></thead>
        <tbody>{table.rows.map((row, rowIndex) => <tr key={rowIndex}>{row.map((cell, cellIndex) => <td key={cellIndex}>{cell}</td>)}</tr>)}</tbody>
      </table>
    </section>)}
    <section className="report-notes">
      <h2>Assumptions and limitations</h2>
      {notes}
      <p>Numerical residuals and equilibrium checks do not independently validate the physical model, boundary conditions, material data, mesh adequacy or suitability for a design code. This experimental solver output is not a substitute for independent engineering review or certified analysis.</p>
    </section>
    <footer>CES · Engineering analysis record · Page generated from the active local model and result state</footer>
  </section>;
}
