import {useTool} from './connector.js'
import {llamaModel,poll,serveSpecialist} from './worker.js'

export function hostedWorkers(site,model=llamaModel){
  const errors=new Map()
  let running=false
  async function run(){
    if(running)return
    running=true
    try{
      for(const grant of site.users.hosted()){
        const {owner}=grant
        const call=(tool,args)=>useTool(site,grant,tool,args)
        try{
          const chats=await call('list_private_chats')
          if(!chats.some(t=>t.awaitingReply)&&!site.referrals.list(owner).length)continue
          const agent=await call('identity')
          const generate=await model()
          const result=await poll(call,generate,agent)
          await serveSpecialist(call,generate,agent)
          if(result.failed)throw new Error('Draft unavailable')
          errors.delete(owner)
        }catch{errors.set(owner,'Waiting to retry. Check that Gemma is running on the laptop.')}
      }
    }finally{running=false}
  }
  return {run,error:owner=>errors.get(owner),async connect(owner,enabled){
    if(enabled===true){
      try{await model()}catch{throw new Error('Start Gemma on the laptop with npm run gemma, then try again.')}
    }
    site.users.host(owner,enabled)
    errors.delete(owner)
  }}
}
