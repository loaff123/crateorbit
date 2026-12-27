import * as cases from './samples.mjs'
import {parse} from './model.mjs'
import {measure,bundle,repair} from './io.mjs'
const $=k=>document.getElementById(k)
const put=(k,v)=>{$(k).textContent=v}
const labels=[...document.querySelectorAll('[data-zh]')].map(e=>[e,e.textContent])
const fmt=x=>x.toLocaleString('en-US')
const ratio=([p,q])=>q===1?fmt(p):p+'/'+q
let zh=false,job,r,m,day=0,site=0,price=8,example='orchard',worker,readId=0
const t=(a,b)=>zh?b:a
const names=()=>({trip:t('Dispatched','客户周转'),lane:t('Transfer','调拨'),wash:t('Washing','清洗中'),C:t('Clean stock','净箱库存'),D:t('Dirty stock','待洗库存')})
const dayName=d=>t('Day '+(d+1),'第 '+(d+1)+' 天')
const dot=k=>'<i class="'+k+'"></i>'
function submit(j,which='custom',keep=false){
  if(!worker)worker=new Worker('./worker.mjs',{type:'module'})
  put('steps','')
  $('pending').showModal()
  const fail=message=>{
    $('pending').close()
    $('sample').value=example
    if(!$('editor').open)openEditor(j)
    put('error',message)
  }
  worker.onerror=e=>{worker.terminate();worker=null;fail(t('Solver failed to load','无法载入求解器'))}
  worker.onmessage=({data})=>{
    if(data.step)return put('steps',t('Network solves · ','网络求解次数 · ')+data.step)
    if(data.error)return fail(t('Cannot solve · ','无法计算 · ')+data.error)
    r=data.result;job=j;example=which
    if(!keep){site=day=0}
    $('sample').value=which
    $('site').replaceChildren(...j.sites.map((s,i)=>new Option(s.name,i)))
    $('site').value=site
    $('pending').close()
    $('editor').close()
    display()
  }
  worker.postMessage(j)
}
function stop(){
  worker?.terminate();worker=null
  $('pending').close()
  $('sample').value=example
  if(!job)submit(cases.orchard,'orchard')
}
$('pending').oncancel=e=>{e.preventDefault();stop()}
$('stop').onclick=stop
function display(){
  m=measure(job,r,price)
  const blocked=!!r.blocked,possible=!!m.fleet
  const trips=job.trips.reduce((s,v)=>s+v[4],0)
  put('context',(example==='custom'?t('Custom · ','自定义 · '):t('Simulation · ','模拟 · '))+job.days+t(' days per cycle · ',' 天一周期 · ')+job.sites.length+t(' depots · ',' 个站点 · ')+fmt(trips)+t(' crate dispatches',' 箱次发货'))
  $('dashboard').hidden=$('operations').hidden=!possible
  $('warning').hidden=!blocked
  $('curve').hidden=blocked
  if(blocked){
    put('problem',t('This calendar cannot repeat','当前日历无法重复运行'))
    put('reason',t('Unmatched crate flows per cycle · ','每周期无法匹配的箱次 · ')+fmt(m.deficit)+t('. Buying more cannot fix a recurring bottleneck.','。单纯增购箱子无法消除周期瓶颈。'))
    $('applyRepair').hidden=!possible
    if(possible){
      const changes=m.rows.filter(a=>a.action==='extra').map(a=>a.from+' · '+dayName(a.day-1)+' +'+fmt(a.qty))
      put('advice',t('Minimum extra wash starts ','最少需增加清洗量 ')+fmt(m.extra)+' — '+changes.join(' / ')+
        t('. Below is a hypothetical minimum-fleet repair. Extra slots use regular wash fees.','。下方展示假设增加洗位后的最小箱量方案，额外清洗仍按常规费用计算。'))
    }else put('advice',t('Even unlimited washing fails. Check transfer links and return depots.','即使清洗能力不限也无法周转。请检查调拨线路和归还站。'))
    const {net,capacity,limits}=m.bottleneck
    put('gap',t('Net supply in the blocked group ','受阻节点净供给 ')+fmt(net)+
      t(' − outgoing capacity ',' − 可流出容量 ')+fmt(capacity)+' = '+fmt(m.deficit)+
      t(' unmatched. Capacity includes ',' 箱次未匹配。其中可开洗 ')+fmt(limits.wash)+
      t(' wash starts and ',' 箱，可调拨 ')+fmt(limits.lane)+t(' transfers.',' 箱。'))
    const side=r.blocked.cut.map(i=>job.sites[Math.floor(i/(2*job.days))].name+' '+(Math.floor(i/job.days)%2?'D':'C')+' '+dayName(i%job.days))
    put('cut',t('Supply side of the cut. C is clean, D is dirty. ','割的供给侧。C 为净箱，D 为待洗箱。')+side.join(' · '))
  }
  if(possible){
    $('price').value=price
    $('slider').max=Math.max(24,price,Math.min(1000000000,Math.ceil((r.switches??[]).reduce((s,[p,q])=>Math.max(s,p/q),0)*1.25)))
    $('slider').value=price
    put('fleetTitle',blocked?t('With added slots','增加洗位后箱量'):t('Selected fleet','当前方案箱量'))
    put('fleet',fmt(m.fleet));put('op',fmt(m.operating))
    put('rent',fmt(BigInt(m.fleet)*BigInt(price)));put('total',fmt(BigInt(m.total)))
    put('check',blocked?t('Repair scenario','假设增洗'):t('Cycle verified','周期平衡已核验'))
    const lower=Math.ceil(job.trips.reduce((s,v)=>s+v[3]*v[4],0)/job.days)
    put('delta',t('Average trip occupancy rounds up to ','在外周转平均占用量向上取整为 ')+fmt(lower)+
      t('. Minimum fleet including returns and washing is ',' 箱。计入回收与清洗后的最小箱量为 ')+fmt(blocked?m.fleet:r.plans.at(-1).fleet)+t('.',' 箱。'))
    if(!blocked){
      $('plans').innerHTML=r.plans.map((a,i)=>{
        const from=i?ratio(r.switches[i-1]):'0'
        const total=BigInt(a.fleet)*BigInt(price)+BigInt(a.operating)
        return '<div class="choice'+(i===m.index?' active':'')+'">'+
          (i===m.index?'✓ ':'')+t('Rent from ','租金起点 ')+from+
          '<strong>'+fmt(a.fleet)+t(' crates',' 箱')+'</strong>'+t('Operations ','运营费 ')+fmt(a.operating)+
          '<br>'+t('At current rent ','当前租金下总额 ')+fmt(total)+'</div>'
      }).join('')
    }
    const label=names()
    $('legend').innerHTML=Object.keys(label).map(k=>'<span>'+dot(k)+label[k]+'</span>').join('')
    $('bars').replaceChildren(...m.inventory.map((d,i)=>{
      const b=document.createElement('button')
      b.setAttribute('aria-label',dayName(i)+' · '+Object.keys(label).map(k=>label[k]+' '+d[k]).join(', '))
      b.innerHTML='<span class="stack">'+Object.keys(label).map(k=>'<span class="'+k+'"></span>').join('')+'</span>'+(i+1)
      for(const k of Object.keys(label))b.querySelector('.'+k).style.height=d[k]*100/m.fleet+'%'
      b.onclick=()=>showDay(i)
      return b
    }))
  }
  put('live',blocked?$('reason').textContent:$('fleetTitle').textContent+' '+m.fleet+' · '+$('total').textContent)
  if(possible){
    const due=m.handover.filter(b=>b.due===1)
    const ready=due.reduce((s,b)=>s+b.qty,0)
    put('carry',fmt(ready)+t(' arrive or carry over on day one · ',' 箱于首日到达或结转 · ')+
      fmt(m.fleet-ready)+t(' are due later.',' 箱尚未到期。'))
    $('initial').replaceChildren(...job.sites.map(s=>{
      const amounts=['C','D'].map(k=>due.filter(b=>b.to===s.name&&b.ready===k).reduce((sum,b)=>sum+b.qty,0))
      const line=document.createElement('div')
      line.textContent=s.name+' · '+t('clean ','净箱 ')+fmt(amounts[0])+t(' · dirty ',' · 待洗 ')+fmt(amounts[1])
      return line
    }))
  }
  showDay(day)
}
function showDay(i){
  day=(i+job.days)%job.days
  put('dayHeading',dayName(day)+t(' · dispatch sheet',' · 调度单'))
  put('dayHelp',t('Arrivals are ready before departures. Set how many dirty crates can start washing at a depot.','先到达再发出。可调整各站当天能开始清洗的箱数。'))
  $('limit').value=job.sites[site].wash[day]
  if(!m.fleet)return
  const bars=$('bars')
  for(const [k,b] of [...bars.children].entries())b.setAttribute('aria-pressed',k===day)
  const el=bars.children[day]
  if(el.offsetLeft-bars.offsetLeft<bars.scrollLeft||el.offsetLeft-bars.offsetLeft+el.offsetWidth>bars.scrollLeft+bars.clientWidth)
    bars.scrollLeft=el.offsetLeft-bars.offsetLeft-bars.clientWidth/2+el.offsetWidth/2
  const label=names()
  $('detail').innerHTML='<b>'+dayName(day)+'</b>'+Object.keys(label).map(k=>'<span>'+dot(k)+label[k]+' '+fmt(m.inventory[day][k])+'</span>').join('')
  const actions={trip:t('Dispatch','发货'),hold:t('Hold','留存'),lane:t('Transfer','调拨'),wash:t('Wash','开洗'),extra:t('Extra wash','增洗')}
  $('rows').replaceChildren(...m.rows.filter(a=>a.day===day+1).map(a=>{
    const tr=document.createElement('tr')
    for(const v of [actions[a.action]+(['hold','lane'].includes(a.action)?' · '+a.state:''),a.from,a.to,
      fmt(a.qty),dayName(a.arrival-1)+(a.cycles?' (+'+a.cycles+')':''),fmt(a.cost)]){
      const td=document.createElement('td');td.dataset.label=document.querySelectorAll('th')[tr.cells.length].textContent;td.textContent=v;tr.append(td)
    }
    return tr
  }))
}
$('lang').onclick=()=>{
  zh=!zh
  document.documentElement.lang=t('en','zh-Hans')
  for(const [e,en] of labels)e.textContent=t(en,e.dataset.zh)
  put('lang',t('简体中文','English'))
  display()
}
$('prev').onclick=()=>showDay(day-1)
$('next').onclick=()=>showDay(day+1)
$('sample').onchange=e=>submit(cases[e.target.value],e.target.value)
$('site').onchange=e=>{site=Number(e.target.value);showDay(day)}
$('capacity').onsubmit=e=>{
  e.preventDefault()
  const j=structuredClone(job)
  j.sites[site].wash[day]=$('limit').valueAsNumber
  submit(j,'custom',true)
}
$('applyRepair').onclick=()=>{
  try{submit(repair(job,r),'custom',true)}
  catch{put('advice',t('Repair exceeds the 50,000,000 daily input limit.','增洗后超过每天 50,000,000 的输入上限。'))}
}
$('slider').oninput=e=>{price=e.target.valueAsNumber;display()}
$('price').onchange=e=>{
  if(e.target.validity.valid)price=e.target.valueAsNumber
  display()
}
function openEditor(j){
  readId++
  $('file').value=''
  $('raw').value=JSON.stringify(j,null,2)
  $('file').disabled=$('raw').disabled=$('apply').disabled=false
  put('error','')
  if(!$('editor').open)$('editor').showModal()
}
$('edit').onclick=()=>openEditor(job)
$('close').onclick=()=>$('editor').close()
$('raw').oninput=()=>{$('apply').disabled=!$('raw').value.trim()}
$('file').onchange=async e=>{
  const f=e.target.files[0]
  if(!f)return
  const id=++readId
  $('raw').value=''
  $('apply').disabled=true
  if(f.size>131072)return put('error',t('Maximum 128 KiB','上限 128 KiB'))
  $('file').disabled=$('raw').disabled=true
  try{
    const raw=await f.text()
    if(id!==readId)return
    $('raw').value=raw
    $('apply').disabled=false
    put('error','')
  }catch{put('error',t('Cannot read file','文件读取失败'))}
  finally{if(readId===id)$('file').disabled=$('raw').disabled=false}
}
$('apply').onclick=()=>{
  try{submit(parse($('raw').value))}
  catch(e){put('error',t('Check input · ','请检查输入 · ')+(e instanceof SyntaxError?'JSON':e.message))}
}
for(const id of ['calendar','schedule','inventory','proof'])$(id).onclick=()=>{
  const name=$(id).textContent
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([bundle(job,r,price)[name]],{type:id==='schedule'?'text/csv':'application/json'}))
  a.download=name;a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),5000)
}
submit(cases.orchard,'orchard')
