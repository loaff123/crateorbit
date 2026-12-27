import {readFileSync,writeFileSync,mkdirSync,lstatSync,readdirSync} from 'node:fs'
import {join} from 'node:path'
import {parse,graph,need} from './model.mjs'
import {solve,optimize} from './engine.mjs'
import {verify,checkPlan} from './verify.mjs'
import {measure,bundle,json} from './io.mjs'
import {orchard} from './samples.mjs'
function read(path,limit){
  const stat=lstatSync(path)
  need(stat.isFile()&&stat.size<=limit,'file type or size')
  return readFileSync(path,'utf8')
}
function run([op,file,price='8',dir,...rest]){
  const demo=op==='demo'
  need(demo?file===undefined:
    (file&&!rest.length&&(['check','export'].includes(op)?!!dir:!dir&&['solve','quote'].includes(op))),
    'demo | solve FILE [PRICE] | quote FILE [PRICE] | export FILE PRICE NEW_DIR | check FILE PRICE DIR')
  need(/^\d+$/.test(price)&&Number(price)<=1e9,'price')
  price=Number(price)
  const job=demo?orchard:parse(read(file,131072))
  if(op==='quote'){
    const g=graph(job),rate=[price,1],x=optimize(g,rate)
    if(!x.cut)checkPlan(g,x.plan,x.dual,rate)
    else {
      const blocked={blocked:x,repair:optimize(graph(job,true),null)}
      verify(job,blocked)
      return process.stdout.write(json({price,...blocked}))
    }
    return process.stdout.write(json({price,...x}))
  }
  let r
  if(op==='check'){
    need(lstatSync(dir).isDirectory()&&readdirSync(dir).length===4,'expected four files')
    const p=JSON.parse(read(join(dir,'proof.json'),33554432))
    need(p.price===price&&JSON.stringify(p.job)===JSON.stringify(job),'different input')
    r=p.result
  }else r=solve(job)
  verify(job,r)
  if(demo||op==='solve'){
    const {rows,handover,...s}=measure(job,r,price)
    return process.stdout.write(json({...s,openingBatches:handover?.length,switches:r.switches,
      choices:r.plans?.map(({fleet,operating})=>({fleet,operating})),
      extraStarts:rows.filter(v=>v.action==='extra')}))
  }
  const files=bundle(job,r,price)
  if(op==='export')mkdirSync(dir)
  for(const [name,data] of Object.entries(files)){
    const f=join(dir,name)
    if(op==='export')writeFileSync(f,data,{flag:'wx'})
    else need(read(f,33554432)===data,'mismatch '+name)
  }
  console.log(op+' OK')
}
try{run(process.argv.slice(2))}catch(e){console.error(e.message);process.exitCode=1}
