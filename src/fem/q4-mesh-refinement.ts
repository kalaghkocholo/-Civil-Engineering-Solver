import type { PlaneStressQ4Model } from "../domain/model";
import { MAX_STRUCTURED_MESH_NODES } from "./mesh-generator";
export type GeneratedQ4ConvergenceLevel={label:string;model:PlaneStressQ4Model};
/** Nested refinement for complete axis-aligned rectilinear Q4 grids; preserves original nodal DOFs/loads and inherits edge tractions, element materials and body forces. */
export function createStructuredQ4ConvergenceLevels(model:PlaneStressQ4Model):GeneratedQ4ConvergenceLevel[]{
 if(!model||model.nodes.length<4||!model.elements.length)throw new Error("Automatic Q4 refinement requires a non-empty rectangular mesh.");
 if(!model.materials.length)throw new Error("Automatic refinement requires material definitions.");
 const xs=[...new Set(model.nodes.map(n=>n.x))].sort((a,b)=>a-b),ys=[...new Set(model.nodes.map(n=>n.y))].sort((a,b)=>a-b),nx=xs.length-1,ny=ys.length-1;
 if(nx<1||ny<1||model.nodes.length!==(nx+1)*(ny+1)||model.elements.length!==nx*ny)throw new Error("Automatic refinement supports complete rectilinear structured Q4 grids only.");
 if(xs.some((v,i)=>!Number.isFinite(v)||(i>0&&v<=xs[i-1]))||ys.some((v,i)=>!Number.isFinite(v)||(i>0&&v<=ys[i-1])))throw new Error("The Q4 mesh has invalid coordinate axes.");
 const xi=new Map(xs.map((v,i)=>[v,i])),yi=new Map(ys.map((v,i)=>[v,i])),nodeAt=new Map<string,string>(),nodesById=new Map(model.nodes.map(n=>[n.id,n]));
 if(nodesById.size!==model.nodes.length)throw new Error("The Q4 mesh contains duplicate node identifiers.");
 for(const n of model.nodes){const i=xi.get(n.x),j=yi.get(n.y);if(i===undefined||j===undefined)throw new Error("Q4 nodes must lie on a rectilinear coordinate grid.");const k=i+","+j;if(nodeAt.has(k))throw new Error("The Q4 mesh contains duplicate grid coordinates.");nodeAt.set(k,n.id);}
 if(nodeAt.size!==(nx+1)*(ny+1))throw new Error("The Q4 mesh is missing one or more structured-grid nodes.");
 const materialIds=new Set(model.materials.map(m=>m.id));if(materialIds.size!==model.materials.length)throw new Error("Material identifiers must be unique.");
 const elemAt=new Map<string,{id:string;material:string}>(),elemById=new Map(model.elements.map(e=>[e.id,e]));
 if(elemById.size!==model.elements.length)throw new Error("Q4 element identifiers must be unique.");
 for(const e of model.elements){if(!materialIds.has(e.material))throw new Error("Element "+e.id+" references an undefined material.");const p=e.nodes.map(id=>{const n=nodesById.get(id);if(!n)throw new Error("Element "+e.id+" references missing node "+id+".");return{x:xi.get(n.x)!,y:yi.get(n.y)!};}),i=p[0].x,j=p[0].y;if(i>=nx||j>=ny)throw new Error("Q4 element "+e.id+" is outside the structured grid.");const expected=[nodeAt.get(i+","+j),nodeAt.get((i+1)+","+j),nodeAt.get((i+1)+","+(j+1)),nodeAt.get(i+","+(j+1))];if(expected.some((id,k)=>id!==e.nodes[k]))throw new Error("Automatic refinement requires consistently oriented axis-aligned rectangular Q4 connectivity.");const k=i+","+j;if(elemAt.has(k))throw new Error("More than one Q4 element occupies a structured cell.");elemAt.set(k,{id:e.id,material:e.material});}
 if(elemAt.size!==nx*ny)throw new Error("The Q4 mesh is missing one or more rectangular elements.");
 for(const s of model.supports)if(!nodesById.has(s.node))throw new Error("Support references missing node "+s.node+".");
 for(const l of model.loads)if(!nodesById.has(l.node))throw new Error("Nodal load references missing node "+l.node+".");
 const tractions=model.edgeTractions??[],body=model.bodyForces??[];
 for(const t of tractions)if(!elemById.has(t.element)||!Number.isInteger(t.edge)||t.edge<0||t.edge>3)throw new Error("Edge traction "+t.id+" has an invalid element or Q4 edge.");
 for(const f of body)if(!elemById.has(f.element))throw new Error("Body force "+f.id+" references a missing element.");
 const levels:GeneratedQ4ConvergenceLevel[]=[{label:"Current "+nx+"×"+ny,model:structuredClone(model)}];
 for(const factor of [2,4]){
  const rx=nx*factor,ry=ny*factor,count=(rx+1)*(ry+1);
  if(!Number.isSafeInteger(count)||count>MAX_STRUCTURED_MESH_NODES)throw new Error("Automatic refinement would create "+count+" nodes; current limit is "+MAX_STRUCTURED_MESH_NODES+". Reduce the base mesh density.");
  const nodes=Array.from({length:count},(_,id)=>{const i=id%(rx+1),j=Math.floor(id/(rx+1)),ci=Math.min(nx-1,Math.floor(i/factor)),cj=Math.min(ny-1,Math.floor(j/factor)),u=i/factor-ci,v=j/factor-cj;return{id:"N"+(id+1),x:xs[ci]+u*(xs[ci+1]-xs[ci]),y:ys[cj]+v*(ys[cj+1]-ys[cj])};});
  const nid=(i:number,j:number)=>"N"+(j*(rx+1)+i+1),elements:PlaneStressQ4Model["elements"]=[],parentByChild=new Map<string,string>(),childAt=new Map<string,PlaneStressQ4Model["elements"][number]>();
  for(let j=0;j<ry;j++)for(let i=0;i<rx;i++){const ci=Math.floor(i/factor),cj=Math.floor(j/factor),parent=elemAt.get(ci+","+cj)!,id="Q"+(j*rx+i+1);const child={id,nodes:[nid(i,j),nid(i+1,j),nid(i+1,j+1),nid(i,j+1)] as [string,string,string,string],material:parent.material};elements.push(child);childAt.set(i+","+j,child);parentByChild.set(id,parent.id);}
  const mapNode=(id:string)=>{const n=nodesById.get(id)!;return nid(xi.get(n.x)!*factor,yi.get(n.y)!*factor);};
  const supports=model.supports.map(s=>({...s,node:mapNode(s.node)})),loads=model.loads.map(l=>({...l,node:mapNode(l.node)}));
  const edgeTractions:NonNullable<PlaneStressQ4Model["edgeTractions"]>=[];
  tractions.forEach((t,index)=>{const e=elemById.get(t.element)!,p=nodesById.get(e.nodes[0])!,i=xi.get(p.x)!,j=yi.get(p.y)!;for(let k=0;k<factor;k++){let ci=i,cj=j;if(t.edge===0){ci=i*factor+k;cj=j*factor;}else if(t.edge===1){ci=i*factor+factor-1;cj=j*factor+k;}else if(t.edge===2){ci=i*factor+k;cj=j*factor+factor-1;}else{ci=i*factor;cj=j*factor+k;}const child=childAt.get(ci+","+cj);if(!child)throw new Error("Could not map edge traction "+t.id+" onto refined child edge.");edgeTractions.push({...t,id:t.id+"-R"+(index+1)+"-"+(k+1),element:child.id});}});
  const bodyForces:NonNullable<PlaneStressQ4Model["bodyForces"]>=[];
  body.forEach((f,index)=>{for(const [childId,parentId] of parentByChild)if(parentId===f.element){const child=elements.find(e=>e.id===childId)!;bodyForces.push({...f,id:f.id+"-R"+(index+1)+"-"+child.id,element:child.id});}});
  levels.push({label:"Refined ×"+factor+" ("+rx+"×"+ry+")",model:{nodes,materials:model.materials.map(m=>({...m})),elements,loads,supports,edgeTractions,bodyForces}});
 }
 return levels;
}