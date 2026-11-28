import { describe, expect, it } from "vitest";
import { createStructuredQ4Model } from "./mesh-generator";
import { createStructuredQ4ConvergenceLevels } from "./q4-mesh-refinement";
describe("automatic structured Q4 refinement",()=>{
 it("preserves left-edge supports and right-edge traction on successively refined meshes",()=>{
  const mat={id:"Steel",E:210e9,nu:.3,thickness:.01},base=createStructuredQ4Model({width:2,height:1,divisionsX:2,divisionsY:1,materialId:"Steel"},[mat]);
  const model={...base,supports:base.nodes.filter(n=>n.x===0).map(n=>({node:n.id,ux:0,uy:0})),edgeTractions:[{id:"R1",element:"Q2",edge:1 as const,tx:1e5,ty:0}]};
  const levels=createStructuredQ4ConvergenceLevels(model);
  expect(levels.map(l=>l.model.elements.length)).toEqual([2,8,32]);expect(levels[1].model.supports).toHaveLength(3);expect(levels[2].model.supports).toHaveLength(5);
  expect(levels[1].model.edgeTractions).toHaveLength(2);expect(levels[2].model.edgeTractions).toHaveLength(4);expect(levels[2].model.edgeTractions?.every(t=>t.tx===1e5)).toBe(true);
 });
 it("rejects concentrated nodal loads rather than silently redistributing them",()=>{
  const mat={id:"Steel",E:210e9,nu:.3,thickness:.01},base=createStructuredQ4Model({width:2,height:1,divisionsX:2,divisionsY:1,materialId:"Steel"},[mat]);
  const model={...base,supports:base.nodes.filter(n=>n.x===0).map(n=>({node:n.id,ux:0,uy:0})),loads:[{node:"N3",fx:10,fy:0}]};
  expect(()=>createStructuredQ4ConvergenceLevels(model)).toThrow(/concentrated nodal loads/);
 });
});