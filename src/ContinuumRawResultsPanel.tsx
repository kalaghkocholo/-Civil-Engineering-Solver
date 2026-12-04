import { useMemo, useState } from "react";
import {
  getContinuumIntegrationPointScalars,
  type ContinuumPostprocessView,
  type ContinuumScalarField
} from "./fem/solver-postprocess";

const RAW_FIELDS: Array<{
  value: Exclude<ContinuumScalarField, "ux" | "uy" | "displacement" | "rx" | "ry" | "reaction">;
  label: string;
  unit: string;
}> = [
  { value: "sx", label: "σx", unit: "Pa" },
  { value: "sy", label: "σy", unit: "Pa" },
  { value: "sz", label: "σz", unit: "Pa" },
  { value: "txy", label: "τxy", unit: "Pa" },
  { value: "principal1", label: "Principal stress 1", unit: "Pa" },
  { value: "principal2", label: "Principal stress 2", unit: "Pa" },
  { value: "vonMises", label: "Von Mises", unit: "Pa" },
  { value: "ex", label: "εx", unit: "1" },
  { value: "ey", label: "εy", unit: "1" },
  { value: "gammaXY", label: "γxy", unit: "1" }
];

function format(value: number | undefined): string {
  return value === undefined ? "—" : value.toExponential(5);
}

export default function ContinuumRawResultsPanel({ view }: { view: ContinuumPostprocessView | null }) {
  const [field, setField] = useState<(typeof RAW_FIELDS)[number]["value"]>("vonMises");
  const [page, setPage] = useState(0);
  const fieldDefinition = RAW_FIELDS.find(item => item.value === field)!;
  const samples = useMemo(() => view ? getContinuumIntegrationPointScalars(view, field) : [], [view, field]);
  const elementsById = useMemo(() => new Map((view?.elements ?? []).map(element => [element.id, element] as const)), [view]);
  const pageSize = 100;
  const pageCount = Math.max(1, Math.ceil(samples.length / pageSize));
  const activePage = Math.min(page, pageCount - 1);
  const visibleSamples = samples.slice(activePage * pageSize, (activePage + 1) * pageSize);
  if (!view) return null;

  const solver = view.solverDiagnostics;
  return <section className="contract-results-panel" aria-label="Normalized continuum solver results">
    <div className="contract-results-heading">
      <div>
        <span className="eyebrow">SOLVER CONTRACT V1 · NORMALIZED RESULT VIEW</span>
        <h3>Raw integration-point results</h3>
        <p>{view.family.toUpperCase()} · {view.formulation} · {view.elements.length} elements · {samples.length} raw samples</p>
      </div>
      <label className="contract-field-select">DISPLAY FIELD
        <select value={field} onChange={event => setField(event.currentTarget.value as typeof field)}>
          {RAW_FIELDS.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
        </select>
      </label>
    </div>
    <div className="contract-result-metadata">
      <span><b>Engine</b>{view.provenance.engineId} / {view.provenance.engineVersion}</span>
      <span><b>Solver</b>{solver.method}</span>
      <span><b>Relative residual</b>{format(solver.relativeResidual)}</span>
      <span><b>Runtime</b>{solver.runtimeMs.toFixed(2)} ms</span>
      <span><b>Force imbalance</b>{view.equilibrium ? format(view.equilibrium.relativeForceImbalance) : "—"}</span>
      {solver.estimatedMemoryBytes !== undefined && <span><b>Estimated working set</b>{(solver.estimatedMemoryBytes / 1024 / 1024).toFixed(2)} MiB · preflight</span>}
      {solver.peakWasmLinearMemoryBytes !== undefined && <span><b>WASM linear-memory high-water</b>{(solver.peakWasmLinearMemoryBytes / 1024 / 1024).toFixed(2)} MiB</span>}
      {view.solverSelection?.resourceBudget && <span><b>Resource admission</b>{view.solverSelection.resourceBudget.status} · {view.solverSelection.resourceBudget.algorithm}</span>}
      <span><b>Request</b>{view.requestId}</span>
    </div>
    <div className="contract-result-table-wrap">
      <table className="contract-result-table">
        <thead><tr>
          <th>ELEMENT</th><th>POINT</th><th>ξ</th><th>η</th><th>X · m</th><th>Y · m</th>
          <th>DET J</th><th>{fieldDefinition.label} · {fieldDefinition.unit}</th>
        </tr></thead>
        <tbody>
          {visibleSamples.map(sample => {
            const element = elementsById.get(sample.elementId)!;
            const point = element.integrationPoints[sample.pointIndex];
            return <tr key={sample.elementId + ":" + sample.pointIndex}>
              <td>{sample.elementId}</td><td>{sample.pointIndex + 1}</td>
              <td>{format(point.naturalCoordinates?.xi)}</td><td>{format(point.naturalCoordinates?.eta)}</td>
              <td>{format(point.position?.x)}</td><td>{format(point.position?.y)}</td>
              <td>{format(point.jacobianDeterminant)}</td><td>{format(sample.value)}</td>
            </tr>;
          })}
        </tbody>
      </table>
    </div>
    {pageCount > 1 && <div className="contract-results-pagination"><span>Rows {activePage * pageSize + 1}–{Math.min((activePage + 1) * pageSize, samples.length)} of {samples.length}</span><div><button type="button" disabled={activePage === 0} onClick={() => setPage(current => Math.max(0, current - 1))}>Previous</button><button type="button" disabled={activePage >= pageCount - 1} onClick={() => setPage(current => Math.min(pageCount - 1, current + 1))}>Next</button></div></div>}
    <p className="contract-results-note">
      Values in this table are the solver's raw integration-point samples in SI units. No nodal extrapolation,
      averaging, smoothing or contour interpolation is applied here. Element-level contour reductions and
      recovered nodal fields are separate display/recovery operations.
    </p>
  </section>;
}
