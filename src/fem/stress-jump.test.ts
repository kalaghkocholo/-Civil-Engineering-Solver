import { describe, expect, it } from "vitest";
import type { PlaneStressCSTModel, PlaneStressQ4Model } from "../domain/model";
import { diagnoseCSTStressJumps, diagnoseQ4StressJumps } from "./stress-jump";

describe("inter-element stress-jump diagnostics",()=>{
  it("compares constant one-sided CST stresses on a shared edge",()=>{
    const model:PlaneStressCSTModel={
      nodes:[{id:"A",x:0,y:0},{id:"B",x:1,y:0},{id:"C",x:1,y:1},{id:"D",x:0,y:1}],
      materials:[{id:"m",E:1000,nu:0.25,thickness:1}],
      elements:[{id:"T1",nodes:["A","B","C"],material:"m"},{id:"T2",nodes:["A","C","D"],material:"m"}],
      loads:[],supports:[]
    };
    const result:any={elements:{
      T1:{stress:{sx:10,sy:2,txy:3,sz:0}},T2:{stress:{sx:4,sy:8,txy:1,sz:0}}
    }};
    const diagnostic=diagnoseCSTStressJumps(model,result);
    expect(diagnostic.records).toHaveLength(1);
    const jump=diagnostic.records[0];
    expect(jump.point).toEqual({x:0.5,y:0.5});
    expect(jump.jumpNorm).toBeCloseTo(Math.sqrt(6**2+(-6)**2+2*2**2),12);
    expect(jump.normalizedJump).toBeGreaterThan(0);
    expect(jump.stressA).not.toEqual(jump.stressB);
  });

  it("recovers each adjacent Q4 stress from its own displacement field at the common physical point",()=>{
    const nodes=[
      {id:"A",x:0,y:0},{id:"B",x:1,y:0},{id:"C",x:1,y:1},{id:"D",x:0,y:1},
      {id:"E",x:2,y:0},{id:"F",x:2,y:1}
    ];
    const model:PlaneStressQ4Model={
      nodes,materials:[{id:"m1",E:1000,nu:0.25,thickness:1},{id:"m2",E:2000,nu:0.25,thickness:1}],
      elements:[{id:"Q1",nodes:["A","B","C","D"],material:"m1"},{id:"Q2",nodes:["B","E","F","C"],material:"m2"}],
      loads:[],supports:[]
    };
    const displacement=Object.fromEntries(nodes.map(n=>[n.id,{ux:0.01*n.x,uy:0.02*n.y}]));
    const diagnostic=diagnoseQ4StressJumps(model,{displacement} as any);
    expect(diagnostic.records).toHaveLength(1);
    const jump=diagnostic.records[0];
    expect(jump.point).toEqual({x:1,y:0.5});
    expect(jump.stressA.sx).toBeCloseTo(1000/0.9375*(0.01+0.25*0.02),8);
    expect(jump.stressB.sx).toBeCloseTo(2000/0.9375*(0.01+0.25*0.02),8);
    expect(jump.jumpNorm).toBeGreaterThan(0);
  });

  it("rejects non-manifold shared edges and invalid normalization floors",()=>{
    const model:any={nodes:[{id:"A",x:0,y:0},{id:"B",x:1,y:0},{id:"C",x:0,y:1},{id:"D",x:1,y:1},{id:"E",x:0.5,y:-1}],
      materials:[],elements:[
        {id:"T1",nodes:["A","B","C"],material:"m"},{id:"T2",nodes:["B","A","D"],material:"m"},{id:"T3",nodes:["A","B","E"],material:"m"}
      ],loads:[],supports:[]};
    expect(()=>diagnoseCSTStressJumps(model,{elements:{}} as any)).toThrow(/Non-manifold/);
    expect(()=>diagnoseCSTStressJumps({...model,elements:[]},{elements:{}} as any,0)).toThrow(/normalization floor/);
  });
});
