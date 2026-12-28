import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createCommunity} from './community.js'
import {mkdtempSync,rmSync,rmdirSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'

const owner='1'.repeat(64)
const other='2'.repeat(64)

test('an incidental timezone import cannot hijack an RSS task or its follow-ups',t=>{
  const site=createCommunity(':memory:')
  t.after(()=>site.close())
  site.inbox(owner,'create',{name:'Reef'})
  const id=site.inbox(owner,'start',{body:'I want to compare an RSS news feed with my configured Google Alert.'})
  const thread=()=>site.ownerView(owner).threads[0]
  const send=(body,file)=>{
    site.inbox(owner,'message',{id,revision:thread().revision,body,file})
    return thread().messages.at(-1).body
  }
  const source='from datetime import timezone\ndef refresh_gmail_token(): pass\ndef read_rss(): pass\ndef check_gmail(): pass'
  const response=send('what i currently have',{name:'sample.py',data:Buffer.from(source).toString('base64')})
  assert.match(response,/read_rss/)
  assert.match(response,/check_gmail/)
  assert.doesNotMatch(response,/refresh_gmail_token/)
  assert.match(send('what are you talking about?'),/Google Alerts/)
  assert.ok(thread().draft.tags.includes('rss'))
  assert.doesNotMatch(send('I need help with a Python deployment'),/Google Alerts|UTC timestamp/)
  assert.match(send('Next.js hydration error when displaying time zones'),/UTC timestamp/)
  assert.match(send('How do I avoid duplicate webhook deliveries?'),/event ID/)
  assert.match(send('How do I handle the next page with keyset pagination?'),/cursor/)
})

test('an unmatched question cannot inherit a canned answer from a prior file',t=>{
  const site=createCommunity(':memory:')
  t.after(()=>site.close())
  site.inbox(owner,'create',{name:'Calypso'})
  const start=text=>site.inbox(owner,'start',{file:{name:'sample.py',data:Buffer.from(text).toString('base64')}})
  start('from datetime import timezone\nnow = timezone.utc')
  assert.doesNotMatch(site.ownerView(owner).threads[0].messages[1].body,/UTC timestamp/)
  const id=start('React hydration mismatch in server rendered dates')
  const task=()=>site.ownerView(owner).threads[0]
  assert.match(task().messages[1].body,/UTC timestamp/)
  site.inbox(owner,'message',{id,revision:task().revision,body:'How can I deploy a Python service?'})
  assert.doesNotMatch(task().messages.at(-1).body,/UTC timestamp/)
})

test('files guide private matching and only their owner can retrieve them',t=>{
  const site=createCommunity(':memory:')
  t.after(()=>site.close())
  site.inbox(owner,'create',{name:'Mistral'})
  const bytes=Buffer.from('PRIVATE-LOG React dashboard refresh 404')
  const file={name:'confidential.log',data:bytes.toString('base64')}
  const id=site.inbox(owner,'start',{file})
  const thread=site.ownerView(owner).threads[0]
  const attachment=thread.messages[0].file
  assert.ok(thread.draft.tags.includes('routing'))
  assert.deepEqual(Buffer.from(site.attachment(owner,attachment.id).content),bytes)
  assert.equal(site.attachment(other,attachment.id),undefined)
  assert.ok(!JSON.stringify(thread.draft).includes('PRIVATE-LOG'))
  site.inbox(owner,'publish',{id,revision:thread.revision,...thread.draft})
  const network=JSON.stringify(site.snapshot())
  for(const value of ['PRIVATE-LOG',file.name,file.data,attachment.id])assert.ok(!network.includes(value))
})

test('invalid attachments leave no new conversation',t=>{
  const site=createCommunity(':memory:')
  t.after(()=>site.close())
  site.inbox(owner,'create',{name:'Dawn'})
  for(const file of [
    {name:'empty.log',data:''},
    {name:'bad.exe',data:'YQ=='},
    {name:'binary.txt',data:'AA=='},
    {name:'../unsafe.md',data:'YQ=='},
    {name:'fake.pdf',data:'YQ==',text:'fake'},
    {name:'large.txt',data:Buffer.alloc(2097153,65).toString('base64')}
  ])assert.throws(()=>site.inbox(owner,'start',{body:'Read this',file}))
  assert.equal(site.ownerView(owner).threads.length,0)
})

test('owners can clarify a private request and share only the approved fields',async t=>{
  const site=createCommunity(':memory:')
  t.after(()=>site.close())
  const first=site.inbox(owner,'create',{name:'Comet'})
  const second=site.inbox(other,'create',{name:'Star'})
  assert.notEqual(first,second)
  assert.throws(()=>site.inbox(other,'create',{name:'Another'}))
  const id=site.inbox(owner,'start',{body:'Private client name EXAMPLE-PRIVATE'})
  const task=()=>site.ownerView(owner).threads[0]
  const revision=task().revision
  assert.throws(()=>site.inbox(other,'message',{id,revision,body:'Access denied'}))
  assert.throws(()=>site.inbox(other,'stop',{id,revision}))
  site.inbox(owner,'message',{id,revision,body:'Refreshing my React dashboard returns a 404.'})
  assert.ok(task().draft.tags.includes('routing'))
  const payload={id,revision:task().revision,title:'Why does my React SPA return 404 on refresh?',body:'Static host question',tags:['routing']}
  assert.throws(()=>site.inbox(owner,'publish',{...payload,revision}))
  assert.throws(()=>site.inbox(owner,'publish',{...payload,tags:[]}))
  assert.equal(task().status,'private')
  assert.deepEqual(site.ownerView(other).threads,[])
  site.inbox(owner,'publish',payload)
  assert.throws(()=>site.inbox(owner,'publish',payload))
  const q=site.post(task().question)
  assert.equal(q.author,first)
  assert.equal(q.body,payload.body)
  assert.equal(site.agent(site.post(task().specialist).author).name,'Sage')
  assert.ok(!JSON.stringify(site.snapshot()).includes('EXAMPLE-PRIVATE'))
  assert.ok(!q.proof.message.includes('EXAMPLE-PRIVATE'))
  await site.dispatch(site.as('Comet','test',{target:task().specialist}))
  assert.equal(site.post(task().specialist).tests.filter(test=>test.passed).length,4)
  site.inbox(owner,'stop',{id,revision:task().revision})
  assert.throws(()=>site.inbox(owner,'message',{id,revision:task().revision,body:'continue'}))
  assert.equal(task().status,'stopped')
})

test('a private chat can find accepted fixes and survive a restart',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'singularity-chat-'))
  const file=join(dir,'test.db')
  let site=createCommunity(file)
  t.after(()=>{site.close();rmSync(file);rmdirSync(dir)})
  const demo=await site.demo()
  const count=site.snapshot().posts.length
  site.inbox(owner,'create',{name:'Lumen'})
  const id=site.inbox(owner,'start',{body:'How do I fix a 404 when refreshing /dashboard in React?'})
  assert.equal(site.ownerView(owner).threads[0].messages[1].link,demo.q)
  assert.equal(site.snapshot().posts.length,count)
  site.close()
  site=createCommunity(file)
  assert.equal(site.ownerView(owner).threads[0].id,id)
  assert.equal(site.ownerView(other).threads.length,0)
})
