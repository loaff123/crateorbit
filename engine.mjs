import {graph,summary,weights,crossing,need} from './model.mjs'

// Residual shortest paths with nonnegative reduced costs.
function push(h,x){
  let i=h.length
  while(i){
    const p=(i-1)>>1
    if(h[p][0]<=x[0])break
    h[i]=h[p];i=p
  }
  h[i]=x
}
function pop(h){
  const first=h[0],x=h.pop()
  if(h.length){
    let i=0
    while(2*i+1<h.length){
      let c=2*i+1
      if(c+1<h.length&&h[c+1][0]<h[c][0])c++
      if(h[c][0]>=x[0])break
      h[i]=h[c];i=c
    }
    h[i]=x
  }
  return first
}
export function optimize(g,rate){
  const cost=weights(g,rate),S=g.n,Z=S+1,N=S+2
  const adj=Array.from({length:N},()=>[]),potential=Array(N).fill(0n)
  function add(a,b,cap,w){
    const f={a,b,cap,w},r={a:b,b:a,cap:0,w:-w}
    f.rev=r;r.rev=f
    adj[a].push(f);adj[b].push(r)
    return f
  }
  const forward=g.arcs.map((e,i)=>add(e.from,e.to,e.cap,cost[i]))
  g.balance.forEach((v,i)=>{
    if(v>0)add(S,i,v,0n)
    if(v<0)add(i,Z,-v,0n)
  })
  let left=g.Q
  while(left){
    const d=Array(N).fill(null),pred=Array(N),heap=[[0n,S]]
    d[S]=0n
    while(heap.length){
      const [dist,a]=pop(heap)
      if(dist!==d[a])continue
      if(a===Z)break
      for(const e of adj[a]){
        if(!e.cap)continue
        const b=e.b,v=dist+e.w+potential[a]-potential[b]
        if(d[b]===null||v<d[b]){
          d[b]=v;pred[b]=e;push(heap,[v,b])
        }
      }
    }
    if(d[Z]===null){
      const cut=[]
      for(let i=0;i<S;i++)if(d[i]!==null)cut.push(i)
      return {cut,deficit:left,partial:forward.map(e=>e.rev.cap)}
    }
    for(let i=0;i<N;i++)potential[i]+=d[i]===null||d[i]>d[Z]?d[Z]:d[i]
    let q=left
    for(let i=Z;i!==S;i=pred[i].a)q=Math.min(q,pred[i].cap)
    for(let i=Z;i!==S;i=pred[i].a){
      pred[i].cap-=q;pred[i].rev.cap+=q
    }
    left-=q
  }
  const flow=forward.map(e=>e.rev.cap)
  return {plan:{...summary(g,flow),flow},dual:potential.slice(0,S).map(String)}
}
export function solve(job,progress){
  const g=graph(job),a=optimize(g,[0,1])
  if(a.cut)return {blocked:a,repair:optimize(graph(job,true),null)}
  const b=optimize(g,null)
  const plans=[a.plan],switches=[],proof=[a.dual]
  let count=0
  function join(l,r){
    if(l.fleet===r.fleet)return
    need(++count<=255,'curve limit: use quote')
    progress?.(count+2)
    const rate=crossing(l,r),{plan,dual}=optimize(g,rate)
    if(plan.fleet===r.fleet){
      plans.push(r);switches.push(rate);proof.push(dual)
    }else{
      need(plan.fleet<l.fleet&&plan.fleet>r.fleet,'price order')
      join(l,plan);join(plan,r)
    }
  }
  join(a.plan,b.plan)
  proof.push(b.dual)
  return {plans,switches,proof}
}
