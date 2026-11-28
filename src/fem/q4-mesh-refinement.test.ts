import { describe, expect, it } from "vitest";
import { createStructuredQ4Model } from "./mesh-generator";
import { createStructuredQ4ConvergenceLevels } from "./q4-mesh-refinement";
describe("automatic structured Q4 refinement",()=>{
 const mat={id:"Steel",E:210e9,nu:.3,thickness:.01};
 it("preserves supports, nodal loads and right-edge traction",()=>{
  const base=createStructuredQ4Model({width:2,height:1,divisionsX:2,divisionsY:1,materialId:"Steel"},[mat]),model={...base,supports:base.nodes.filter(n=>n.x===0).map(n=>({node:n.id,ux:0,uy:0})),loads:[{node:"N3",fx:25,fy:-10}],edgeTractions:[{id:"R1",element:"Q2",edge:1 as const,tx:1e5,ty:0}]};
  const levels=createStructuredQ4ConvergenceLevels(model);expect(levels.map(l=>l.model.elements.length)).toEqual([2,8,32]);expect(levels[1].model.supports).toHaveLength(2);expect(levels[2].model.supports).toHaveLength(2);expect(levels[1].model.loads).toEqual([{node:"N6",fx:25,fy:-10}]);expect(levels[1].model.edgeTractions).toHaveLength(2);expect(levels[2].model.edgeTractions).toHaveLength(4);expect(levels[2].model.edgeTractions?.every(t=>t.tx===1e5&&t.edge===1)).toBe(true);
 });
 it("supports nonuniform rectilinear grids, multiple materials and all edge orientations/body forces",()=>{
  const base=createStructuredQ4Model({width:2,height:1,divisionsX:2,divisionsY:2,materialId:"Steel"},[mat,{id:"Al",E:70e9,nu:.33,thickness:.02}]),nodes=base.nodes.map(n=>({...n,x:n.x===1?.4:n.x,y:n.y===.5?.2:n.y})),elements=base.elements.map(e=>({...e,material:e.id==="Q2"?"Al":"Steel"}));
  const model={...base,nodes,elements,supports:[{node:"N1",ux:0,uy:0},{node:"N2",ux:null,uy:.001}],loads:[{node:"N3",fx:10,fy:20}],edgeTractions:[{id:"bottom",element:"Q1",edge:0 as const,tx:100,ty:0},{id:"top",element:"Q4",edge:2 as const,tx:0,ty:200},{id:"left",element:"Q3",edge:3 as const,tx:-50,ty:0}],bodyForces:[{id:"gravity",element:"Q2",bx:0,by:-9.81}]};
  const levels=createStructuredQ4ConvergenceLevels(model),fine=levels[1].model;expect(levels.map(l=>l.model.elements.length)).toEqual([4,16,64]);expect(fine.materials).toHaveLength(2);expect(fine.elements.filter(e=>e.material==="Al")).toHaveLength(4);expect(fine.supports).toHaveLength(2);expect(fine.loads).toHaveLength(1);expect(fine.edgeTractions).toHaveLength(6);expect(fine.edgeTractions?.map(t=>t.edge).sort()).toEqual([0,0,2,2,3,3]);expect(fine.bodyForces).toHaveLength(4);expect(fine.bodyForces?.every(f=>f.by===-9.81)).toBe(true);
 });
 it("rejects incomplete structured grids",()=>{
  const base=createStructuredQ4Model({width:1,height:1,divisionsX:1,divisionsY:1,materialId:"Steel"},[mat]);expect(()=>createStructuredQ4ConvergenceLevels({...base,nodes:base.nodes.slice(0,3)})).toThrow(/complete rectilinear/);
 });
});