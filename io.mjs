import {opening,replay} from './handover.mjs'
import {graph,need,pick} from './model.mjs'
import {ledger,verify} from './verify.mjs'
export const json=v=>JSON.stringify(v,null,2)+'\n'
// Capacity leaving a source-side set bounds the net supply it can absorb.
function explain(job,w){
  const g=graph(job),side=new Set(w.cut)
  const net=w.cut.reduce((sum,i)=>sum+g.balance[i],0)
  const limits={wash:0,lane:0,hold:0}
  for(const e of g.arcs)if(side.has(e.from)&&!side.has(e.to))limits[e.type]+=e.cap
  const capacity=limits.wash+limits.lane+limits.hold
  need(net-capacity===w.deficit,'cut explanation')
  return {net,capacity,limits}
}
export function measure(job,r,price){
  need(Number.isSafeInteger(price)&&price>=0&&price<=1e9,'price')
  const blocked=!!r.blocked,g=graph(job,blocked)
  const index=blocked?-1:pick(r,price)
  const plan=blocked?r.repair.plan:r.plans[index]
  const rows=[]
  function row(e,qty){
    if(qty)rows.push({day:e.t+1,action:e.type,id:e.i+1,from:job.sites[e.u].name,state:e.kind,
      to:job.sites[e.v].name,lag:e.lag,arrival:(e.t+e.lag)%g.T+1,cycles:e.wrap,qty,cost:qty*e.fee})
  }
  const out={price,status:blocked?(plan?'extra-wash-scenario':'impossible'):'optimal',
    deficit:r.blocked?.deficit??0,index}
  if(blocked)out.bottleneck=explain(job,r.blocked)
  if(!plan)return {...out,rows}
  g.fixed.forEach(e=>row(e,e.cap))
  g.arcs.forEach((e,i)=>row(e,plan.flow[i]))
  rows.sort((a,b)=>a.day-b.day)
  const {fleet,operating,extra}=plan
  const handover=opening(g.T,rows)
  replay(g.T,fleet,rows,handover)
  return {...out,fleet,operating,extra,total:String(BigInt(fleet)*BigInt(price)+BigInt(operating)),
    inventory:ledger(g,plan),handover,rows}
}
export function bundle(job,r,price){
  verify(job,r)
  const s=measure(job,r,price)
  const csv=['status,day,action,id,from,state,to,lag,arrival,cycles,qty,cost']
  for(const row of s.rows)csv.push([s.status,...Object.values(row)].join(','))
  if(!s.rows.length)csv.push([s.status,...Array(11).fill('')].join(','))
  return {'calendar.json':JSON.stringify(job)+'\n','proof.json':json({job,price,result:r}),
    'schedule.csv':csv.join('\n')+'\n','inventory.json':json({...s,rows:undefined})}
}
export function repair(job,r){
  need(r.repair?.plan,'no wash repair')
  const j=structuredClone(job)
  for(const a of measure(j,r,0).rows)if(a.action==='extra'){
    j.sites[a.id-1].wash[a.day-1]+=a.qty
    need(j.sites[a.id-1].wash[a.day-1]<=50000000,'repair above input limit')
  }
  return j
}
