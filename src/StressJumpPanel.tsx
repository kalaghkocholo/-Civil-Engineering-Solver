import { useState } from "react";
import type { StressJumpDiagnostic, StressJumpRecord } from "./fem/stress-jump";

function stressText(value: number) {
  return (value / 1e6).toFixed(4);
}

export default function StressJumpPanel({ diagnostic, error }: {
  diagnostic: StressJumpDiagnostic | null;
  error: string | null;
}) {
  const [selectedIndex, setSelectedIndex] = useState(0);
  if (error) return <article className="panel stress-jump-panel"><div className="panel-title"><div><label>INTER-ELEMENT STRESS CHECK</label><h2>Stress-jump diagnostic unavailable</h2></div></div><p className="quality-warning">{error}</p></article>;
  if (!diagnostic) return null;
  const selected: StressJumpRecord | undefined = diagnostic.records[selectedIndex] ?? diagnostic.records[0];
  return <article className="panel stress-jump-panel">
    <div className="panel-title"><div><label>INTER-ELEMENT STRESS CHECK</label><h2>Stress discontinuity · {diagnostic.method.startsWith("CST") ? "CST" : "Q4"}</h2></div><small>{diagnostic.records.length} SHARED EDGES</small></div>
    <p className="hint">{diagnostic.note} Normalization floor: {(diagnostic.normalizationFloorPa / 1e6).toExponential(2)} MPa.</p>
    {diagnostic.records.length === 0 ? <p className="hint">No interior shared edges were found. Boundary edges are not included.</p> : <>
      <div className="stress-jump-layout">
        <div className="stress-jump-list" role="list" aria-label="Shared-edge stress jumps">
          {diagnostic.records.map((record, index) => <button type="button" role="listitem" key={record.elementA + ":" + record.elementB + ":" + record.edgeNodes.join("-")}
            className={index === selectedIndex ? "stress-jump-row selected" : "stress-jump-row"}
            onClick={() => setSelectedIndex(index)}>
            <span><strong>{record.elementA} ↔ {record.elementB}</strong><small>Edge {record.edgeNodes.join(" – ")}</small></span>
            <span><strong>{(record.jumpNorm / 1e6).toFixed(4)} MPa</strong><small>{(record.normalizedJump * 100).toFixed(2)}% normalized</small></span>
          </button>)}
        </div>
        {selected && <div className="stress-jump-detail">
          <div className="stress-jump-detail-heading"><strong>{selected.elementA} / {selected.elementB}</strong><small>Selected shared edge</small></div>
          <p>Physical midpoint: <strong>({selected.point.x.toPrecision(6)}, {selected.point.y.toPrecision(6)}) m</strong></p>
          <p>Shared nodes: <strong>{selected.edgeNodes.join(" – ")}</strong></p>
          <div className="stress-jump-values">
            <div><strong>{selected.elementA}</strong><small>σx {stressText(selected.stressA.sx)} MPa</small><small>σy {stressText(selected.stressA.sy)} MPa</small><small>τxy {stressText(selected.stressA.txy)} MPa</small><small>σz {stressText(selected.stressA.sz)} MPa</small></div>
            <div><strong>{selected.elementB}</strong><small>σx {stressText(selected.stressB.sx)} MPa</small><small>σy {stressText(selected.stressB.sy)} MPa</small><small>τxy {stressText(selected.stressB.txy)} MPa</small><small>σz {stressText(selected.stressB.sz)} MPa</small></div>
          </div>
          <div className="stress-jump-summary"><span>Tensor jump norm</span><strong>{(selected.jumpNorm / 1e6).toFixed(5)} MPa</strong><span>Normalized jump</span><strong>{(selected.normalizedJump * 100).toFixed(3)}%</strong></div>
        </div>}
      </div>
    </>}
    <p className="hint">Values are one-sided element stresses at the same physical edge midpoint. They are intentionally not averaged. A large jump can be affected by mesh size, material interfaces, loading, singularities and element formulation; no universal pass/fail threshold is implied.</p>
  </article>;
}
