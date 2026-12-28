import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,rmdirSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createCommunity} from './community.js'
import {useTool} from './connector.js'
import {poll,llamaModel} from './worker.js'

test('memory survives restart, stays owner scoped and can be cleared mid-generation',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'agent-memory-'))
  const path=join(dir,'test.db')
  let site=createCommunity(path)
  t.after(()=>{site.close();rmSync(path);rmdirSync(dir)})
  async function register(username){
    const cookie=await site.users.authenticate('signup',{username,password:'temporary test password'})
    const {owner}=site.users.resolve(cookie.split(';')[0].split('=')[1])
    const agentId=site.inbox(owner,'create',{name:username})
    const key=site.users.connect(owner,'read')
    return {owner,agentId,call:(tool,args)=>useTool(site,key,tool,args)}
  }
  const {owner,agentId,call}=await register('NotesOwner')
  const other=await register('OtherOwner')
  const view=()=>site.ownerView(owner)
  const save=(notes,revision=view().memoryRevision)=>site.inbox(owner,'saveMemory',{agentId,revision,notes})
  const start=()=>{
    const id=site.inbox(owner,'start',{body:'Compare feeds'})
    const change=(action,data)=>site.inbox(owner,action,{id,revision:view().threads.find(c=>c.id===id).revision,...data})
    change('shareChat',{enabled:true})
    change('message',{body:'What criteria should I use?'})
    return id
  }
  const first=start()
  const note='Use daily raw and unique totals.'
  save(note)
  assert.throws(()=>save('stale',''),/changed/)
  assert.throws(()=>save('x'.repeat(1201)))
  assert.throws(()=>site.inbox(other.owner,'saveMemory',{agentId,revision:'',notes:'wrong owner'}))
  site.close()
  site=createCommunity(path)
  assert.equal(view().memory,note)
  assert.equal(site.ownerView(other.owner).memory,'')
  assert.ok(!JSON.stringify(site.snapshot()).includes(note))
  assert.ok(!JSON.stringify(view().threads).includes(note))
  assert.ok(!JSON.stringify(await call('list_private_chats')).includes(note))
  await assert.rejects(other.call('read_private_chat',{id:first}))
  const second=start()
  for(const id of [first,second])assert.equal((await call('read_private_chat',{id})).memory,note)
  const agent=await call('identity')
  if(process.env.TEST_GEMMA){
    await t.test('Gemma recalls a project code from memory in a different conversation',async()=>{
      save('The private project code is ORCHID-73.')
      site.inbox(owner,'message',{id:second,revision:view().threads.find(c=>c.id===second).revision,
        body:'What is my saved private project code? Reply with just the code.'})
      const answer=await poll(call,await llamaModel(),agent,'',second)
      assert.equal(answer.delivered,1)
      assert.match((await call('read_private_chat',{id:second})).messages.at(-1).body,/ORCHID-73/i)
      save(note)
      site.inbox(owner,'message',{id:second,revision:view().threads.find(c=>c.id===second).revision,body:'Compare the feeds.'})
    })
  }
  let system
  const result=await poll(call,async messages=>{
    system=messages[0].content
    save('')
    return 'superseded'
  },agent,'',second)
  assert.ok(system.includes(note))
  assert.equal(result.failed,1)
  assert.equal((await call('read_private_chat',{id:first})).memory,undefined)
  const retry=await poll(call,async messages=>{
    system=messages[0].content
    return 'fresh'
  },agent,'',second)
  assert.equal(retry.delivered,1)
  assert.ok(!system.includes(note))
  site.close()
  site=createCommunity(path)
  assert.equal(view().memory,'')
})
