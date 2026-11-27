import type { ReactNode } from "react";

export type EngineeringReportTable = {
  title: string;
  columns: string[];
  rows: string[][];
};

export default function EngineeringReport({
  title,
  subtitle,
  generatedAt,
  summary,
  tables,
  notes
}: {
  title: string;
  subtitle: string;
  generatedAt: string;
  summary: string[];
  tables: EngineeringReportTable[];
  notes: ReactNode;
}) {
  return <section className="engineering-print-report" aria-label="Engineering analysis report">
    <header className="report-header">
      <div className="report-brand">CIVIL ENGINEERING SOLVER</div>
      <h1>{title}</h1>
      <p>{subtitle}</p>
      <small>Generated: {generatedAt} · Internal units: SI</small>
    </header>
    <section className="report-summary">
      <h2>Analysis summary</h2>
      <ul>{summary.map((item, index) => <li key={index}>{item}</li>)}</ul>
    </section>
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
