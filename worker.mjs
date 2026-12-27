import {solve} from './engine.mjs'
import {verify} from './verify.mjs'
self.onmessage=({data})=>{
  try{
    const result=solve(data,step=>postMessage({step}))
    verify(data,result)
    postMessage({result})
  }catch(e){postMessage({error:e.message})}
}
