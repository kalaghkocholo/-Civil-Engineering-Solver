import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Model } from "../domain/model";
import { solveTruss2D, TrussSolveError } from "../solver";

type Row = [string, number[], number[], number[], number[]];
const data = JSON.parse(readFileSync(new URL("./fixtures/truss-numpy-reference-fixtures.json", import.meta.url), "utf8")) as {
  schemaVersion:number; seed:number; validFixtureCount:number; invalidFixtureCount:number;
  maxNodeCount:number; valid:Row[]; invalid:[string,string][];
};
function close(actual:number, expected:number, scale:number, rel:number) {
  expect(Number.isFinite(actual)).toBe(true);
  expect(Math.abs(actual-expected)).toBeLessThanOrEqual(Math.max(1e-14,scale*rel));
}
function modelFor(row:Row):Model {
  const [,xy,ea,load]=row; const [E,A]=ea;
  return {nodes:[{id:"A",x:0,y:0},{id:"B",x:xy[0],y:xy[1]},{id:"C",x:xy[2],y:xy[3]}],
    members:[{id:"AB",a:"A",b:"B",E,A},{id:"AC",a:"A",b:"C",E,A},{id:"BC",a:"B",b:"C",E,A}],
    loads:[{node:"C",fx:load[0],fy:load[1]}],
    supports:[{node:"A",ux:true,uy:true},{node:"B",ux:true,uy:true}]};
}
function invalidModel(id:string):Model {
  const m:Model={nodes:[{id:"A",x:0,y:0},{id:"B",x:1,y:0}],
    members:[{id:"AB",a:"A",b:"B",E:2e11,A:.01}],loads:[{node:"B",fx:1000,fy:0}],
    supports:[{node:"A",ux:true,uy:true},{node:"B",ux:false,uy:true}]};
  if(id==="duplicate-node-id") m.nodes.push({id:"A",x:2,y:0});
  if(id==="missing-connectivity") m.members[0].b="MISSING";
  if(id==="zero-length-member") m.nodes[1].x=0;
  if(id==="zero-young-modulus") m.members[0].E=0;
  if(id==="negative-area") m.members[0].A=-.01;
  if(id==="non-finite-load") m.loads[0].fx=Number.NaN;
  if(id==="mechanism") m.supports=[{node:"A",ux:true,uy:true}];
  return m;
}

describe("Mission 6B — analytical symmetric three-bar truss",()=>{
  for(const degrees of [15,30,45,60]) it(`matches analytical displacement, forces and reactions at ${degrees}°`,()=>{
    const L=2.4,E=200e9,A=.012,P=180e3,t=degrees*Math.PI/180,c=Math.cos(t),d=1+2*c**3;
    const x=L*Math.tan(t), expectedU=-P*L/(E*A*d), Nv=-P/d, Ni=-P*c**2/d, Ri=P*c**3/d;
    const m:Model={nodes:[{id:"L",x:-x,y:0},{id:"C",x:0,y:0},{id:"R",x,y:0},{id:"T",x:0,y:L}],
      members:[{id:"left",a:"L",b:"T",E,A},{id:"vertical",a:"C",b:"T",E,A},{id:"right",a:"R",b:"T",E,A}],
      loads:[{node:"T",fx:0,fy:-P}],supports:["L","C","R"].map(node=>({node,ux:true,uy:true}))};
    const r=solveTruss2D(m), us=Math.abs(expectedU);
    close(r.u.T.uy,expectedU,us,2e-10); close(r.u.T.ux,0,us,2e-10);
    close(r.axialForce.vertical,Nv,P,2e-10); close(r.axialForce.left,Ni,P,2e-10); close(r.axialForce.right,Ni,P,2e-10);
    expect(r.axialForce.vertical).toBeLessThan(0); expect(r.axialForce.left).toBeLessThan(0); expect(r.axialForce.right).toBeLessThan(0);
    close(r.reactions.C.ry,-Nv,P,2e-10); close(r.reactions.L.ry,Ri,P,2e-10); close(r.reactions.R.ry,Ri,P,2e-10);
    close(r.reactions.L.rx,-r.reactions.R.rx,P,2e-10);
    expect(r.freeDofResidual).toBeLessThan(P*1e-11); expect(r.forceBalance.resultant).toBeLessThan(P*1e-11);
  });
});

