import {readFileSync} from 'node:fs'
import {solve} from './engine.mjs'
const cases=JSON.parse(readFileSync(0,'utf8'))
console.log(JSON.stringify(cases.map(job=>{
  const r=solve(job)
  if(r.blocked)return {extra:r.repair.plan?.extra??null}
  return {plans:r.plans.map(({fleet,operating})=>({fleet,operating})),switches:r.switches}
})))
