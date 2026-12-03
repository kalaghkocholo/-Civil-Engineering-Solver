import type { Q4StressErrorEstimate } from "./fem/q4-stress-error";
import { createQ4AdaptiveRefinementPlan } from "./fem/q4-adaptive-refinement";
export default function Q4StressErrorPanel({estimate}:{estimate:Q4StressErrorEstimate|null}) {
 if(!estimate)return null;
 const marking=createQ4AdaptiveRefinementPlan(estimate,.5);
 return <article className="panel results">
  <div className="panel-title"><div><label>POST-PROCESSING / RECOVERY-BASED ERROR INDICATOR</label><h2>Q4 stress energy error</h2></div><small>HEURISTIC · NOT CERTIFIED</small></div>
  <p className="disclaimer">EVIDENCE STATUS: {estimate.evidenceStatus.toUpperCase()} · GUARANTEED UPPER BOUND: {estimate.guaranteedUpperBound ? "YES" : "NO"} · ESTIMATOR: {estimate.estimatorId}</p>\n  <div className="metrics">
   <div className="metric"><label>GLOBAL RELATIVE INDICATOR</label><strong>{(estimate.globalRelativeError*100).toFixed(3)}<small> %</small></strong></div>
   <div className="metric"><label>ERROR ENERGY NORM</label><strong>{estimate.totalErrorEnergy.toExponential(3)}</strong></div>
   <div className="metric"><label>RECOVERED ENERGY NORM</label><strong>{estimate.totalRecoveredEnergy.toExponential(3)}</strong></div>
   <div className="metric"><label>ELEMENTS</label><strong>{estimate.elements.length}</strong></div>
  </div>
  <div className="result-table continuum-result-table"><div className="result-head"><span>ELEMENT</span><span>ERROR ENERGY</span><span>RECOVERED ENERGY</span><span>RELATIVE INDICATOR</span></div>
   {estimate.elements.map(row=><div className="result-row" key={row.elementId}><strong>{row.elementId}</strong><span>{row.errorEnergy.toExponential(3)}</span><span>{row.recoveredEnergy.toExponential(3)}</span><span>{(row.relativeError*100).toFixed(3)}%</span></div>)}
  </div>
  <section className="panel-subsection">
   <div className="panel-title"><div><label>ADAPTIVE MESH / DÖRFLER MARKING</label><h3>Suggested refinement regions</h3></div><small>{marking.selectedElementIds.length} MARKED</small></div>
   <p className="hint">Target: 50% of the squared element error indicator. Achieved: {(marking.achievedFraction*100).toFixed(2)}%.</p>
   <div className="result-table continuum-result-table"><div className="result-head"><span>ELEMENT</span><span>ERROR ENERGY</span><span>SHARE OF TOTAL</span><span>MARKING</span></div>
    {marking.rankedElements.map(row=><div className="result-row" key={row.elementId}><strong>{row.elementId}</strong><span>{row.errorEnergy.toExponential(3)}</span><span>{(row.contributionFraction*100).toFixed(2)}%</span><span>{row.selected?"Suggested":"Not marked"}</span></div>)}
   </div>
   <p className="disclaimer">MARKING PLAN ONLY <span>{marking.note}</span></p>
  </section>
  <section className="panel-subsection">
   <div className="panel-title"><div><label>ESTIMATOR SCOPE / LIMITATIONS</label><h3>Contributions not yet included</h3></div><small>{estimate.omittedContributions.length} OMITTED</small></div>
   {estimate.omittedContributions.length === 0
    ? <p className="hint">No omitted contribution categories are declared by this estimator version.</p>
    : <ul className="hint">{estimate.omittedContributions.map(item => <li key={item}>{({
      "boundary-traction-residual": "Neumann boundary-traction residual",
      "material-interface-traction-jump": "Traction jumps across material interfaces",
      "body-force-equilibrium-residual": "Element equilibrium / body-force residual",
      "singularity-and-data-oscillation": "Singularity treatment and data oscillation"
     } as const)[item]}</li>)}</ul>}
  </section>
  <p className="disclaimer">NOT A CERTIFIED ERROR BOUND <span>{estimate.note}</span></p>
 </article>;
}
