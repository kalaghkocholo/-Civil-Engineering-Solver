export type GaussRuleOrder = 1 | 2 | 3;
export type GaussEvaluationPoint = { subinterval:number; naturalCoordinate:number; physicalCoordinate:number; weight:number; functionValue:number; weightedValue:number };
export type GaussIntegralResult = { method:"composite"; order:GaussRuleOrder; lowerBound:number; upperBound:number; subintervals:number; value:number; evaluations:GaussEvaluationPoint[] };
export type AdaptiveGaussIntegralResult = Omit<GaussIntegralResult,"method"> & { method:"adaptive"; estimatedAbsoluteError:number; estimatedRelativeErrorPercent:number|null; totalEvaluations:number; validationEvaluations:number; validationWarnings:string[]; absoluteTolerance:number; relativeTolerance:number; maxDepth:number };
type Token={type:"number"|"identifier"|"operator"|"left-paren"|"right-paren"|"comma";value:string};
const FUNCTIONS:Record<string,(v:number)=>number>={sin:Math.sin,cos:Math.cos,tan:Math.tan,asin:Math.asin,acos:Math.acos,atan:Math.atan,sinh:Math.sinh,cosh:Math.cosh,tanh:Math.tanh,exp:Math.exp,log:Math.log,ln:Math.log,log10:Math.log10,sqrt:Math.sqrt,abs:Math.abs,floor:Math.floor,ceil:Math.ceil};
function tokenize(source:string):Token[]{const out:Token[]=[];let i=0;while(i<source.length){if(/\s/.test(source[i])){i++;continue;}const rest=source.slice(i),num=rest.match(/^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/);if(num){out.push({type:"number",value:num[0]});i+=num[0].length;continue;}const id=rest.match(/^[a-zA-Z_][a-zA-Z_0-9]*/);if(id){out.push({type:"identifier",value:id[0].toLowerCase()});i+=id[0].length;continue;}const c=source[i];if("+-*/^".includes(c))out.push({type:"operator",value:c});else if(c==="(")out.push({type:"left-paren",value:c});else if(c===")")out.push({type:"right-paren",value:c});else if(c===",")out.push({type:"comma",value:c});else throw new Error(`Unsupported character "${c}" in the integrand.`);i++;}if(!out.length)throw new Error("Enter an integrand before calculating.");return out;}
export function compileIntegrand(source:string):(x:number)=>number{const ts=tokenize(source);let i=0;const peek=()=>ts[i],take=()=>ts[i++];const expect=(type:Token["type"],message:string)=>{if(peek()?.type!==type)throw new Error(message);return take();};
const primary=():((x:number)=>number)=>{const t=peek();if(!t)throw new Error("Unexpected end of integrand.");if(t.type==="number"){const v=Number(take().value);return()=>v;}if(t.type==="left-paren"){take();const f=add();expect("right-paren",'Missing closing ")".');return f;}if(t.type==="identifier"){const name=take().value;if(name==="x")return x=>x;if(name==="pi")return()=>Math.PI;if(name==="e")return()=>Math.E;const fn=FUNCTIONS[name];if(!fn)throw new Error(`Unknown symbol or function "${name}".`);expect("left-paren",`Function "${name}" requires parentheses, e.g. ${name}(x).`);const arg=add();expect("right-paren",`Missing closing ")" after ${name}.`);return x=>fn(arg(x));}throw new Error(`Unexpected token "${t.value}".`);};
const power=():((x:number)=>number)=>{const a=primary();if(peek()?.type==="operator"&&peek()?.value==="^"){take();const b=unary();return x=>a(x)**b(x);}return a;};
const unary=():((x:number)=>number)=>{if(peek()?.type==="operator"&&(peek()?.value==="+"||peek()?.value==="-")){const s=take().value,f=unary();return x=>(s==="-"?-1:1)*f(x);}return power();};
const mul=():((x:number)=>number)=>{let a=unary();while(peek()?.type==="operator"&&(peek()?.value==="*"||peek()?.value==="/")){const op=take().value,b=unary(),old=a;a=x=>op==="*"?old(x)*b(x):old(x)/b(x);}return a;};
const add=():((x:number)=>number)=>{let a=mul();while(peek()?.type==="operator"&&(peek()?.value==="+"||peek()?.value==="-")){const op=take().value,b=mul(),old=a;a=x=>op==="+"?old(x)+b(x):old(x)-b(x);}return a;};
const fn=add();if(i!==ts.length)throw new Error(`Unexpected token "${peek()?.value}". Check the expression syntax.`);return x=>{const v=fn(x);if(!Number.isFinite(v))throw new Error(`The integrand is not finite at x = ${x.toPrecision(6)}.`);return v;};}
const RULES:Record<GaussRuleOrder,{nodes:number[];weights:number[]}>={
1:{nodes:[0],weights:[2]},2:{nodes:[-1/Math.sqrt(3),1/Math.sqrt(3)],weights:[1,1]},3:{nodes:[-Math.sqrt(3/5),0,Math.sqrt(3/5)],weights:[5/9,8/9,5/9]}};
function safeTripleProduct(a:number,b:number,c:number):number{const values=[a,b,c];if(values.some(value=>value===0))return 0;const orders=[[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]];for(const [i,j,k] of orders){const pair=values[i]*values[j];if(Number.isFinite(pair)&&pair!==0){const result=pair*values[k];if(Number.isFinite(result)&&result!==0)return result;}}const fallback=a*(b*c);return Number.isFinite(fallback)?fallback:Number.NaN;}
function intervalInterpolate(a:number,b:number,fraction:number):number{if(fraction===0)return a;if(fraction===1)return b;const difference=b-a;return Number.isFinite(difference)?a+difference*fraction:(1-fraction)*a+fraction*b;}
function intervalMidpoint(a:number,b:number):number{return intervalInterpolate(a,b,0.5);}
function intervalHalfLength(a:number,b:number):number{const difference=b-a;return Number.isFinite(difference)?difference/2:b/2-a/2;}
export function integrateGaussLegendre(integrand:string,a:number,b:number,order:GaussRuleOrder):GaussIntegralResult{if(!Number.isFinite(a)||!Number.isFinite(b))throw new Error("Integration limits must be finite numbers.");const f=compileIntegrand(integrand),rule=RULES[order],mid=intervalMidpoint(a,b),half=intervalHalfLength(a,b);const evaluations=rule.nodes.map((xi,i)=>{const x=mid+half*xi,fx=f(x),w=rule.weights[i];return{subinterval:1,naturalCoordinate:xi,physicalCoordinate:x,weight:w,functionValue:fx,weightedValue:safeTripleProduct(half,w,fx)};});const value=evaluations.reduce((s,p)=>s+p.weightedValue,0);if(!Number.isFinite(value))throw new Error("The integral result is not finite.");return{method:"composite",order,lowerBound:a,upperBound:b,subintervals:1,value,evaluations};}
export type GaussRefinementEstimate={coarse:GaussIntegralResult;refined:GaussIntegralResult;absoluteDifference:number;relativeDifferencePercent:number|null};
export function integrateCompositeGaussLegendre(integrand:string,a:number,b:number,order:GaussRuleOrder,subintervals:number):GaussIntegralResult{
if(!Number.isInteger(subintervals)||subintervals<1||subintervals>1000)throw new Error("Subinterval count must be an integer between 1 and 1000.");
if(!Number.isFinite(a)||!Number.isFinite(b))throw new Error("Integration limits must be finite numbers.");
const evaluate=compileIntegrand(integrand),rule=RULES[order],evaluations:GaussEvaluationPoint[]=[];
for(let panel=0;panel<subintervals;panel++){const panelA=intervalInterpolate(a,b,panel/subintervals),panelB=panel===subintervals-1?b:intervalInterpolate(a,b,(panel+1)/subintervals),midpoint=intervalMidpoint(panelA,panelB),halfLength=intervalHalfLength(panelA,panelB);
rule.nodes.forEach((naturalCoordinate,index)=>{const physicalCoordinate=midpoint+halfLength*naturalCoordinate,functionValue=evaluate(physicalCoordinate),weight=rule.weights[index];evaluations.push({subinterval:panel+1,naturalCoordinate,physicalCoordinate,weight,functionValue,weightedValue:safeTripleProduct(halfLength,weight,functionValue)});});}
const value=evaluations.reduce((sum,p)=>sum+p.weightedValue,0);if(!Number.isFinite(value))throw new Error("The integral result is not finite.");
return{method:"composite",order,lowerBound:a,upperBound:b,subintervals,value,evaluations};}
export function estimateGaussRefinementDifference(integrand:string,a:number,b:number,order:GaussRuleOrder,subintervals:number):GaussRefinementEstimate{
if(subintervals>500)throw new Error("Refinement estimation supports at most 500 starting subintervals.");
const coarse=integrateCompositeGaussLegendre(integrand,a,b,order,subintervals),refined=integrateCompositeGaussLegendre(integrand,a,b,order,subintervals*2),absoluteDifference=Math.abs(refined.value-coarse.value);
const relativeDifferencePercent=Math.abs(refined.value)>Number.EPSILON?absoluteDifference/Math.abs(refined.value)*100:null;
return{coarse,refined,absoluteDifference,relativeDifferencePercent};}

