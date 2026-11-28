import type { PlaneStressQ4Model } from "../domain/model";
import { generateStructuredQ4Rectangle } from "./mesh-generator";
export type GeneratedQ4ConvergenceLevel = { label: string; model: PlaneStressQ4Model };
function near(a:number,b:number):boolean{return Math.abs(a-b)<=1e-8*Math.max(1,Math.abs(a),Math.abs(b));}
/** Conservative auto-refinement: uniform single-material rectangle, fixed left edge, right-edge traction, uniform body force. Unsupported topology is rejected. */
export function createStructuredQ4ConvergenceLevels(model:PlaneStressQ4Model):GeneratedQ4ConvergenceLevel[]{
 if(model.nodes.length<4||!model.elements.length)throw new Error("Automatic Q4 refinement requires a non-empty rectangular mesh.");
 if(model.materials.length!==1)throw new Error("Automatic refinement currently requires exactly one material definition.");
 const material=model.materials[0],xs=[...new Set(model.nodes.map(n=>n.x))].sort((a,b)=>a-b),ys=[...new Set(model.nodes.map(n=>n.y))].sort((a,b)=>a-b),nx=xs.length-1,ny=ys.length-1;
 if(nx<1||ny<1||model.nodes.length!==(nx+1)*(ny+1)||model.elements.length!==nx*ny)throw new Error("Automatic refinement supports complete structured rectangular Q4 grids only.");
 const width=xs[nx]-xs[0],height=ys[ny]-ys[0],dx=width/nx,dy=height/ny;
 if(!Number.isFinite(width)||!Number.isFinite(height)||width<=0||height<=0)throw new Error("The Q4 mesh has invalid rectangular bounds.");
 const nodeAt=new Map<string,string>();
 for(const n of model.nodes){const i=Math.round((n.x-xs[0])/dx),j=Math.round((n.y-ys[0])/dy);if(i<0||i>nx||j<0||j>ny||!near(n.x,xs[0]+i*dx)||!near(n.y,ys[0]+j*dy))throw new Error("Automatic refinement requires uniform spacing in both mesh directions.");const k=i+","+j;if(nodeAt.has(k))throw new Error("The Q4 mesh contains duplicate structured-grid coordinates.");nodeAt.set(k,n.id);}
 const elementAt=new Map<string,string>(),elementById=new Map(model.elements.map(e=>[e.id,e]));
 for(const e of model.elements){if(e.material!==material.id)throw new Error("Automatic refinement requires every Q4 element to use the same material.");const p=e.nodes.map(id=>model.nodes.find(n=>n.id===id));if(p.some(n=>!n))throw new Error("Q4 element references a missing node.");const q=p as NonNullable<typeof p[number]>[],cx=q.reduce((s,n)=>s+n.x/4,0),cy=q.reduce((s,n)=>s+n.y/4,0),i=Math.floor((cx-xs[0])/dx),j=Math.floor((cy-ys[0])/dy),k=i+","+j;if(i<0||i>=nx||j<0||j>=ny||elementAt.has(k))throw new Error("The Q4 mesh is not a one-element-per-cell structured rectangle.");const expected=[nodeAt.get(i+","+j),nodeAt.get((i+1)+","+j),nodeAt.get((i+1)+","+(j+1)),nodeAt.get(i+","+(j+1))];if(expected.some((id,index)=>id!==e.nodes[index]))throw new Error("Automatic refinement requires consistently oriented rectangular Q4 connectivity.");elementAt.set(k,e.id);}
 if(elementAt.size!==nx*ny||nodeAt.size!==(nx+1)*(ny+1))throw new Error("The Q4 mesh is not a complete structured rectangle.");
 const supports=model.supports.filter(s=>s.ux!==null||s.uy!==null),supportNodes=supports.map(s=>({s,n:model.nodes.find(n=>n.id===s.node)}));
 if(supportNodes.some(v=>!v.n||!near(v.n.x,xs[0])))throw new Error("Automatic refinement currently preserves supports only on the complete left boundary.");
 if(supports.length!==ny+1)throw new Error("Automatic refinement requires support definitions at every left-boundary node.");
 const ux=supports[0]?.ux??null,uy=supports[0]?.uy??null;if(supports.some(s=>s.ux!==ux||s.uy!==uy))throw new Error("Automatic refinement requires uniform prescribed displacements along the left boundary.");
 if(model.loads.some(l=>Math.abs(l.fx)>1e-12||Math.abs(l.fy)>1e-12))throw new Error("Automatic refinement does not yet remap concentrated nodal loads; use the manual mesh-level API.");
 const tractions=model.edgeTractions??[];
 for(const t of tractions){const e=elementById.get(t.element);if(!e||t.edge!==1)throw new Error("Automatic refinement currently supports right-boundary edge tractions only.");const p=e.nodes.map(id=>model.nodes.find(n=>n.id===id)!);if(!near(p[1].x,xs[nx])||!near(p[2].x,xs[nx]))throw new Error("An edge traction is not located on the right boundary.");}
 const body=model.bodyForces??[],bodyByElement=new Map(body.map(f=>[f.element,f]));if(bodyByElement.size!==body.length)throw new Error("Duplicate body-force definitions are not supported.");
 if(body.length&&body.length!==model.elements.length)throw new Error("Automatic refinement requires body force on every element or none.");
 const bx=body[0]?.bx??0,by=body[0]?.by??0;if(body.some(f=>!near(f.bx,bx)||!near(f.by,by)))throw new Error("Automatic refinement requires a uniform body-force density.");
 if(body.some(f=>!elementById.has(f.element)))throw new Error("A body force references a missing element.");
 const levels:GeneratedQ4ConvergenceLevel[]=[{label:"Current "+nx+"×"+ny,model:structuredClone(model)}];
 for(const factor of [2,4]){const rx=nx*factor,ry=ny*factor,mesh=generateStructuredQ4Rectangle({width,height,divisionsX:rx,divisionsY:ry,materialId:material.id}),nodes=mesh.nodes.map(n=>({...n,x:n.x+xs[0],y:n.y+ys[0]})),newSupports=nodes.filter(n=>near(n.x,xs[0])).map(n=>({node:n.id,ux,uy})),newTractions=[];
 for(let j=0;j<ry;j++){const ym=ys[0]+(j+.5)*height/ry,sj=Math.min(ny-1,Math.floor((ym-ys[0])/dy)),sourceId=elementAt.get((nx-1)+","+sj),source=tractions.find(t=>t.element===sourceId);if(source)newTractions.push({id:"TR-"+(j+1),element:"Q"+(j*rx+rx),edge:1 as const,tx:source.tx,ty:source.ty});}
 const newBody=body.length?mesh.elements.map(e=>{const p=e.nodes.map(id=>nodes.find(n=>n.id===id)!),cx=p.reduce((s,n)=>s+n.x/4,0),cy=p.reduce((s,n)=>s+n.y/4,0),i=Math.min(nx-1,Math.floor((cx-xs[0])/dx)),j=Math.min(ny-1,Math.floor((cy-ys[0])/dy)),source=bodyByElement.get(elementAt.get(i+","+j)!);if(!source)throw new Error("Body-force mapping failed for a refined element.");return{id:"BF-"+e.id,element:e.id,bx:source.bx,by:source.by};}):[];
 levels.push({label:"Refined ×"+factor+" ("+rx+"×"+ry+")",model:{...mesh,nodes,materials:model.materials.map(m=>({...m})),loads:[],supports:newSupports,edgeTractions:newTractions,bodyForces:newBody}});}
 return levels;
}