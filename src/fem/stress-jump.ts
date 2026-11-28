import type { PlaneStressCSTModel, PlaneStressQ4Model, Node2D } from "../domain/model";
import type { PlaneStressCSTResult, CSTFormulation } from "./plane-stress-cst";
import type { PlaneStressQ4Result } from "./plane-stress-q4";
import { evaluateQ4ElementStateAtNaturalPoint } from "./q4-element";

export type InPlaneStress = { sx: number; sy: number; txy: number; sz: number };
export type StressJumpRecord = {
  elementA: string;
  elementB: string;
  edgeNodes: [string, string];
  point: { x: number; y: number };
  stressA: InPlaneStress;
  stressB: InPlaneStress;
  jumpNorm: number;
  normalizedJump: number;
};
export type StressJumpDiagnostic = {
  method: "CST-constant-element-stress" | "Q4-one-sided-isoparametric-edge-recovery";
  normalizationFloorPa: number;
  records: StressJumpRecord[];
  note: string;
};

type EdgeOwner = { id: string; localEdge: number; nodeIds: [string, string] };
const keyForEdge = (a: string, b: string) => [a, b].sort().join("\u0000");

function findInteriorEdges(elements: { id: string; nodes: string[] }[]): EdgeOwner[][] {
  const edges = new Map<string, EdgeOwner[]>();
  for (const element of elements) {
    const n = element.nodes;
    const pairs = n.length === 3
      ? [[n[0], n[1]], [n[1], n[2]], [n[2], n[0]]]
      : [[n[0], n[1]], [n[1], n[2]], [n[2], n[3]], [n[3], n[0]]];
    pairs.forEach((pair, localEdge) => {
      const nodeIds = pair as [string, string];
      const key = keyForEdge(...nodeIds);
      const owners = edges.get(key) ?? [];
      owners.push({ id: element.id, localEdge, nodeIds });
      edges.set(key, owners);
    });
  }
  const interior: EdgeOwner[][] = [];
  for (const [key, owners] of edges) {
    if (owners.length > 2) throw new Error(`Non-manifold mesh edge shared by more than two elements: ${key.replace("\u0000", " / ")}.`);
    if (owners.length === 2) interior.push(owners);
  }
  return interior;
}