export type AdaptiveGaussOptions={absoluteTolerance?:number;relativeTolerance?:number;maxDepth?:number;maxEvaluations?:number};
export function integrateAdaptiveGaussLegendre(integrand:string,a:number,b:number,order:GaussRuleOrder,options:AdaptiveGaussOptions={}):AdaptiveGaussIntegralResult {
 if(!Number.isFinite(a)||!Number.isFinite(b))throw new Error("Integration limits must be finite numbers.");
 const absoluteTolerance=options.absoluteTolerance??1e-8,relativeTolerance=options.relativeTolerance??1e-6,maxDepth=options.maxDepth??16,maxEvaluations=options.maxEvaluations??50000;
 if(!Number.isFinite(absoluteTolerance)||absoluteTolerance<=0)throw new Error("Absolute tolerance must be a positive finite number.");
 if(!Number.isFinite(relativeTolerance)||relativeTolerance<0)throw new Error("Relative tolerance must be a finite non-negative number.");
 if(!Number.isInteger(maxDepth)||maxDepth<1||maxDepth>24)throw new Error("Maximum adaptive depth must be an integer between 1 and 24.");
 const minimumEvaluations=34+order*3;if(!Number.isInteger(maxEvaluations)||maxEvaluations<minimumEvaluations||maxEvaluations>200000)throw new Error(`Evaluation budget must be an integer between ${minimumEvaluations} and 200000.`);
 const evaluate=compileIntegrand(integrand),rule=RULES[order];let totalEvaluations=0,validationEvaluations=0,acceptedError=0,leafCount=0;const validationWarnings:string[]=[];
 const panel=(left:number,right:number):{value:number;points:GaussEvaluationPoint[]}=>{
  const mid=intervalMidpoint(left,right),half=intervalHalfLength(left,right),points=rule.nodes.map((xi,index)=>{
   if(totalEvaluations>=maxEvaluations)throw new Error(`Adaptive integration stopped: evaluation budget (${maxEvaluations}) exhausted before meeting tolerance.`);
   const x=mid+half*xi,fx=evaluate(x),weight=rule.weights[index];totalEvaluations++;
   return{subinterval:0,naturalCoordinate:xi,physicalCoordinate:x,weight,functionValue:fx,weightedValue:safeTripleProduct(half,weight,fx)};
  });
  return{value:points.reduce((sum,p)=>sum+p.weightedValue,0),points};
 };
 const validatePanel=(left:number,right:number)=>{
  const samples=Array.from({length:17},(_,index)=>index/16).map(fraction=>{
   if(totalEvaluations>=maxEvaluations)throw new Error(`Adaptive integration stopped: evaluation budget (${maxEvaluations}) exhausted during independent validation.`);
   const x=intervalInterpolate(left,right,fraction);
   let value:number;
   try{value=evaluate(x);}catch{throw new Error(`Adaptive validation found a non-finite integrand value at x = ${x.toPrecision(6)}. The interval may contain a singularity or endpoint discontinuity; improper integrals are not supported.`);}
   totalEvaluations++;validationEvaluations++;
   return{x,value};
  });
  const magnitudes=samples.map(sample=>Math.abs(sample.value)).sort((x,y)=>x-y),medianMagnitude=magnitudes[8];
  for(let i=1;i<samples.length;i++){
   const jump=Math.abs(samples[i].value-samples[i-1].value);
   if(jump>0.5*Math.max(medianMagnitude,1e-12)){
    const warning=`Abrupt change detected by 17 independent samples in [${left.toPrecision(5)}, ${right.toPrecision(5)}]. Check for a narrow spike, discontinuity, or singularity.`;
    if(!validationWarnings.includes(warning))validationWarnings.push(warning);
    break;
   }
  }
 };
 const recurse=(left:number,right:number,localAbsTolerance:number,depth:number):{value:number;points:GaussEvaluationPoint[]}=>{
  const coarse=panel(left,right),mid=intervalMidpoint(left,right),leftFine=panel(left,mid),rightFine=panel(mid,right),fineValue=leftFine.value+rightFine.value;
  const errorIndicator=Math.abs(fineValue-coarse.value),localTolerance=localAbsTolerance+relativeTolerance*Math.abs(fineValue);
  if(errorIndicator<=localTolerance){validatePanel(left,right);acceptedError+=errorIndicator;leafCount+=2;return{value:fineValue,points:[...leftFine.points,...rightFine.points]};}
  if(depth>=maxDepth)throw new Error(`Adaptive integration did not meet tolerance at maximum depth ${maxDepth}. Estimated local difference: ${errorIndicator.toExponential(3)}; allowed: ${localTolerance.toExponential(3)}. Increase depth or relax tolerance.`);
  const leftResult=recurse(left,mid,localAbsTolerance/2,depth+1),rightResult=recurse(mid,right,localAbsTolerance/2,depth+1);
  return{value:leftResult.value+rightResult.value,points:[...leftResult.points,...rightResult.points]};
 };
 validatePanel(a,b);
 const result=recurse(a,b,absoluteTolerance,0),value=result.value;
 if(!Number.isFinite(value)||!Number.isFinite(acceptedError))throw new Error("Adaptive integral result is not finite.");
 const evaluations=result.points.map((point,index)=>({...point,subinterval:Math.floor(index/order)+1}));
 return{method:"adaptive",order,lowerBound:a,upperBound:b,subintervals:leafCount,value,evaluations,estimatedAbsoluteError:acceptedError,estimatedRelativeErrorPercent:Math.abs(value)>Number.EPSILON?acceptedError/Math.abs(value)*100:null,totalEvaluations,validationEvaluations,validationWarnings,absoluteTolerance,relativeTolerance,maxDepth};
}


