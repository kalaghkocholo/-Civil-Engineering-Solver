#!/usr/bin/env python3
"""Independent NumPy reference generator for the 2D truss verification suite.
Run from repo root: python3 scripts/truss-verification/generate_numpy_truss_fixtures.py
SI: coordinates m, E Pa, area m^2, loads N. JSON floats use 17 significant digits.
"""
import json, math, sys
from pathlib import Path
import numpy as np

SEED = 20261231
OUT = Path("src/fem/fixtures/truss-numpy-reference-fixtures.json")

def f(x): return float(format(float(x), ".17g"))

def reference(model):
    nodes, members = model["nodes"], model["members"]
    ix = {n["id"]: 2*i for i,n in enumerate(nodes)}
    K = np.zeros((2*len(nodes), 2*len(nodes)))
    F = np.zeros(2*len(nodes))
    geo = {}
    for load in model["loads"]:
        i=ix[load["node"]]; F[i]+=load["fx"]; F[i+1]+=load["fy"]
    for m in members:
        ia,ib=ix[m["a"]],ix[m["b"]]; a,b=nodes[ia//2],nodes[ib//2]
        dx,dy=b["x"]-a["x"],b["y"]-a["y"]; L=math.hypot(dx,dy); c,s=dx/L,dy/L
        ea=m["E"]*m["A"]; k=ea/L
        q=k*np.array([[c*c,c*s,-c*c,-c*s],[c*s,s*s,-c*s,-s*s],[-c*c,-c*s,c*c,c*s],[-c*s,-s*s,c*s,s*s]])
        d=[ia,ia+1,ib,ib+1]; K[np.ix_(d,d)]+=q; geo[m["id"]]=(c,s,L,ea,m["A"])
    fixed=set()
    for s in model["supports"]:
        i=ix[s["node"]]
        if s["ux"]: fixed.add(i)
        if s["uy"]: fixed.add(i+1)
    free=[i for i in range(len(F)) if i not in fixed]
    Kf=K[np.ix_(free,free)]; u=np.zeros(len(F)); u[free]=np.linalg.solve(Kf,F[free])
    R=K@u-F
    N=[]
    for m in members:
        c,s,L,ea,A=geo[m["id"]]; ia,ib=ix[m["a"]],ix[m["b"]]
        ext=c*(u[ib]-u[ia])+s*(u[ib+1]-u[ia+1]); N.append(f(ea/L*ext))
    reactions=[f(R[0]),f(R[1]),f(R[2]),f(R[3])]
    applied=np.array([sum(x["fx"] for x in model["loads"]),sum(x["fy"] for x in model["loads"])])
    balance=np.array([sum(reactions[0::2]),sum(reactions[1::2])])+applied
    moment=sum(n["x"]*R[2*i+1]-n["y"]*R[2*i] for i,n in enumerate(nodes))
    load=model["loads"][0]; cnode=nodes[2]
    moment+=cnode["x"]*load["fy"]-cnode["y"]*load["fx"]
    diag=np.sqrt(np.diag(Kf)); Ks=Kf/np.outer(diag,diag)
    return [f(u[4]),f(u[5]),*N,*reactions,f(np.linalg.norm(R[free])),f(balance[0]),f(balance[1]),f(moment),f(max(1,np.linalg.norm(applied))),f(np.linalg.cond(Kf,1)),f(np.linalg.cond(Ks,1))]

def main():
    rng=np.random.default_rng(SEED); rows=[]
    rotations=[0,math.pi/2,math.pi/4,-math.pi/3,math.pi/6,math.pi/3]
    for i in range(32):
        L=float(rng.uniform(.8,4.5)); h=float(rng.uniform(.45,3.8)); p=float(rng.uniform(.2,.8)); t=rotations[i%len(rotations)]
        c,s=math.cos(t),math.sin(t)
        raw=[(0,0),(L,0),(p*L,h)]
        nodes=[{"id":n,"x":f(x*c-y*s),"y":f(x*s+y*c)} for n,(x,y) in zip(("A","B","C"),raw)]
        E,A=f(10**rng.uniform(9.5,11.5)),f(10**rng.uniform(-4.2,-2))
        members=[{"id":mid,"a":a,"b":b,"E":E,"A":A} for mid,a,b in (("AB","A","B"),("AC","A","C"),("BC","B","C"))]
        theta=float(rng.uniform(-math.pi,math.pi)); P=float(rng.uniform(1e3,3e5))
        loads=[{"node":"C","fx":f(P*math.cos(theta)),"fy":f(P*math.sin(theta))}]
        model={"nodes":nodes,"members":members,"loads":loads,"supports":[{"node":"A","ux":True,"uy":True},{"node":"B","ux":True,"uy":True}]}
        rows.append([f"numpy-truss-{i+1:02d}",[nodes[1]["x"],nodes[1]["y"],nodes[2]["x"],nodes[2]["y"]],[E,A],[loads[0]["fx"],loads[0]["fy"]],reference(model)])
    invalid=[["duplicate-node-id","duplicate-id"],["missing-connectivity","missing-reference"],["zero-length-member","zero-length"],["zero-young-modulus","invalid-property"],["negative-area","invalid-property"],["non-finite-load","non-finite"],["mechanism","mechanism"]]
    payload={"schemaVersion":1,"seed":SEED,"pythonVersion":sys.version.split()[0],"numpyVersion":np.__version__,"validFixtureCount":32,"invalidFixtureCount":7,"maxNodeCount":3,"rowSchema":["id","Bxy,Cxy","uniform E,A","load Fx,Fy","uCx,uCy,Nab,Nac,Nbc,RAx,RAy,RBx,RBy,freeResidual,forceBalanceX,forceBalanceY,momentBalance,loadScale,cond1Raw,cond1Scaled"],"valid":rows,"invalid":invalid}
    OUT.parent.mkdir(parents=True,exist_ok=True); OUT.write_text(json.dumps(payload,separators=(",",":"),allow_nan=False)+"\n",encoding="utf-8")
    print(json.dumps({"valid":32,"invalid":7,"seed":SEED,"maxNodes":3,"python":payload["pythonVersion"],"numpy":np.__version__,"output":str(OUT)}))
if __name__=="__main__": main()