function edgeMidpoint(nodes: Map<string, Node2D>, ids: [string, string]) {
  const a = nodes.get(ids[0]), b = nodes.get(ids[1]);
  if (!a || !b) throw new Error("Stress-jump edge references a missing node.");
  const length = Math.hypot(a.x - b.x, a.y - b.y);
  if (!(length > 0) || !Number.isFinite(length)) throw new Error("Stress-jump diagnostic encountered a zero-length or invalid edge.");
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

function makeRecord(elementA: string, elementB: string, edgeNodes: [string, string], point: {x:number;y:number},
  stressA: InPlaneStress, stressB: InPlaneStress, floor: number): StressJumpRecord {
  const jumpNorm = Math.sqrt((stressA.sx-stressB.sx)**2 + (stressA.sy-stressB.sy)**2 + 2*(stressA.txy-stressB.txy)**2);
  const scale = Math.max(Math.hypot(stressA.sx, stressA.sy, Math.SQRT2*stressA.txy),
    Math.hypot(stressB.sx, stressB.sy, Math.SQRT2*stressB.txy), floor);
  if (![jumpNorm, scale].every(Number.isFinite)) throw new Error("Stress-jump diagnostic produced non-finite values.");
  return { elementA, elementB, edgeNodes, point, stressA, stressB, jumpNorm, normalizedJump: jumpNorm / scale };
}

function validateFloor(floor: number) {
  if (!Number.isFinite(floor) || floor <= 0) throw new Error("Stress-jump normalization floor must be a positive finite value in pascals.");
}

export function diagnoseCSTStressJumps(
  model: PlaneStressCSTModel, result: PlaneStressCSTResult, normalizationFloorPa = 1
): StressJumpDiagnostic {
  validateFloor(normalizationFloorPa);
  const nodes = new Map(model.nodes.map(node => [node.id, node]));
  const records = findInteriorEdges(model.elements.map(element => ({id:element.id,nodes:element.nodes}))).map(([a,b]) => {
    const point = edgeMidpoint(nodes, a.nodeIds);
    const sa = result.elements[a.id]?.stress, sb = result.elements[b.id]?.stress;
    if (!sa || !sb) throw new Error("CST stress-jump diagnostic requires stress results for every adjacent element.");
    return makeRecord(a.id,b.id,a.nodeIds,point,
      {sx:sa.sx,sy:sa.sy,txy:sa.txy,sz:sa.sz ?? 0},
      {sx:sb.sx,sy:sb.sy,txy:sb.txy,sz:sb.sz ?? 0},normalizationFloorPa);
  });
  return {method:"CST-constant-element-stress",normalizationFloorPa,records,
    note:"One-sided constant CST element stresses at the shared-edge midpoint; this jump is a diagnostic, not an error estimator or convergence measure."};
}

function inverseQ4(nodes: [Node2D,Node2D,Node2D,Node2D], point:{x:number;y:number}) {
  let xi=0,eta=0;
  for(let k=0;k<30;k++){
    const N=[(1-xi)*(1-eta)/4,(1+xi)*(1-eta)/4,(1+xi)*(1+eta)/4,(1-xi)*(1+eta)/4];
    const dXi=[-(1-eta)/4,(1-eta)/4,(1+eta)/4,-(1+eta)/4];
    const dEta=[-(1-xi)/4,-(1+xi)/4,(1+xi)/4,(1-xi)/4];
    let x=0,y=0,j00=0,j01=0,j10=0,j11=0;
    for(let i=0;i<4;i++){x+=N[i]*nodes[i].x;y+=N[i]*nodes[i].y;j00+=dXi[i]*nodes[i].x;j01+=dEta[i]*nodes[i].x;j10+=dXi[i]*nodes[i].y;j11+=dEta[i]*nodes[i].y;}
    const rx=x-point.x,ry=y-point.y;
    const spanX=Math.max(...nodes.map(n=>n.x))-Math.min(...nodes.map(n=>n.x));
    const spanY=Math.max(...nodes.map(n=>n.y))-Math.min(...nodes.map(n=>n.y));
    const coordinateMagnitude=Math.max(...nodes.flatMap(n=>[Math.abs(n.x),Math.abs(n.y)]));
    const scale=Math.max(spanX,spanY,Number.MIN_VALUE);
    const tolerance=Math.max(scale*1e-10,Number.EPSILON*coordinateMagnitude*64);
    if(Math.hypot(rx,ry)<=tolerance) {
      if(xi < -1-1e-8 || xi > 1+1e-8 || eta < -1-1e-8 || eta > 1+1e-8) throw new Error("Shared edge midpoint does not lie inside adjacent Q4 element.");
      return {xi:Math.max(-1,Math.min(1,xi)),eta:Math.max(-1,Math.min(1,eta))};
    }
    const det=j00*j11-j01*j10;
    if(!Number.isFinite(det)||Math.abs(det)<=Number.EPSILON*Math.max(Math.abs(j00),Math.abs(j01),Math.abs(j10),Math.abs(j11),Number.MIN_VALUE)**2*32) throw new Error("Cannot invert adjacent Q4 isoparametric mapping at shared edge.");
    xi-=(j11*rx-j01*ry)/det; eta-=(-j10*rx+j00*ry)/det;
    if(!Number.isFinite(xi)||!Number.isFinite(eta)||Math.abs(xi)>4||Math.abs(eta)>4) throw new Error("Q4 inverse mapping failed at shared edge.");
  }
  throw new Error("Q4 inverse mapping did not converge at shared edge.");
}

export function diagnoseQ4StressJumps(
  model: PlaneStressQ4Model, result: PlaneStressQ4Result, formulation: CSTFormulation = "plane-stress", normalizationFloorPa = 1
): StressJumpDiagnostic {
  validateFloor(normalizationFloorPa);
  const nodes = new Map(model.nodes.map(node => [node.id,node]));
  const materials = new Map(model.materials.map(material=>[material.id,material]));
  const elements = new Map(model.elements.map(element=>[element.id,element]));
  const records = findInteriorEdges(model.elements.map(element=>({id:element.id,nodes:element.nodes}))).map(([a,b])=>{
    const point=edgeMidpoint(nodes,a.nodeIds);
    const recover=(id:string)=>{
      const element=elements.get(id);
      if(!element) throw new Error("Stress-jump diagnostic references a missing Q4 element.");
      const enodes=element.nodes.map(nodeId=>nodes.get(nodeId));
      if(enodes.some(node=>!node)) throw new Error("Q4 stress-jump element references a missing node.");
      const material=materials.get(element.material);
      if(!material) throw new Error("Q4 stress-jump element references a missing material.");
      const displacement=element.nodes.flatMap(nodeId=>{
        const value=result.displacement[nodeId];
        if(!value) throw new Error("Q4 stress-jump diagnostic requires nodal displacement results.");
        return [value.ux,value.uy];
      }) as [number,number,number,number,number,number,number,number];
      const natural=inverseQ4(enodes as [Node2D,Node2D,Node2D,Node2D],point);
      return evaluateQ4ElementStateAtNaturalPoint(enodes as [Node2D,Node2D,Node2D,Node2D],material,displacement,natural.xi,natural.eta,formulation).stress;
    };
    return makeRecord(a.id,b.id,a.nodeIds,point,recover(a.id),recover(b.id),normalizationFloorPa);
  });
  return {method:"Q4-one-sided-isoparametric-edge-recovery",normalizationFloorPa,records,
    note:"One-sided Q4 stresses are recovered from each element's displacement field and constitutive law at the same physical edge midpoint; this jump is a diagnostic, not an error estimator or convergence measure."};
}
