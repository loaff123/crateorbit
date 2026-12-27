// Replay a proof without searching for a path or schedule.
import {need,graph,summary,crossing,weights} from './model.mjs'
function fields(o,names){
  const list=names.split(' ')
  need(o&&Object.keys(o).length===list.length&&list.every(k=>Object.hasOwn(o,k)),'proof fields')
}
function residual(g,flow){
  need(Array.isArray(flow)&&flow.length===g.arcs.length,'length')
  const b=g.balance.slice()
  g.arcs.forEach(({from,to,cap},i)=>{
    const f=flow[i]
    need(Number.isSafeInteger(f)&&f>=0&&f<=cap,'capacity')
    b[from]-=f;b[to]+=f
  })
  return b
}
function cut(g,w){
  fields(w,'cut deficit partial')
  need(Array.isArray(w.cut),'cut')
  const set=new Set(w.cut)
  need(set.size===w.cut.length&&w.cut.every(x=>Number.isInteger(x)&&x>=0&&x<g.n),'cut nodes')
  let gap=w.cut.reduce((s,i)=>s+g.balance[i],0)
  for(const e of g.arcs)if(set.has(e.from)&&!set.has(e.to))gap-=e.cap
  const b=residual(g,w.partial)
  let left=0
  b.forEach((x,i)=>{
    need(x>=Math.min(0,g.balance[i])&&x<=Math.max(0,g.balance[i]),'partial')
    if(x>0)left+=x
  })
  need(gap>0&&gap===left&&left===w.deficit,'cut value')
}
export function ledger(g,plan){
  const days=Array.from({length:g.T},()=>({trip:0,wash:0,lane:0,C:0,D:0}))
  function add(e,f){
    const key=e.type==='hold'?e.kind:e.type==='extra'?'wash':e.type
    for(let t=e.t;t<e.t+e.lag;t++)days[t%g.T][key]+=f
  }
  g.fixed.forEach(e=>add(e,e.cap))
  g.arcs.forEach((e,i)=>add(e,plan.flow[i]))
  need(days.every(d=>Object.values(d).reduce((a,b)=>a+b,0)===plan.fleet),'fleet')
  return days
}
export function checkPlan(g,plan,dual,rate){
  fields(plan,'fleet operating extra flow')
  need(residual(g,plan.flow).every(v=>v===0),'balance')
  for(const [k,v] of Object.entries(summary(g,plan.flow)))need(plan[k]===v,k)
  ledger(g,plan)
  need(Array.isArray(dual)&&dual.length===g.n&&dual.every(v=>typeof v==='string'&&/^-?[0-9]{1,70}$/.test(v)),'potential')
  const costs=weights(g,rate),p=dual.map(BigInt)
  g.arcs.forEach((e,i)=>{
    const c=costs[i]+p[e.from]-p[e.to]
    if(plan.flow[i]<e.cap)need(c>=0n,'forward reduced cost')
    if(plan.flow[i]>0)need(c<=0n,'reverse reduced cost')
  })
}
export function verify(job,r){
  const g=graph(job)
  if(r.blocked){
    fields(r,'blocked repair')
    cut(g,r.blocked)
    const h=graph(job,true)
    if(r.repair.cut){
      need(!r.repair.plan,'repair')
      cut(h,r.repair)
    }else{
      fields(r.repair,'plan dual')
      checkPlan(h,r.repair.plan,r.repair.dual,null)
    }
    return true
  }
  fields(r,'plans switches proof')
  const {plans,switches,proof}=r
  need([plans,switches,proof].every(Array.isArray),'curve arrays')
  need(!r.repair&&plans.length>0&&plans.length<=129&&proof.length===plans.length+1&&switches.length===plans.length-1,'curve')
  checkPlan(g,plans[0],proof[0],[0,1])
  let last=[0,1]
  switches.forEach((pair,i)=>{
    const [p,q]=crossing(plans[i],plans[i+1])
    need(Array.isArray(pair)&&pair.length===2&&pair[0]===p&&pair[1]===q&&
      BigInt(p)*BigInt(last[1])>BigInt(q)*BigInt(last[0]),'crossing')
    checkPlan(g,plans[i+1],proof[i+1],pair)
    last=pair
  })
  checkPlan(g,plans.at(-1),proof.at(-1),null)
  return true
}
