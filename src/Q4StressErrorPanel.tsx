import type { Q4StressErrorEstimate } from "./fem/q4-stress-error";
import { createQ4AdaptiveRefinementPlan } from "./fem/q4-adaptive-refinement";

export default function Q4StressErrorPanel({estimate}:{estimate:Q4StressErrorEstimate|null}) {
 if(!estimate)return null;
 const marking=createQ4AdaptiveRefinementPlan(estimate,.5);
 const energy=(value:number|undefined)=>(value ?? 0).toExponential(3);
 const omittedLabels:Record<Q4StressErrorEstimate["omittedContributions"][number],string>={
  "singularity-and-data-oscillation":"Singularity treatment and data oscillation",
  "equilibrated-stress-reconstruction":"Locally equilibrated H(div) stress reconstruction",
  "computable-reliability-constant":"A computable reliability constant / certified bound"
 };
 return <article className="panel results">
  <div className="panel-title"><div><label>POST-PROCESSING / SPR + RESIDUAL ERROR INDICATOR</label><h2>Q4 stress energy error</h2></div><small>HEURISTIC · NOT CERTIFIED</small></div>
  <p className="disclaimer">EVIDENCE STATUS: {estimate.evidenceStatus.toUpperCase()} · GUARANTEED UPPER BOUND: {estimate.guaranteedUpperBound ? "YES" : "NO"} · ESTIMATOR: {estimate.estimatorId}</p>
  <div className="metrics">
   <div className="metric"><label>GLOBAL RELATIVE INDICATOR</label><strong>{estimate.relativeIndicatorStatus === "defined" ? (estimate.globalRelativeError*100).toFixed(3) : "N/A"}<small>{estimate.relativeIndicatorStatus === "defined" ? " %" : " zero recovered energy"}</small></strong></div>
   <div className="metric"><label>COMBINED INDICATOR ENERGY</label><strong>{estimate.totalErrorEnergy.toExponential(3)}</strong></div>
   <div className="metric"><label>RECOVERED ENERGY NORM</label><strong>{estimate.totalRecoveredEnergy.toExponential(3)}</strong></div>
   <div className="metric"><label>ELEMENTS</label><strong>{estimate.elements.length}</strong></div>
  </div>
  <div className="result-table continuum-result-table q4-residual-breakdown">
   <div className="result-head"><span>ELEMENT</span><span>SPR</span><span>ELEMENT EQ.</span><span>INTERIOR JUMP</span><span>MATERIAL JUMP</span><span>BOUNDARY</span><span>COMBINED</span></div>
   {estimate.elements.map(row=><div className="result-row" key={row.elementId}>
    <strong>{row.elementId}</strong><span>{energy(row.recoveryErrorEnergy)}</span>
    <span>{energy(row.elementEquilibriumEnergy)}</span><span>{energy(row.equilibriumJumpEnergy)}</span>
    <span>{energy(row.materialInterfaceJumpEnergy)}</span><span>{energy(row.boundaryTractionEnergy)}</span>
    <span>{energy(row.errorEnergy)}</span>
   </div>)}
  </div>
  <section className="panel-subsection">
   <div className="panel-title"><div><label>ADAPTIVE MESH / DÖRFLER MARKING</label><h3>Suggested refinement regions</h3></div><small>{marking.selectedElementIds.length} MARKED</small></div>
   <p className="hint">Target: 50% of the squared combined element indicator. Achieved: {(marking.achievedFraction*100).toFixed(2)}%.</p>
   <div className="result-table continuum-result-table"><div className="result-head"><span>ELEMENT</span><span>COMBINED INDICATOR</span><span>SHARE OF TOTAL</span><span>MARKING</span></div>
    {marking.rankedElements.map(row=><div className="result-row" key={row.elementId}><strong>{row.elementId}</strong><span>{row.errorEnergy.toExponential(3)}</span><span>{(row.contributionFraction*100).toFixed(2)}%</span><span>{row.selected?"Suggested":"Not marked"}</span></div>)}
   </div>
   <p className="disclaimer">MARKING PLAN ONLY <span>{marking.note}</span></p>
  </section>
  <section className="panel-subsection">
   <div className="panel-title"><div><label>ESTIMATOR SCOPE / LIMITATIONS</label><h3>Contributions not yet included</h3></div><small>{estimate.omittedContributions.length} OMITTED</small></div>
   {estimate.omittedContributions.length === 0
    ? <p className="hint">No omitted contribution categories are declared by this estimator version.</p>
    : <ul className="hint">{estimate.omittedContributions.map(item=><li key={item}>{omittedLabels[item]}</li>)}</ul>}
  </section>
  <p className="disclaimer">NOT A CERTIFIED ERROR BOUND <span>{estimate.note}</span></p>
 </article>;
}