export type GaussKronrod15Result = {
 method:"gauss-kronrod-15";
 lowerBound:number;
 upperBound:number;
 subintervals:number;
 value:number;
 embeddedGaussValue:number;
 embeddedDifference:number;
 evaluations:number;
};

/** Independent embedded Gauss(7)-Kronrod(15) composite cross-check. */
export function integrateCompositeGaussKronrod15(integrand:string,a:number,b:number,subintervals:number):GaussKronrod15Result {
 if(!Number.isFinite(a)||!Number.isFinite(b)) throw new Error("Integration limits must be finite numbers.");
 if(!Number.isInteger(subintervals)||subintervals<1||subintervals>1000) throw new Error("Gauss–Kronrod cross-check panels must be an integer between 1 and 1000.");
 const f=compileIntegrand(integrand);
 const x=[0.9914553711208126,0.9491079123427585,0.8648644233597691,0.7415311855993945,0.5860872354676911,0.4058451513773972,0.2077849550078985,0];
 const wk=[0.02293532201052922,0.06309209262997855,0.1047900103222502,0.1406532597155259,0.1690047266392679,0.1903505780647854,0.2044329400752989,0.2094821410847278];
 const wg=[0.1294849661688697,0.2797053914892766,0.3818300505051189,0.4179591836734694];
 let value=0,embeddedGaussValue=0,evaluations=0;
 for(let panel=0;panel<subintervals;panel++){
  const left=intervalInterpolate(a,b,panel/subintervals),right=panel===subintervals-1?b:intervalInterpolate(a,b,(panel+1)/subintervals),mid=intervalMidpoint(left,right),half=intervalHalfLength(left,right);
  let kronrod=0,gauss=0;
  for(let i=0;i<8;i++){
   if(i===7){const v=f(mid);evaluations++;kronrod+=wk[i]*v;gauss+=wg[3]*v;continue;}
   const offset=half*x[i],vLeft=f(mid-offset),vRight=f(mid+offset);evaluations+=2;
   const pair=vLeft+vRight;kronrod+=wk[i]*pair;
   if(i===1)gauss+=wg[0]*pair;
   else if(i===3)gauss+=wg[1]*pair;
   else if(i===5)gauss+=wg[2]*pair;
  }
  value+=half*kronrod;embeddedGaussValue+=half*gauss;
 }
 if(!Number.isFinite(value)||!Number.isFinite(embeddedGaussValue)) throw new Error("Gauss–Kronrod cross-check produced a non-finite result.");
 return{method:"gauss-kronrod-15",lowerBound:a,upperBound:b,subintervals,value,embeddedGaussValue,embeddedDifference:Math.abs(value-embeddedGaussValue),evaluations};
}
