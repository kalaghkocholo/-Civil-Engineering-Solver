import type { Q4StressErrorEstimate } from "./fem/q4-stress-error";
export default function Q4StressErrorPanel({estimate}:{estimate:Q4StressErrorEstimate|null}) {
 if(!estimate)return null;
 return <article className="panel results">
  <div className="panel-title"><div><label>POST-PROCESSING / RECOVERY-BASED ERROR INDICATOR</label><h2>Q4 stress energy error</h2></div><small className="success">ESTIMATED</small></div>
  <div className="metrics">
   <div className="metric"><label>GLOBAL RELATIVE INDICATOR</label><strong>{(estimate.globalRelativeError*100).toFixed(3)}<small> %</small></strong></div>
   <div className="metric"><label>ERROR ENERGY NORM</label><strong>{estimate.totalErrorEnergy.toExponential(3)}</strong></div>
   <div className="metric"><label>RECOVERED ENERGY NORM</label><strong>{estimate.totalRecoveredEnergy.toExponential(3)}</strong></div>
   <div className="metric"><label>ELEMENTS</label><strong>{estimate.elements.length}</strong></div>
  </div>
  <div className="result-table continuum-result-table"><div className="result-head"><span>ELEMENT</span><span>ERROR ENERGY</span><span>RECOVERED ENERGY</span><span>RELATIVE INDICATOR</span></div>
   {estimate.elements.map(row=><div className="result-row" key={row.elementId}><strong>{row.elementId}</strong><span>{row.errorEnergy.toExponential(3)}</span><span>{row.recoveredEnergy.toExponential(3)}</span><span>{(row.relativeError*100).toFixed(3)}%</span></div>)}
  </div>
  <p className="disclaimer">NOT A CERTIFIED ERROR BOUND <span>{estimate.note}</span></p>
 </article>;
}
