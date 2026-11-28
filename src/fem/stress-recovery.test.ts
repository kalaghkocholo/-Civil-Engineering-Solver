import {describe,expect,it} from "vitest";
import type {PlaneStressCSTModel,PlaneStressQ4Model} from "../domain/model";
import {recoverCSTNodalStress,recoverQ4NodalStress,recoverQ4NodalStressSPR} from "./stress-recovery";

describe("continuum nodal stress recovery",()=>{
 it("area-weights CST constant element stresses without blending material regions",()=>{
  const model:PlaneStressCSTModel={nodes:[{id:"A",x:0,y:0},{id:"B",x:2,y:0},{id:"C",x:0,y:1},{id:"D",x:0,y:3}],
   materials:[{id:"m1",E:100,nu:.25,thickness:1},{id:"m2",E:200,nu:.25,thickness:1}],
   elements:[{id:"T1",nodes:["A","B","C"],material:"m1"},{id:"T2",nodes:["A","C","D"],material:"m2"}],loads:[],supports:[]};
  const result:any={elements:{T1:{area:1,strain:{ex:.1,ey:0,gammaXY:0},stress:{sx:10,sy:0,txy:0,sz:0}},
   T2:{area:3,strain:{ex:.2,ey:0,gammaXY:0},stress:{sx:20,sy:0,txy:0,sz:0}}}};
  const recovered=recoverCSTNodalStress(model,result);
  const a=recovered.contributions.filter(x=>x.nodeId==="A");
  expect(a).toHaveLength(2);
  expect(a[0].averagedState.stress.sx).toBe(10);
  expect(a[1].averagedState.stress.sx).toBe(20);
  expect(recovered.maxSmoothingDeltaNorm).toBeCloseTo(0, 12);
 });

 it("extrapolates a constant Q4 tensor unchanged to all four nodes",()=>{
  const g=1/Math.sqrt(3);
  const model:PlaneStressQ4Model={nodes:[{id:"A",x:0,y:0},{id:"B",x:1,y:0},{id:"C",x:1,y:1},{id:"D",x:0,y:1}],
   materials:[{id:"m",E:1000,nu:.25,thickness:1}],elements:[{id:"Q",nodes:["A","B","C","D"],material:"m"}],loads:[],supports:[]};
  const integrationPoints=[[-g,-g],[-g,g],[g,-g],[g,g]].map(([xi,eta])=>({xi,eta,stress:{sx:12,sy:4,txy:2,sz:0},
   strain:{ex:.01,ey:.02,gammaXY:.003},vonMises:Math.sqrt(.5*(8**2+4**2+12**2)+12)}));
  const result:any={elements:{Q:{area:1,integrationPoints}}};
  const recovered=recoverQ4NodalStress(model,result);
  expect(recovered.contributions).toHaveLength(4);
  for(const c of recovered.contributions){
   expect(c.elementState.stress.sx).toBeCloseTo(12,10);
   expect(c.elementState.stress.sy).toBeCloseTo(4,10);
   expect(c.elementState.stress.txy).toBeCloseTo(2,10);
   expect(c.elementState.stress.vonMises).toBeCloseTo(Math.sqrt(.5*(64+16+144)+12),8);
  }
 });

 it("reports a stress-only smoothing delta with consistent Pa units",()=>{
  const model:PlaneStressCSTModel={nodes:[{id:"A",x:0,y:0},{id:"B",x:2,y:0},{id:"C",x:0,y:1},{id:"D",x:0,y:3}],
   materials:[{id:"m",E:100,nu:.25,thickness:1}],
   elements:[{id:"T1",nodes:["A","B","C"],material:"m"},{id:"T2",nodes:["A","C","D"],material:"m"}],loads:[],supports:[]};
  const result:any={elements:{
   T1:{area:1,strain:{ex:0,ey:0,gammaXY:0},stress:{sx:10e6,sy:0,txy:0,sz:0}},
   T2:{area:3,strain:{ex:100,ey:0,gammaXY:0},stress:{sx:30e6,sy:0,txy:0,sz:0}}
  }};
  const recovered=recoverCSTNodalStress(model,result,{maxNormalizedJump:0.8});
  const shared=recovered.contributions.filter(x=>x.nodeId==="A");
  expect(shared[0].averagedState.stress.sx).toBeCloseTo(25e6,4);
  expect(shared[0].smoothingDeltaNorm).toBeCloseTo(15e6,4);
  expect(shared[1].smoothingDeltaNorm).toBeCloseTo(5e6,4);
 });
 it("splits same-material stress jumps but retains smooth neighboring gradients",()=>{
  const model:PlaneStressCSTModel={nodes:[{id:"A",x:0,y:0},{id:"B",x:1,y:0},{id:"C",x:1,y:1},{id:"E",x:2,y:0}],
   materials:[{id:"m",E:100,nu:.25,thickness:1}],
   elements:[{id:"L",nodes:["A","B","C"],material:"m"},{id:"R",nodes:["B","E","C"],material:"m"}],loads:[],supports:[]};
  const make=(sx:number)=>({area:1,strain:{ex:0,ey:0,gammaXY:0},stress:{sx,sy:0,txy:0,sz:0}});
  const sharp=recoverCSTNodalStress(model,{elements:{L:make(10),R:make(100)}} as any);
  const atB=sharp.contributions.filter(c=>c.nodeId==="B");
  expect(atB).toHaveLength(2);
  expect(atB[0].regionId).not.toBe(atB[1].regionId);
  expect(atB[0].averagedState.stress.sx).toBeCloseTo(10,10);
  expect(atB[1].averagedState.stress.sx).toBeCloseTo(100,10);
  const smooth=recoverCSTNodalStress(model,{elements:{L:make(10),R:make(11)}} as any);
  const smoothAtB=smooth.contributions.filter(c=>c.nodeId==="B");
  expect(smoothAtB[0].regionId).toBe(smoothAtB[1].regionId);
  expect(smoothAtB[0].averagedState.stress.sx).toBeCloseTo(10.5,10);
 });
 it("keeps Q4 material-interface nodal averages separate",()=>{
  const g=1/Math.sqrt(3);
  const nodes=[{id:"A",x:0,y:0},{id:"B",x:1,y:0},{id:"C",x:1,y:1},{id:"D",x:0,y:1},{id:"E",x:2,y:0},{id:"F",x:2,y:1}];
  const model:PlaneStressQ4Model={nodes,materials:[{id:"m1",E:100,nu:.25,thickness:1},{id:"m2",E:200,nu:.25,thickness:1}],
   elements:[{id:"L",nodes:["A","B","C","D"],material:"m1"},{id:"R",nodes:["B","E","F","C"],material:"m2"}],loads:[],supports:[]};
  const make= (sx:number)=>({area:1,integrationPoints:[[-g,-g],[-g,g],[g,-g],[g,g]].map(([xi,eta])=>({xi,eta,
   stress:{sx,sy:0,txy:0,sz:0},strain:{ex:0,ey:0,gammaXY:0},vonMises:Math.abs(sx)}))});
  const recovered=recoverQ4NodalStress(model,{elements:{L:make(10),R:make(30)}} as any);
  const shared=recovered.contributions.filter(c=>c.nodeId==="B");
  expect(shared).toHaveLength(2);
  expect(shared[0].averagedState.stress.sx).toBeCloseTo(10, 10);
  expect(shared[1].averagedState.stress.sx).toBeCloseTo(30, 10);
 });
 it("rejects incomplete or reordered Gauss-point data",()=>{
  const model:any={nodes:[{id:"A",x:0,y:0},{id:"B",x:1,y:0},{id:"C",x:1,y:1},{id:"D",x:0,y:1}],
   materials:[{id:"m",E:1,nu:.2,thickness:1}],elements:[{id:"Q",nodes:["A","B","C","D"],material:"m"}]};
  expect(()=>recoverQ4NodalStress(model,{elements:{Q:{area:1,integrationPoints:[]}}} as any)).toThrow(/four Gauss/);
 });

 it("recovers an exact linear stress field with a first-order SPR patch fit",()=>{
  const g=1/Math.sqrt(3),nodes=[{id:"A",x:0,y:0},{id:"B",x:2,y:0},{id:"C",x:2,y:1},{id:"D",x:0,y:1}];
  const model:PlaneStressQ4Model={nodes,materials:[{id:"m",E:1000,nu:.25,thickness:1}],elements:[{id:"Q",nodes:["A","B","C","D"],material:"m"}],loads:[],supports:[]};
  const N=(xi:number,eta:number)=>[(1-xi)*(1-eta)/4,(1+xi)*(1-eta)/4,(1+xi)*(1+eta)/4,(1-xi)*(1+eta)/4];
  const integrationPoints=[[-g,-g],[-g,g],[g,-g],[g,g]].map(([xi,eta])=>{
   const shape=N(xi,eta),x=shape.reduce((sum,v,i)=>sum+v*nodes[i].x,0),y=shape.reduce((sum,v,i)=>sum+v*nodes[i].y,0);
   return {xi,eta,determinantJ:.5,stress:{sx:10+2*x+3*y,sy:-5+x,txy:4-.5*x+2*y,sz:0},
    strain:{ex:.01+1e-3*x,ey:.02-2e-3*y,gammaXY:.003+5e-4*x},vonMises:0};
  });
  const recovered=recoverQ4NodalStressSPR(model,{elements:{Q:{area:2,integrationPoints}}} as any);
  expect(recovered.method).toBe("Q4-linear-polynomial-SPR");
  for(const item of recovered.contributions){
   const node=nodes.find(n=>n.id===item.nodeId)!;
   expect(item.averagedState.stress.sx).toBeCloseTo(10+2*node.x+3*node.y,8);
   expect(item.averagedState.stress.sy).toBeCloseTo(-5+node.x,8);
   expect(item.averagedState.stress.txy).toBeCloseTo(4-.5*node.x+2*node.y,8);
   expect(item.averagedState.strain.ex).toBeCloseTo(.01+1e-3*node.x,10);
   expect(item.sprPolynomialOrder).toBe(1);
   expect(item.sprPatchSampleCount).toBe(4);
  }
 });
 it("keeps SPR patches separated across material interfaces",()=>{
  const g=1/Math.sqrt(3),nodes=[{id:"A",x:0,y:0},{id:"B",x:1,y:0},{id:"C",x:1,y:1},{id:"D",x:0,y:1},{id:"E",x:2,y:0},{id:"F",x:2,y:1}];
  const model:PlaneStressQ4Model={nodes,materials:[{id:"m1",E:100,nu:.25,thickness:1},{id:"m2",E:200,nu:.25,thickness:1}],
   elements:[{id:"L",nodes:["A","B","C","D"],material:"m1"},{id:"R",nodes:["B","E","F","C"],material:"m2"}],loads:[],supports:[]};
  const make=(sx:number)=>({area:1,integrationPoints:[[-g,-g],[-g,g],[g,-g],[g,g]].map(([xi,eta])=>({xi,eta,determinantJ:.25,
   stress:{sx,sy:0,txy:0,sz:0},strain:{ex:0,ey:0,gammaXY:0},vonMises:Math.abs(sx)}))});
  const recovered=recoverQ4NodalStressSPR(model,{elements:{L:make(10),R:make(30)}} as any);
  const atB=recovered.contributions.filter(item=>item.nodeId==="B");
  expect(atB).toHaveLength(2);
  expect(atB[0].averagedState.stress.sx).toBeCloseTo(10,8);
  expect(atB[1].averagedState.stress.sx).toBeCloseTo(30,8);
 });
});


 it("recovers a physical linear stress field over a shared multi-element patch",()=>{
  const g=1/Math.sqrt(3);
  const nodes=[{id:"A",x:0,y:0},{id:"B",x:1,y:0},{id:"C",x:1,y:1},{id:"D",x:0,y:1},
   {id:"E",x:2,y:0},{id:"F",x:2,y:1}];
  const model:PlaneStressQ4Model={nodes,materials:[{id:"m",E:1000,nu:.25,thickness:1}],
   elements:[{id:"L",nodes:["A","B","C","D"],material:"m"},{id:"R",nodes:["B","E","F","C"],material:"m"}],loads:[],supports:[]};
  const shape=(xi:number,eta:number)=>[(1-xi)*(1-eta)/4,(1+xi)*(1-eta)/4,(1+xi)*(1+eta)/4,(1-xi)*(1+eta)/4];
  const elements:any={};
  for(const element of model.elements){
   const corners=element.nodes.map(id=>nodes.find(n=>n.id===id)!);
   const integrationPoints=[[-g,-g],[-g,g],[g,-g],[g,g]].map(([xi,eta])=>{
    const N=shape(xi,eta),x=N.reduce((sum,v,i)=>sum+v*corners[i].x,0),y=N.reduce((sum,v,i)=>sum+v*corners[i].y,0);
    return {xi,eta,determinantJ:.25,stress:{sx:100+2*x+3*y,sy:-5+x,txy:4-.5*x+2*y,sz:0},
     strain:{ex:.01+1e-3*x,ey:.02-2e-3*y,gammaXY:.003+5e-4*x},vonMises:0};
   });
   elements[element.id]={area:1,integrationPoints};
  }
  const recovered=recoverQ4NodalStressSPR(model,{elements} as any);
  const atSharedNode=recovered.contributions.filter(item=>item.nodeId==="B");
  expect(atSharedNode).toHaveLength(2);
  for(const item of atSharedNode){
   expect(item.averagedState.stress.sx).toBeCloseTo(102,8);
   expect(item.averagedState.stress.sy).toBeCloseTo(-4,8);
   expect(item.averagedState.stress.txy).toBeCloseTo(3.5,8);
   expect(item.sprPatchSampleCount).toBe(8);
  }
 });

 it("recovers linear physical stress on a distorted bilinear Q4 geometry",()=>{
  const g=1/Math.sqrt(3),nodes=[{id:"A",x:0,y:0},{id:"B",x:2,y:0},{id:"C",x:2.5,y:1},{id:"D",x:0,y:1}];
  const model:PlaneStressQ4Model={nodes,materials:[{id:"m",E:1000,nu:.25,thickness:1}],
   elements:[{id:"Q",nodes:["A","B","C","D"],material:"m"}],loads:[],supports:[]};
  const N=(xi:number,eta:number)=>[(1-xi)*(1-eta)/4,(1+xi)*(1-eta)/4,(1+xi)*(1+eta)/4,(1-xi)*(1+eta)/4];
  const integrationPoints=[[-g,-g],[-g,g],[g,-g],[g,g]].map(([xi,eta])=>{
   const shape=N(xi,eta),x=shape.reduce((sum,v,i)=>sum+v*nodes[i].x,0),y=shape.reduce((sum,v,i)=>sum+v*nodes[i].y,0);
   return {xi,eta,determinantJ:.5,stress:{sx:20+3*x-2*y,sy:8-x+y,txy:-2+2*x+.5*y,sz:0},
    strain:{ex:.01,ey:.02,gammaXY:.003},vonMises:0};
  });
  const recovered=recoverQ4NodalStressSPR(model,{elements:{Q:{area:2,integrationPoints}}} as any);
  for(const item of recovered.contributions){
   const node=nodes.find(n=>n.id===item.nodeId)!;
   expect(item.averagedState.stress.sx).toBeCloseTo(20+3*node.x-2*node.y,8);
   expect(item.averagedState.stress.sy).toBeCloseTo(8-node.x+node.y,8);
   expect(item.averagedState.stress.txy).toBeCloseTo(-2+2*node.x+.5*node.y,8);
  }
 });

 it("splits same-material SPR patches across a sharp stress jump",()=>{
  const g=1/Math.sqrt(3),nodes=[{id:"A",x:0,y:0},{id:"B",x:1,y:0},{id:"C",x:1,y:1},{id:"D",x:0,y:1},
   {id:"E",x:2,y:0},{id:"F",x:2,y:1}];
  const model:PlaneStressQ4Model={nodes,materials:[{id:"m",E:100,nu:.25,thickness:1}],
   elements:[{id:"L",nodes:["A","B","C","D"],material:"m"},{id:"R",nodes:["B","E","F","C"],material:"m"}],loads:[],supports:[]};
  const make=(sx:number)=>({area:1,integrationPoints:[[-g,-g],[-g,g],[g,-g],[g,g]].map(([xi,eta])=>({xi,eta,determinantJ:.25,
   stress:{sx,sy:0,txy:0,sz:0},strain:{ex:0,ey:0,gammaXY:0},vonMises:Math.abs(sx)}))});
  const recovered=recoverQ4NodalStressSPR(model,{elements:{L:make(10),R:make(100)}} as any);
  const atB=recovered.contributions.filter(item=>item.nodeId==="B");
  expect(atB).toHaveLength(2);
  expect(atB[0].regionId).not.toBe(atB[1].regionId);
  expect(atB[0].averagedState.stress.sx).toBeCloseTo(10,8);
  expect(atB[1].averagedState.stress.sx).toBeCloseTo(100,8);
 });
