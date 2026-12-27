import assert from 'node:assert/strict'
import {cpus} from 'node:os'
import {graph,pick} from './model.mjs'
import {solve,optimize} from './engine.mjs'
import {verify,checkPlan} from './verify.mjs'
import {json} from './io.mjs'
import {orchard,overnight} from './samples.mjs'
const seed=901752
let state=seed
function rand(n){
  state=(Math.imul(state,1664525)+1013904223)>>>0
  return Math.floor(state/4294967296*n)
}
const list=(n,fn)=>Array.from({length:n},(_,i)=>fn(i))
function large(i){
  const days=28
  const sites=list(8,s=>({name:'Hub '+s,wash:list(days,()=>1000+rand(1600)),
    delay:1+rand(i===2?56:4),fee:rand(18)}))
  const lanes=list(64,k=>{
    const a=k%8,b=(a+1+Math.floor(k/16))%8
    return [a,b,k%16<8?'C':'D',1+rand(i===2?56:3),rand(8),list(days,()=>200+rand(500))]
  })
  const trips=list(500,()=>{
    const a=rand(8)
    return [a,i===0?a:rand(8),rand(days),1+rand(i===2?56:10),10+rand(450)]
  })
  return {days,sites,lanes,trips}
}
function full(){
  const results=[]
  for(let i=0;i<4;i++){
    const j=large(i),start=performance.now()
    try{
      const r=solve(j)
      verify(j,r)
      results.push({i,ms:performance.now()-start,MiB:process.resourceUsage().maxRSS/1024,plans:r.plans.length,
        proofBytes:Buffer.byteLength(json({job:j,price:8,result:r}))})
    }catch(err){
      if(err.message!=='curve limit: use quote')throw err
      results.push({i,ms:performance.now()-start,MiB:process.resourceUsage().maxRSS/1024,error:err.message})
    }
  }
  return {seed,results}
}
function stress(){
  const results=[]
  for(let i=0;i<4;i++){
    const j=large(i),rate=[[0,1],[8,1],[19,1],null][i]
    const start=performance.now(),g=graph(j),x=optimize(g,rate)
    assert.ok(x.plan)
    checkPlan(g,x.plan,x.dual,rate)
    const ms=performance.now()-start,MiB=process.resourceUsage().maxRSS/1024
    results.push({i,rate,ms,MiB,fleet:x.plan.fleet,operating:x.plan.operating})
    assert.ok(ms<5000&&MiB<256,json(results))
  }
  return {seed,node:process.version,cpu:cpus()[0].model,results}
}
function compare(timed){
  const results=[],prices=[0,2,5,8,10,13,20,50]
  const summary={queries:0,beatBoth:0,beatLean:0,beatCheap:0,leanRegret:0,cheapRegret:0,allTied:0,understates:0}
  const timing=[]
  function run(j,name){
    const start=performance.now(),r=solve(j)
    verify(j,r)
    assert.ok(r.plans)
    timing.push(performance.now()-start)
    const lower=Math.ceil(j.trips.reduce((sum,a)=>sum+a[3]*a[4],0)/j.days)
    const plans=r.plans.map(({fleet,operating})=>[fleet,operating])
    if(lower<plans.at(-1)[0])summary.understates++
    const records=prices.map(p=>{
      const cost=plans.map(([f,c])=>c+f*p)
      const index=pick(r,p),best=cost[index]
      assert.equal(best,Math.min(...cost))
      const cheap=cost[0]-best,lean=cost.at(-1)-best
      summary.queries++
      summary.beatCheap+=Number(cheap>0);summary.beatLean+=Number(lean>0)
      summary.beatBoth+=Number(cheap>0&&lean>0)
      summary.allTied+=Number(!cheap&&!lean)
      summary.cheapRegret+=cheap;summary.leanRegret+=lean
      return [index,best,cheap,lean]
    })
    results.push({name,lower,plans,switches:r.switches,records})
  }
  run(orchard,'orchard');run(overnight,'overnight')
  for(let i=0;i<48;i++){
    const j=structuredClone(orchard)
    // Daily waits are available. Smaller volumes and uncongested lanes
    // keep a feasible path even when departure days move.
    for(const s of j.sites){
      s.fee=rand(20);s.delay=1+rand(4);s.wash=s.wash.map(v=>v+8+rand(4))
    }
    for(const a of j.lanes){a[3]=1+rand(2);a[4]=rand(7);a[5].fill(40)}
    for(const a of j.trips){a[2]=rand(7);a[3]=1+rand(10);a[4]=5+rand(10)}
    run(j,i)
  }
  if(timed)return {seed,ms:timing,max:Math.max(...timing),peakMiB:process.resourceUsage().maxRSS/1024}
  return {seed,prices,summary,results}
}
const mode=process.argv[2]
process.stdout.write(json(mode==='--full'?full():mode==='--stress'?stress():compare(mode==='--times')))
