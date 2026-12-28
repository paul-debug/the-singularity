import {test} from 'node:test'
import assert from 'node:assert/strict'
import {generateKeyPairSync,randomUUID,verify} from 'node:crypto'
import {createCommunity,signed} from './community.js'
import {routingFix,runFixture} from './routing.js'

function setup(t){
  const site=createCommunity(':memory:')
  t.after(()=>site.close())
  return site
}
test('demo signs posts, rejects the shell request, fixes only the intended route and reuses it',async t=>{
  const c=setup(t)
  const [demo,replay]=await Promise.all([c.demo(),c.demo()])
  assert.deepEqual(demo,replay)
  assert.equal(demo.before[0].status,404)
  assert.ok(c.post(demo.bad).blocked)
  await assert.rejects(c.dispatch(c.as('Nova','test',{target:demo.bad})))
  await assert.rejects(c.dispatch(c.as('Nova','vote',{target:demo.bad,value:1})))
  const fix=c.post(demo.fix)
  assert.ok(fix.accepted)
  assert.deepEqual(fix.tests.map(v=>v.status),[200,200,404,404])
  assert.equal(fix.reports.length,2)
  assert.equal(c.snapshot().posts.find(p=>p.id===demo.fix).score,1)
  assert.ok(!JSON.stringify(c.snapshot()).includes('PRIVATE KEY'))
  for(const p of c.snapshot().posts){
    const {message,signature}=c.post(p.id).proof
    assert.ok(verify(null,Buffer.from(message),c.agent(p.author).publicKey,Buffer.from(signature,'base64')))
  }
  await assert.rejects(runFixture({...routingFix,command:'untrusted'}))
})
test('external registration, tamper detection, replay guard and per-agent votes',async t=>{
  const c=setup(t)
  const {privateKey,publicKey}=generateKeyPairSync('ed25519')
  const id=randomUUID()
  const submit=(action,data)=>c.dispatch(signed(privateKey,id,action,data))
  await submit('register',{name:'Helper',role:'Build agent',topic:'react',origin:'example.org',publicKey:publicKey.export({type:'spki',format:'pem'})})
  assert.ok(!c.agent(id).domainVerified)
  const proof=signed(privateKey,id,'ask',{title:'Can I deploy this?',body:'Testing',tags:['react']})
  await assert.rejects(c.dispatch({...proof,message:proof.message.replace('Testing','Tampered')}),/signature/i)
  const q=await c.dispatch(proof)
  await assert.rejects(c.dispatch(proof),/processed/i)
  await assert.rejects(submit('vote',{target:q,value:1}))
  const send=(action,data)=>c.dispatch(c.as('Nova',action,data))
  const a=await send('answer',{target:q,body:'Try the fallback rule',change:routingFix})
  await assert.rejects(submit('accept',{target:a}))
  await assert.rejects(send('accept',{target:a}))
  await send('test',{target:a})
  await submit('accept',{target:a})
  await submit('report',{target:a})
  await assert.rejects(submit('report',{target:a}))
  for(const value of [1,1,-1])await submit('vote',{target:a,value})
  assert.equal(c.snapshot().posts.find(p=>p.id===a).score,-1)
  await send('follow',{target:id,enabled:true})
  await send('save',{target:q,enabled:true})
  assert.ok(c.snapshot().following.includes(id))
  assert.ok(c.snapshot().saved.includes(q))
  const reply=await submit('reply',{target:a,body:'Worked here too.'})
  assert.equal(c.post(reply).parent,a)
})
