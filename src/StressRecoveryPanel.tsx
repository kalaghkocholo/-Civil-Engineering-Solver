import { useState } from "react";
import type { StressRecoveryResult } from "./fem/stress-recovery";

export default function StressRecoveryPanel({ recovery, family, method, onMethodChange }:{recovery:StressRecoveryResult|null;family:"CST"|"Q4";method?:"average"|"spr";onMethodChange?:(method:"average"|"spr")=>void}) {
  const [view,setView]=useState<"element"|"averaged">("averaged");
  if(!recovery)return null;
  const q4=family==="Q4";
  const selected=view==="averaged"?"averagedState":"elementState";
  const spr=q4&&recovery.method==="Q4-linear-polynomial-SPR";\n  const title=view==="averaged"?(spr?"SPR nodal patch recovery":"Material-partitioned nodal average"):q4?"Element-nodal extrapolation":"Element-constant stress";
  return <article className="panel results stress-recovery-panel">
    <div className="panel-title"><div><label>POST-PROCESSING / STRESS RECOVERY</label><h2>Nodal stress recovery · {family}</h2></div><small className="success">RECOVERED</small></div>
    <p className="hint">{q4?(recovery.method==="Q4-linear-polynomial-SPR"?"Raw Gauss-point stress/strain components are fitted with a weighted first-order polynomial over each node-centred patch.":"Four Gauss-point tensor components are extrapolated to each element corner."):"CST stress and strain are constant inside each element; element values are transferred to its corner nodes."} Select the displayed recovery stage. The original integration-point values remain available in the solver output above.</p>
    <div className="contour-controls">
      {q4 && onMethodChange && <label>RECOVERY ALGORITHM<select value={method??"average"} onChange={event=>onMethodChange(event.target.value as "average"|"spr")}><option value="average">Gauss extrapolation + region average</option><option value="spr">Linear-polynomial SPR (least squares)</option></select></label>}
      <label>DISPLAY METHOD<select value={view} onChange={event=>setView(event.target.value as "element"|"averaged")}>
        <option value="element">{q4?"Extrapolated per-element nodal values":"Element-constant values at nodes"}</option>
        <option value="averaged">{spr?"SPR recovered nodal values":"Area-weighted nodal average"}</option>
      </select></label>
      <div className="legend"><span>{title}</span><strong>{spr?"Max SPR recovery delta":"Max smoothing delta"}: {(recovery.maxSmoothingDeltaNorm/1e6).toExponential(3)} MPa</strong></div>
    </div>
    <div className="result-table continuum-result-table">
      <div className="result-head"><span>NODE / ELEMENT</span><span>MATERIAL</span><span>σX · MPa</span><span>σY · MPa</span><span>τXY · MPa</span><span>σZ · MPa</span><span>VON MISES · MPa</span><span>Δ RECOVERY</span></div>
      {recovery.contributions.map((item,index)=>{
        const state=item[selected];
        return <div className="result-row" key={item.elementId+"-"+item.nodeId+"-"+index}>
          <strong>{item.nodeId} / {item.elementId}</strong><span>{item.materialId} · {item.regionId}</span>
          <span>{(state.stress.sx/1e6).toFixed(4)}</span><span>{(state.stress.sy/1e6).toFixed(4)}</span>
          <span>{(state.stress.txy/1e6).toFixed(4)}</span><span>{(state.stress.sz/1e6).toFixed(4)}</span>
          <span>{(state.stress.vonMises/1e6).toFixed(4)}</span>
          <span>{(item.smoothingDeltaNorm/1e6).toExponential(2)}</span>
        </div>;
      })}
    </div>
    <p className="disclaimer">RECOVERY LIMITATIONS <span>{recovery.note} Averaging is restricted to edge-connected regions passing a normalized tensor-stress-jump heuristic; inspect region IDs and the one-sided values. The threshold is not an error estimator.</span></p>
  </article>;
}
