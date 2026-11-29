import { computeObservedOrder, type ObservedOrderResult } from "../observed-order";
import { runQ4InglisEllipseBenchmark, type Q4InglisOptions, type Q4InglisStudy } from "./q4-inglis-ellipse";

export type Q4InglisResolution = { circumferentialDivisions: number; radialDivisions: number };
export type Q4InglisConvergenceLevel = {
  resolution: Q4InglisResolution;
  nearHoleCharacteristicSize: number;
  study: Q4InglisStudy;
};
export type Q4InglisDomainStudy = {
  halfWidth: number;
  levels: Q4InglisConvergenceLevel[];
  observedOrder: ObservedOrderResult | null;
};
export type Q4InglisDomainSensitivity = {
  resolution: Q4InglisResolution;
  comparisons: { halfWidth: number; rmsNormalizedError: number; absoluteDifferenceFromLargestDomain: number }[];
};
export type Q4InglisConvergenceStudy = {
  domains: Q4InglisDomainStudy[];
  domainSensitivity: Q4InglisDomainSensitivity[];
  referenceDomainHalfWidth: number;
  interpretation: string[];
};

/** Maximum edge length in the first annular Q4 layer; a measured local h, not a global element-count proxy. */
function nearHoleCharacteristicSize(a:number,b:number,nt:number,nr:number,halfWidth:number,radialBias:number):number {
  const points:{x:number;y:number}[]=[];
  for(let t=0;t<nt;t++){
    const theta=2*Math.PI*t/nt,c=Math.cos(theta),s=Math.sin(theta);
    const ellipseRadius=a*b/Math.sqrt((b*c)**2+(a*s)**2);
    const squareRadius=halfWidth/Math.max(Math.abs(c),Math.abs(s));
    const fraction=(1/nr)**radialBias;
    const radius=ellipseRadius+fraction*(squareRadius-ellipseRadius);
    points.push({x:radius*c,y:radius*s});
  }
  let maximum=0;
  for(let t=0;t<nt;t++){
    const next=(t+1)%nt;
    const theta=2*Math.PI*t/nt,c=Math.cos(theta),s=Math.sin(theta);
    const ellipseRadius=a*b/Math.sqrt((b*c)**2+(a*s)**2);
    const boundary={x:ellipseRadius*c,y:ellipseRadius*s};
    const radial=Math.hypot(points[t].x-boundary.x,points[t].y-boundary.y);
    const arc=Math.hypot(points[t].x-points[next].x,points[t].y-points[next].y);
    maximum=Math.max(maximum,radial,arc);
  }
  return maximum;
}

function validateStudyInputs(resolutions:Q4InglisResolution[],domains:number[]):void {
  if(!Array.isArray(resolutions)||resolutions.length<3)
    throw new Error("Inglis convergence study requires at least three mesh resolutions.");
  if(!Array.isArray(domains)||domains.length<2)
    throw new Error("Inglis domain sensitivity requires at least two outer-domain half-widths.");
  for(let i=0;i<resolutions.length;i++){
    const r=resolutions[i];
    if(!Number.isSafeInteger(r.circumferentialDivisions)||r.circumferentialDivisions<8||r.circumferentialDivisions%8!==0
      ||!Number.isSafeInteger(r.radialDivisions)||r.radialDivisions<2
      ||(i>0&&(r.circumferentialDivisions<=resolutions[i-1].circumferentialDivisions||r.radialDivisions<=resolutions[i-1].radialDivisions)))
      throw new Error("Inglis resolutions must be valid and strictly increase in both circumferential and radial divisions.");
  }
  if(domains.some(v=>!Number.isFinite(v)||v<=0)||domains.some((v,i)=>i>0&&v<=domains[i-1]))
    throw new Error("Inglis domain half-widths must be positive and strictly increasing.");
}

export function runQ4InglisConvergenceStudy(options:Q4InglisOptions={},resolutions:Q4InglisResolution[]=[
  {circumferentialDivisions:16,radialDivisions:4},
  {circumferentialDivisions:24,radialDivisions:6},
  {circumferentialDivisions:32,radialDivisions:8}
],domainHalfWidths:number[]=[4,8]):Q4InglisConvergenceStudy {
  validateStudyInputs(resolutions,domainHalfWidths);
  const a=options.semiMajorAxis??1,b=options.semiMinorAxis??0.5,radialBias=options.radialBias??2.5;
  const domains:Q4InglisDomainStudy[]=domainHalfWidths.map(halfWidth=>{
    const levels:Q4InglisConvergenceLevel[]=resolutions.map(resolution=>{
      const study=runQ4InglisEllipseBenchmark({...options,...resolution,halfWidth});
      return {resolution,nearHoleCharacteristicSize:nearHoleCharacteristicSize(a,b,resolution.circumferentialDivisions,
        resolution.radialDivisions,halfWidth,radialBias),study};
    });
    const hs=levels.map(level=>level.nearHoleCharacteristicSize);
    const errors=levels.map(level=>level.study.rmsNormalizedError);
    let observedOrder:ObservedOrderResult|null=null;
    if(hs.every((h,i)=>i===0||h<hs[i-1])&&errors.every(e=>e>0)){
      observedOrder=computeObservedOrder(hs,errors);
    }
    return {halfWidth,levels,observedOrder};
  });
  const referenceDomainHalfWidth=domainHalfWidths[domainHalfWidths.length-1];
  const domainSensitivity= resolutions.map((resolution,index)=>{
    const reference=domains[domains.length-1].levels[index].study.rmsNormalizedError;
    return {resolution,comparisons:domains.map(domain=>{
      const error=domain.levels[index].study.rmsNormalizedError;
      return {halfWidth:domain.halfWidth,rmsNormalizedError:error,
        absoluteDifferenceFromLargestDomain:Math.abs(error-reference)};
    })};
  });
  return {domains,domainSensitivity,referenceDomainHalfWidth,interpretation:[
    "The local mesh size is the maximum edge length in the first annular element layer, combining radial and circumferential edges.",
    "Observed order is fitted to RMS normalized stress error across the supplied levels; it is omitted if local h is not strictly decreasing or any error is zero.",
    "The largest supplied half-width is a finite-domain comparison baseline, not an exact infinite-domain solution.",
    "Nearest Gauss-point sampling offsets remain part of each level and can influence apparent convergence; inspect them before interpreting the fitted slope.",
    "This is a Q4-only numerical study against the infinite-domain Inglis field, not independent experimental validation or a certification."
  ]};
}
