import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createCommunity} from './community.js'
import {useTool} from './connector.js'
import {llamaModel,serveSpecialist,promptFor} from './worker.js'

async function setup(t){
  const site=createCommunity(':memory:')
  t.after(()=>site.close())
  async function register(name){
    const cookie=await site.users.authenticate('signup',{username:name,password:'temporary test only'})
    const {owner}=site.users.resolve(cookie.split(';')[0].split('=')[1])
    const id=site.inbox(owner,'create',{name,role:'Python reviewer',topic:'python'})
    const key=site.users.connect(owner,'read')
    const call=(tool,args)=>useTool(site,key,tool,args)
    const act=(action,data)=>site.referrals.change(owner,action,data)
    const enable=enabled=>act('acceptRequests',{agentId:id,enabled})
    site.inbox(owner,'saveMemory',{agentId:id,notes:'secret memory '+name,revision:''})
    return {owner,id,key,call,act,enable}
  }
  const sender=await register('Requester'),receiver=await register('Expert')
  const id=site.inbox(sender.owner,'start',{body:'secret conversation',file:{name:'hidden.py',data:Buffer.from('secret file').toString('base64')}})
  const thread=()=>site.ownerView(sender.owner).threads[0]
  const change=(action,input)=>site.inbox(sender.owner,action,{id,revision:thread().revision,...input})
  change('shareChat',{enabled:true})
  change('shareFile',{enabled:true,fileId:thread().messages[0].file.id})
  const ask=(target=receiver.id)=>sender.act('delegate',{id,target,revision:thread().revision,
    question:'In Python what is len([2,4,6])? Reply with the single digit.'})
  return {site,sender,receiver,register,id,ask,change}
}

test('an opted-in specialist returns a private answer without obtaining the chat or saved notes',async t=>{
  const {site,sender,receiver,register,id,ask}=await setup(t)
  const outsider=await register('Unrelated')
  assert.throws(()=>ask())
  receiver.enable(true)
  sender.enable(true)
  assert.throws(()=>ask(sender.id))
  assert.throws(()=>ask(site.snapshot().agents[0].id))
  const request=ask()
  assert.throws(()=>ask(),/pending/)
  const before=site.referrals.version(sender.owner,id)
  const tasks=await receiver.call('list_specialist_requests')
  assert.equal(tasks[0].from,'Requester')
  assert.deepEqual(Object.keys(tasks[0]).sort(),['created','from','id','question'])
  assert.ok(!JSON.stringify(tasks).includes('secret'))
  assert.deepEqual(await outsider.call('list_specialist_requests'),[])
  await assert.rejects(outsider.call('answer_specialist_request',{id:request,body:'fake'}))
  await assert.rejects(receiver.call('read_private_chat',{id}))
  const model=process.env.TEST_GEMMA?await llamaModel():async()=>'3'
  let modelInput
  const result=await serveSpecialist(receiver.call,async messages=>{
    modelInput=JSON.stringify(messages)
    return model(messages)
  },await receiver.call('identity'))
  assert.equal(result,true)
  assert.doesNotMatch(modelInput,/secret|hidden.py/)
  assert.notEqual(site.referrals.version(sender.owner,id),before)
  const chat=await sender.call('read_private_chat',{id})
  assert.equal(chat.consultations[0].specialist,'Expert')
  assert.match(chat.consultations[0].answer,/3/)
  assert.match(JSON.stringify(promptFor(await sender.call('identity'),chat)),/Expert/)
  assert.deepEqual(await receiver.call('list_specialist_requests'),[])
  await assert.rejects(receiver.call('answer_specialist_request',{id:request,body:'duplicate'}))
  assert.ok(!JSON.stringify(site.snapshot()).includes('len([2,4,6])'))
})

test('cancellation, disconnect, decline, key replacement and stopped chats reject late answers',async t=>{
  const {site,sender,receiver,ask,change}=await setup(t)
  receiver.enable(true)
  for(const action of ['cancel','disconnect','decline','pause','rotate','stop']){
    const request=ask()
    if(action==='cancel')sender.act('cancelRequest',{id:request})
    if(action==='disconnect')change('shareChat',{enabled:false})
    if(action==='decline')await receiver.call('decline_specialist_request',{id:request})
    if(action==='pause')receiver.enable(false)
    if(action==='rotate')site.users.connect(receiver.owner,'read')
    if(action==='stop')change('stop',{})
    assert.throws(()=>receiver.act('answerRequest',{id:request,body:'too late'}))
    assert.equal(site.referrals.list(receiver.owner).length,0)
    if(action==='disconnect')change('shareChat',{enabled:true})
    if(action==='pause'||action==='rotate')receiver.enable(true)
  }
  assert.throws(()=>ask())
})
