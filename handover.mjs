// Just before the arrivals on day 1. One physical batch per cycle crossed.
import {need} from './model.mjs'

function batch(row,depart){
  const {action,id,from,to,state,qty,lag}=row
  const ready=action==='trip'?'D':action==='wash'||action==='extra'?'C':state
  return {depart,due:depart+lag,action,id,from,to,ready,qty}
}
export function opening(days,rows){
  const batches=[]
  for(const row of rows){
    for(let depart=row.day-days;depart+row.lag>=1;depart-=days)
      batches.push(batch(row,depart))
  }
  return batches.sort((a,b)=>a.due-b.due)
}
export function replay(days,fleet,rows,initial){
  need(initial.reduce((v,b)=>v+b.qty,0)===fleet,'opening stock')
  let pipe=initial.slice()
  for(let day=1;day<=days;day++){
    const stock=new Map()
    function book(name,state,q){
      const key=name+'/'+state
      stock.set(key,(stock.get(key)??0)+q)
    }
    for(const b of pipe)if(b.due===day)book(b.to,b.ready,b.qty)
    pipe=pipe.filter(b=>b.due>day)
    for(const row of rows)if(row.day===day){
      book(row.from,row.state,-row.qty)
      pipe.push(batch(row,day))
    }
    need([...stock.values()].every(q=>q===0),'dispatch mismatch on day '+day)
  }
  const encode=a=>a.map(b=>JSON.stringify(b)).sort().join('\n')
  const end=pipe.map(b=>({...b,depart:b.depart-days,due:b.due-days}))
  need(encode(initial)===encode(end),'cycle closure')
  return true
}