describe("Mission 6B — independent NumPy differential references",()=>{
  it("uses the fixed-seed reference bundle",()=>{
    expect(data.schemaVersion).toBe(1); expect(data.seed).toBe(20261231);
    expect(data.validFixtureCount).toBe(32); expect(data.invalidFixtureCount).toBe(7);
    expect(data.valid).toHaveLength(32); expect(data.invalid).toHaveLength(7);
    expect(data.maxNodeCount).toBeLessThanOrEqual(40);
  });
  for(const row of data.valid) it(`matches NumPy reference ${row[0]}`,()=>{
    const m=modelFor(row), r=solveTruss2D(m), [, , , , ref]=row;
    const [ux,uy,nAB,nAC,nBC,rAx,rAy,rBx,rBy,res,bx,by,moment,loadScale,condRaw,condScaled]=ref;
    const tol=Math.min(1e-5,Math.max(2e-8,100*Number.EPSILON*Math.max(1,condScaled)));
    const uScale=Math.max(1e-12,Math.hypot(ux,uy)), fScale=Math.max(1,Math.abs(nAB),Math.abs(nAC),Math.abs(nBC));
    close(r.u.C.ux,ux,uScale,tol); close(r.u.C.uy,uy,uScale,tol);
    for(const [id,n] of [["AB",nAB],["AC",nAC],["BC",nBC]] as const) {
      close(r.axialForce[id],n,fScale,tol); close(r.stress[id],n/m.members[0].A,Math.abs(n/m.members[0].A),tol);
    }
    const rs=Math.max(1,loadScale);
    close(r.reactions.A.rx,rAx,rs,tol); close(r.reactions.A.ry,rAy,rs,tol);
    close(r.reactions.B.rx,rBx,rs,tol); close(r.reactions.B.ry,rBy,rs,tol);
    expect(r.freeDofResidual).toBeLessThan(loadScale*2e-8);
    close(r.forceBalance.x,bx,rs,2e-8); close(r.forceBalance.y,by,rs,2e-8);
    const actualMoment=m.nodes.reduce((s,node)=>{const q=r.reactions[node.id];return s+node.x*q.ry-node.y*q.rx;},0)
      +m.nodes[2].x*m.loads[0].fy-m.nodes[2].y*m.loads[0].fx;
    close(actualMoment,moment,loadScale*Math.max(1,...m.nodes.map(n=>Math.hypot(n.x,n.y))),2e-8);
    close(r.numericalDiagnostics!.conditionEstimate1Raw,condRaw,condRaw,2e-8);
    close(r.numericalDiagnostics!.conditionEstimate1Scaled,condScaled,condScaled,2e-8);
  });
});

describe("Mission 6B — invalid input rejection fixtures",()=>{
  const patterns:Record<string,RegExp>={"duplicate-id":/unique/,"missing-reference":/missing node/,
    "zero-length":/zero or invalid length/,"invalid-property":/positive finite E and area/,
    "non-finite":/finite/,mechanism:/Singular mechanism|Singular|non-positive diagonal/i};
  for(const [id,category] of data.invalid) it(`rejects ${id}`,()=>{
    let thrown:unknown; try{solveTruss2D(invalidModel(id));}catch(e){thrown=e;}
    expect(thrown).toBeInstanceOf(Error); expect((thrown as Error).message).toMatch(patterns[category]);
    if(category==="mechanism"){expect(thrown).toBeInstanceOf(TrussSolveError);expect((thrown as TrussSolveError).code).toBe("truss-mechanism");}
  });
});
