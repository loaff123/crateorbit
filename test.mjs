import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {spawnSync} from 'node:child_process'
import * as cases from './samples.mjs'
import {solve,optimize} from './engine.mjs'
import {graph,pick,parse} from './model.mjs'
import {verify,checkPlan} from './verify.mjs'
import {measure,bundle,repair} from './io.mjs'
const {orchard,short,stranded,overnight}=cases
test('bundled calendars reproduce; no implicit changes',()=>{
  for(const [name,j] of Object.entries(cases)){
    const raw=readFileSync('examples/'+name+'.json','utf8')
    assert.deepEqual(parse(raw),j)
    const before=structuredClone(j),r=solve(j)
    assert.ok(verify(j,r))
    assert.deepEqual(parse(bundle(j,r,8)['calendar.json']),before)
    assert.deepEqual(j,before)
  }
})
test('tariffs and exact tie preference',()=>{
  const r=solve(orchard)
  assert.deepEqual(r.switches,[[7,1],[9,1],[16,1]])
  assert.deepEqual(r.plans.map(a=>a.fleet),[120,110,100,98])
  assert.equal(measure(orchard,r,8).total,'1679')
  for(let p=0;p<=50;p++){
    const g=graph(orchard),a=optimize(g,[p,1]),b=r.plans[pick(r,p)]
    checkPlan(g,a.plan,a.dual,[p,1])
    assert.deepEqual([a.plan.fleet,a.plan.operating],[b.fleet,b.operating])
  }
  assert.equal(pick(r,7),1);assert.equal(pick(r,16),3)
})
test('two cycles away plus overnight cleaning',()=>{
  const r=solve(overnight)
  assert.equal(r.plans[0].fleet,30)
  const m=measure(overnight,r,100)
  assert.ok(m.inventory.every(d=>d.trip===20&&d.wash+d.C+d.D===10))
})
test('blocked network and minimal extra starts',()=>{
  const r=solve(short)
  assert.equal(r.blocked.deficit,3)
  assert.deepEqual(measure(short,r,8).bottleneck,{net:10,capacity:7,limits:{wash:7,lane:0,hold:0}})
  assert.equal(r.repair.plan.extra,3)
  const j=repair(short,r)
  assert.ok(solve(j).plans)
  j.sites[0].wash[2]--
  assert.ok(solve(j).blocked)
  assert.equal(solve(stranded).repair.deficit,4)
  assert.throws(()=>repair(stranded,solve(stranded)))
})
test('malformed and dangerous spreadsheet names rejected',()=>{
  const raw=JSON.stringify(short)
  for(const x of ['3.0','3e0','3,"days":3','3.0000000000001','null','29','1'])
    assert.throws(()=>parse(raw.replace('3',x)))
  for(const x of ['Central ','Test  B','=1+1','@abc','a,b','x"b','<svg>','-3','+1'])
    assert.throws(()=>parse(raw.replace('Central',x)))
  for(const patch of [{trips:[]},{lanes:[[0,0,'C',1,0,[1,2,3]]]},{trips:[[0,0,0,7,1]]},{sites:[]}])
    assert.throws(()=>solve({...short,...patch}))
})
test('detect flow, dual, cut, switch and repair corruption',()=>{
  function reject(job,change){
    const r=solve(job);change(r);assert.throws(()=>verify(job,r))
  }
  reject(orchard,r=>r.status='impossible')
  reject(orchard,r=>r.plans[1].total=-1)
  reject(stranded,r=>r.repair.fleet=0)
  reject(short,r=>r.repair.cost=-1)
  reject(orchard,r=>r.plans[0].flow[0]++)
  reject(orchard,r=>r.proof[1].fill('0'))
  reject(orchard,r=>r.plans[0].fleet--)
  reject(orchard,r=>r.switches[1][0]++)
  reject(orchard,r=>{r.plans.splice(1,1);r.proof.splice(1,1);r.switches.splice(0,2,[8,1])})
  reject(short,r=>r.blocked.cut.pop())
  reject(short,r=>r.repair.plan.extra--)
  reject(stranded,r=>r.repair.deficit--)
})
test('full domain counts and costs stay exact',()=>{
  const job={days:2,sites:[{name:'A',wash:[100000,100000],delay:4,fee:10000}],lanes:[],
    trips:Array.from({length:500},()=>[0,0,0,4,100000])}
  const r=solve(job)
  assert.ok(verify(job,r))
  assert.equal(r.repair.plan.extra,49800000)
  assert.ok(solve(repair(job,r)).plans)
  const m=measure(job,r,1e9)
  assert.ok(BigInt(m.total)>BigInt(Number.MAX_SAFE_INTEGER))
  assert.equal(BigInt(m.total),BigInt(m.fleet)*1000000000n+500000000000n)
})
test('cyclic rotation and rescaling preserve plans',()=>{
  const a=solve(orchard),j=structuredClone(orchard)
  for(const v of [...j.sites.map(s=>s.wash),...j.lanes.map(l=>l[5])]){
    v.unshift(v.pop())
    for(let t=0;t<v.length;t++)v[t]*=3
  }
  for(const t of j.trips){t[2]=(t[2]+1)%7;t[4]*=3}
  const b=solve(j)
  verify(j,b)
  assert.deepEqual(a.switches,b.switches)
  assert.deepEqual(a.plans.map(p=>[3*p.fleet,3*p.operating]),b.plans.map(p=>[p.fleet,p.operating]))
})
test('CLI detects same-size edits and refuses to overwrite',()=>{
  const tmp=mkdtempSync(join(tmpdir(),'crateorbit-')),dir=join(tmp,'out')
  const run=op=>spawnSync(process.execPath,['cli.mjs',op,'examples/orchard.json','8',dir]).status
  try{
    assert.equal(run('export'),0);assert.equal(run('export'),1)
    assert.equal(run('check'),0)
    for(const name of ['calendar.json','proof.json','schedule.csv','inventory.json']){
      const f=join(dir,name),b=readFileSync(f)
      writeFileSync(f,Buffer.alloc(b.length,32))
      assert.equal(run('check'),1)
      writeFileSync(f,b)
    }
  }finally{rmSync(tmp,{recursive:true})}
})
test('a saturated six-digit wash day can accept the prescribed repair',()=>{
  const j={days:2,sites:[{name:'Central',wash:[100000,0],delay:1,fee:1}],
    lanes:[],trips:[[0,0,1,1,100000],[0,0,1,1,1]]}
  const r=solve(j)
  assert.equal(r.repair.plan.extra,1)
  const next=repair(j,r)
  assert.equal(next.sites[0].wash[0],100001)
  verify(next,solve(next))
  assert.ok(solve(next).plans)
})
test('replay from open consignments and detect swapped ready states',async()=>{
  const {replay}=await import('./handover.mjs')
  const m=measure(overnight,solve(overnight),1)
  assert.equal(m.handover.filter(b=>b.action==='trip').length,2)
  assert.ok(replay(3,m.fleet,m.rows,m.handover))
  const bad=structuredClone(m.handover)
  bad[0].qty--
  assert.throws(()=>replay(3,m.fleet,m.rows,bad),/opening stock/)
  const travel=m.handover.find(b=>b.action==='trip')
  travel.ready='C'
  assert.throws(()=>replay(3,m.fleet,m.rows,m.handover),/dispatch mismatch/)
})
