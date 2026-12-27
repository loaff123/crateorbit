export function need(ok,message){if(!ok)throw Error(message)}
const int=(v,a,b)=>Number.isSafeInteger(v)&&v>=a&&v<=b
function keys(o,list){
  return o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===list.length&&list.every(k=>Object.hasOwn(o,k))
}
export function parse(raw){
  need(new TextEncoder().encode(raw).length<=131072&&!raw.includes('\\'),'plain JSON up to 128 KiB')
  const job=JSON.parse(raw),plain=raw.replace(/"[^"]*"/g,'')
  need(!/[eE.]/.test(plain),'integer notation')
  validate(job)
  need(plain.split(':').length===5+4*job.sites.length,'duplicate key')
  return job
}
export function validate(job){
  need(keys(job,['days','sites','lanes','trips']),'fields')
  const {days:T,sites,lanes,trips}=job
  need(int(T,2,28),'days')
  need(Array.isArray(sites)&&int(sites.length,1,8),'sites')
  const site=x=>int(x,0,sites.length-1)
  const caps=(a,max=100000)=>Array.isArray(a)&&a.length===T&&a.every(x=>int(x,0,max))
  const names=new Set()
  sites.forEach((s,i)=>{
    need(keys(s,['name','wash','delay','fee'])&&typeof s.name==='string'&&
      /^[A-Za-z0-9\u4e00-\u9fff][A-Za-z0-9\u4e00-\u9fff _-]{0,23}$/.test(s.name)&&!names.has(s.name)&&
      s.name===s.name.trim()&&!s.name.includes("  ")&&caps(s.wash,50000000)&&int(s.delay,1,2*T)&&int(s.fee,0,10000),'site '+i)
    names.add(s.name)
  })
  need(Array.isArray(lanes)&&lanes.length<=64,'lanes')
  lanes.forEach((a,i)=>need(Array.isArray(a)&&a.length===6&&site(a[0])&&site(a[1])&&a[0]!==a[1]&&
    ['C','D'].includes(a[2])&&int(a[3],1,2*T)&&int(a[4],0,10000)&&caps(a[5]),'lane '+i))
  need(Array.isArray(trips)&&int(trips.length,1,500),'trips')
  trips.forEach((a,i)=>need(Array.isArray(a)&&a.length===5&&site(a[0])&&site(a[1])&&int(a[2],0,T-1)&&
    int(a[3],1,2*T)&&int(a[4],1,100000),'trip '+i))
}
export function graph(job,relax=false){
  validate(job)
  const {days:T,sites,lanes,trips}=job,n=2*T*sites.length
  const node=(s,k,t)=>(s*2+Number(k==='D'))*T+(t%T)
  const Q=trips.reduce((sum,a)=>sum+a[4],0),balance=Array(n).fill(0)
  const arcs=[],fixed=[]
  function edge(type,i,u,v,kind,t,lag,cap,fee){
    const end=type==='trip'?'D':type==='lane'||type==='hold'?kind:'C'
    return {type,i,u,v,kind,t,lag,cap,fee,from:node(u,kind,t),to:node(v,end,t+lag),wrap:Math.floor((t+lag)/T)}
  }
  trips.forEach(([u,v,t,lag,q],i)=>{
    const e=edge('trip',i,u,v,'C',t,lag,q,0)
    fixed.push(e)
    balance[e.from]-=q;balance[e.to]+=q
  })
  for(let t=0;t<T;t++){
    sites.forEach(({wash,fee,delay},s)=>{
      for(const k of ['C','D'])arcs.push(edge('hold',s,s,s,k,t,1,Q,0))
      arcs.push(edge('wash',s,s,s,'D',t,delay,wash[t],fee))
      if(relax)arcs.push(edge('extra',s,s,s,'D',t,delay,Q,fee))
    })
    lanes.forEach(([u,v,k,lag,fee,caps],i)=>arcs.push(edge('lane',i,u,v,k,t,lag,caps[t],fee)))
  }
  const maxOp=arcs.reduce((s,e)=>s+e.cap*e.fee,0)
  const maxWrap=arcs.reduce((s,e)=>s+e.cap*e.wrap,0)
  return {n,T,Q,arcs,fixed,balance,maxOp,maxWrap,relax}
}
export function weights(g,rate){
  const A=BigInt(g.maxOp)+1n,B=BigInt(g.maxWrap)+1n
  if(rate===null)return g.arcs.map(e=>(e.type==='extra'?A*B:0n)+BigInt(e.wrap)*A+BigInt(e.fee))
  need(!g.relax&&Array.isArray(rate)&&rate.length===2&&int(rate[0],0,Number.MAX_SAFE_INTEGER)&&
    int(rate[1],1,Number.MAX_SAFE_INTEGER),'rate')
  const [p,q]=rate.map(BigInt)
  return g.arcs.map(e=>(BigInt(e.fee)*q+BigInt(e.wrap)*p)*B+BigInt(e.wrap))
}
export function summary(g,flow){
  let fleet=g.fixed.reduce((s,e)=>s+e.wrap*e.cap,0),operating=0,extra=0
  g.arcs.forEach((e,i)=>{
    fleet+=e.wrap*flow[i];operating+=e.fee*flow[i]
    if(e.type==='extra')extra+=flow[i]
  })
  return {fleet,operating,extra}
}
export function crossing(a,b){
  const p=b.operating-a.operating,q=a.fleet-b.fleet
  need(p>0&&q>0,'dominated plan')
  let x=p,y=q
  while(y)[x,y]=[y,x%y]
  return [p/x,q/x]
}
export function pick(curve,rate){
  need(int(rate,0,1000000000),'price')
  let i=0
  for(const [p,q] of curve.switches){
    if(BigInt(rate)*BigInt(q)<BigInt(p))break
    i++
  }
  return i
}
