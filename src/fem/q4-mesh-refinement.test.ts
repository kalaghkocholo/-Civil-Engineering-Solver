import { describe, expect, it } from "vitest";
import type { PlaneStressQ4Model } from "../domain/model";
import { createStructuredQ4Model } from "./mesh-generator";
import { createStructuredQ4ConvergenceLevels } from "./q4-mesh-refinement";
describe("automatic structured Q4 refinement",()=>{
 const mat={id:"Steel",E:210e9,nu:.3,thickness:.01};
 it("preserves supports, nodal loads and right-edge traction",()=>{
  const base=createStructuredQ4Model({width:2,height:1,divisionsX:2,divisionsY:1,materialId:"Steel"},[mat]),model={...base,supports:base.nodes.filter(n=>n.x===0).map(n=>({node:n.id,ux:0,uy:0})),loads:[{node:"N3",fx:25,fy:-10}],edgeTractions:[{id:"R1",element:"Q2",edge:1 as const,tx:1e5,ty:0}]};
  const levels=createStructuredQ4ConvergenceLevels(model);expect(levels.map(l=>l.model.elements.length)).toEqual([2,8,32]);expect(levels[1].model.supports).toHaveLength(3);expect(levels[2].model.supports).toHaveLength(5);expect(levels[1].model.loads).toEqual([{node:"N5",fx:25,fy:-10}]);expect(levels[1].model.edgeTractions).toHaveLength(2);expect(levels[2].model.edgeTractions).toHaveLength(4);expect(levels[2].model.edgeTractions?.every(t=>t.tx===1e5&&t.edge===1)).toBe(true);
 });
 it("supports nonuniform rectilinear grids, multiple materials and all edge orientations/body forces",()=>{
  const base=createStructuredQ4Model({width:2,height:1,divisionsX:2,divisionsY:2,materialId:"Steel"},[mat,{id:"Al",E:70e9,nu:.33,thickness:.02}]),nodes=base.nodes.map(n=>({...n,x:n.x===1?.4:n.x,y:n.y===.5?.2:n.y})),elements=base.elements.map(e=>({...e,material:e.id==="Q2"?"Al":"Steel"}));
  const model={...base,nodes,elements,supports:[{node:"N1",ux:0,uy:0},{node:"N2",ux:null,uy:.001}],loads:[{node:"N3",fx:10,fy:20}],edgeTractions:[{id:"bottom",element:"Q1",edge:0 as const,tx:100,ty:0},{id:"top",element:"Q4",edge:2 as const,tx:0,ty:200},{id:"left",element:"Q3",edge:3 as const,tx:-50,ty:0}],bodyForces:[{id:"gravity",element:"Q2",bx:0,by:-9.81}]};
  const levels=createStructuredQ4ConvergenceLevels(model),fine=levels[1].model;expect(levels.map(l=>l.model.elements.length)).toEqual([4,16,64]);expect(fine.materials).toHaveLength(2);expect(fine.elements.filter(e=>e.material==="Al")).toHaveLength(4);expect(fine.supports).toHaveLength(2);expect(fine.loads).toHaveLength(1);expect(fine.edgeTractions).toHaveLength(6);expect(fine.edgeTractions?.map(t=>t.edge).sort()).toEqual([0,0,2,2,3,3]);expect(fine.bodyForces).toHaveLength(4);expect(fine.bodyForces?.every(f=>f.by===-9.81)).toBe(true);
 });

 it("does not infer a continuous support from a partial boundary node set",()=>{
  const base=createStructuredQ4Model({width:2,height:1,divisionsX:2,divisionsY:2,materialId:"Steel"},[mat]);
  const model={...base,supports:[{node:"N1",ux:0,uy:0},{node:"N2",ux:0,uy:0}]};
  const levels=createStructuredQ4ConvergenceLevels(model);
  expect(levels[1].model.supports).toHaveLength(2);
  expect(levels[2].model.supports).toHaveLength(2);
 });
 it("rejects incomplete structured grids",()=>{
  const base=createStructuredQ4Model({width:2,height:1,divisionsX:2,divisionsY:1,materialId:"Steel"},[mat]);expect(()=>createStructuredQ4ConvergenceLevels({...base,nodes:base.nodes.slice(0,5)})).toThrow(/complete rectilinear/);
 });

 it("conserves total force and moment for nodal, edge-traction and body-force loads at every refinement level",()=>{
  const base=createStructuredQ4Model({width:3,height:2,divisionsX:2,divisionsY:2,materialId:"Steel"},[mat,{id:"Al",E:70e9,nu:.33,thickness:.02}]);
  const nodes=base.nodes.map(n=>({...n,x:n.x===1.5?1.1:n.x,y:n.y===1?0.7:n.y}));
  const elements=base.elements.map(e=>({...e,material:e.id==="Q2"||e.id==="Q3"?"Al":"Steel"}));
  const model={...base,nodes,elements,
   loads:[{node:"N3",fx:17,fy:-11},{node:"N7",fx:-5,fy:23}],
   edgeTractions:[
    {id:"bottom",element:"Q1",edge:0 as const,tx:120,ty:-30},
    {id:"right",element:"Q2",edge:1 as const,tx:0,ty:210},
    {id:"top",element:"Q4",edge:2 as const,tx:-80,ty:10},
    {id:"left",element:"Q3",edge:3 as const,tx:45,ty:0}
   ],
   bodyForces:[{id:"gravity-steel",element:"Q1",bx:2,by:-9.81},{id:"gravity-al",element:"Q2",bx:-1,by:-9.81}]
  };
  const resultant=(m:PlaneStressQ4Model)=>{
   const byId=new Map(m.nodes.map(n=>[n.id,n])),elById=new Map(m.elements.map(e=>[e.id,e])),matById=new Map(m.materials.map(v=>[v.id,v]));
   let fx=0,fy=0,mz=0;
   for(const load of m.loads){const n=byId.get(load.node)!;fx+=load.fx;fy+=load.fy;mz+=n.x*load.fy-n.y*load.fx;}
   for(const load of m.edgeTractions??[]){const e=elById.get(load.element)!,mat=matById.get(e.material)!,pair=[[0,1],[1,2],[2,3],[3,0]][load.edge],a=byId.get(e.nodes[pair[0]])!,b=byId.get(e.nodes[pair[1]])!,scale=Math.hypot(b.x-a.x,b.y-a.y)*mat.thickness,x=(a.x+b.x)/2,y=(a.y+b.y)/2,px=scale*load.tx,py=scale*load.ty;fx+=px;fy+=py;mz+=x*py-y*px;}
   for(const load of m.bodyForces??[]){const e=elById.get(load.element)!,mat=matById.get(e.material)!,p=e.nodes.map(id=>byId.get(id)!);let twice=0,cx=0,cy=0;for(let i=0;i<4;i++){const a=p[i],b=p[(i+1)%4],cross=a.x*b.y-b.x*a.y;twice+=cross;cx+=(a.x+b.x)*cross;cy+=(a.y+b.y)*cross;}const area=Math.abs(twice)/2,x=cx/(3*twice),y=cy/(3*twice),px=area*mat.thickness*load.bx,py=area*mat.thickness*load.by;fx+=px;fy+=py;mz+=x*py-y*px;}
   return {fx,fy,mz};
  };
  const expected=resultant(model),levels=createStructuredQ4ConvergenceLevels(model);
  for(const level of levels){const actual=resultant(level.model);expect(actual.fx).toBeCloseTo(expected.fx,8);expect(actual.fy).toBeCloseTo(expected.fy,8);expect(actual.mz).toBeCloseTo(expected.mz,8);}
 });

});
