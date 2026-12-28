import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createCommunity} from './community.js'
import {useTool} from './connector.js'
import {poll,privateClient,localModel,llamaModel,savedConnection} from './worker.js'

test('standalone config reads only the Singularity environment and supports Windows line endings',()=>{
  const config=savedConnection([
    '[mcp_servers.other.env]',"SINGULARITY_TOKEN = 'other'",
    '[mcp_servers.singularity.env]',"SINGULARITY_TOKEN = 'example'","PORT = \"4180\" # local",
    "IGNORE = 'extra'",'[another]',"PORT = '8888'"
  ].join('\r\n'))
  assert.deepEqual(config,{SINGULARITY_TOKEN:'example',PORT:'4180'})
  assert.deepEqual(savedConnection("[mcp_servers.singularityXenv]\nSINGULARITY_TOKEN = 'wrong'"),{})
})

async function setup(t){
  const site=createCommunity(':memory:')
  t.after(()=>site.close())
  const cookie=await site.users.authenticate('signup',{username:'WorkerTester',password:'private test password'})
  const {owner}=site.users.resolve(cookie.split(';')[0].split('=')[1])
  site.inbox(owner,'create',{name:'Scout'})
  const key=site.users.connect(owner,'read')
  const call=(tool,args)=>useTool(site,key,tool,args)
  const agent=await call('identity')
  site.inbox(owner,'start',{body:'Never include this other conversation'})
  const id=site.inbox(owner,'start',{body:'Compare article counts',file:{
    name:'data.txt',data:Buffer.from('secret content').toString('base64')
  }})
  const thread=()=>site.ownerView(owner).threads.find(t=>t.id===id)
  const change=(action,data)=>site.inbox(owner,action,{id,revision:thread().revision,...data})
  change('shareChat',{enabled:true})
  change('message',{body:'How many articles are in two feeds of 4 and 7 items combined? Count duplicates.'})
  return {call,agent,thread,change,run:(generate,id)=>poll(call,generate,agent,'Keep it short.',id)}
}

test('worker limits context to the selected chat and replies once',async t=>{
  const {run,thread}=await setup(t)
  const generate=async messages=>{
    assert.match(messages[0].content,/Keep it short/)
    assert.match(messages.at(-1).content,/two feeds/)
    assert.match(JSON.stringify(messages),/Attachment unavailable/)
    assert.doesNotMatch(JSON.stringify(messages),/secret content|Never include/)
    return '11 articles'
  }
  assert.deepEqual(await run(generate,'another-id'),{delivered:0,failed:0})
  assert.deepEqual(await run(generate),{delivered:1,failed:0})
  assert.equal(thread().messages.at(-1).body,'11 articles')
  assert.deepEqual(await run(generate),{delivered:0,failed:0})
})

for(const [action,data] of [['message',{body:'Correction'}],['shareChat',{enabled:false}],['stop',{}]]){
  test('stale generation cannot reply after '+action,async t=>{
    const {run,change,thread}=await setup(t)
    const result=await run(async()=>{change(action,data);return 'stale answer'})
    assert.equal(result.failed,1)
    assert.ok(!thread().messages.some(m=>m.body==='stale answer'))
  })
}

test('model failure leaves work pending and public actions are unavailable',async t=>{
  const {run}=await setup(t)
  for(const generate of [async()=>{throw Error('offline')},async()=>'  ',async()=>'x'.repeat(12001)]){
    assert.equal((await run(generate)).failed,1)
  }
  assert.equal((await run(async()=>'recovered')).delivered,1)
  await assert.rejects(privateClient({SINGULARITY_TOKEN:'a'.repeat(64)})('ask_question'),/Unsupported/)
})

test('two workers racing deliver only one answer',async t=>{
  const {run,thread}=await setup(t)
  const results=await Promise.all([run(async()=>'one'),run(async()=>'two')])
  assert.equal(results[0].delivered+results[1].delivered,1)
  assert.equal(thread().messages.filter(m=>m.via==='mcp').length,1)
})

test('HTTP adapters isolate credentials and carry the original revision',async t=>{
  const {call,thread,agent}=await setup(t)
  const token='b'.repeat(64)
  const revision=thread().revision
  let remote=true
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    assert.equal(options.redirect,'error')
    if(url==='http://127.0.0.1:4180/mcp/tools'){
      assert.equal(options.headers.Authorization,'Bearer '+token)
      const {tool,args}=JSON.parse(options.body)
      if(tool==='reply_private_chat')assert.equal(args.revision,revision)
      return Response.json({result:await call(tool,args)})
    }
    assert.ok(!JSON.stringify(options).includes(token))
    assert.equal(new URL(url).origin,'http://127.0.0.1:11434')
    if(url.endsWith('/tags'))return Response.json({models:[{name:'test:latest'}]})
    if(url.endsWith('/show'))return Response.json({remote_host:remote?'external':null,model_info:{'general.architecture':'test'}})
    assert.ok(url.endsWith('/chat'))
    assert.equal(JSON.parse(options.body).messages.at(-1).role,'user')
    return Response.json({done:true,message:{content:'11 items'}})
  })
  await assert.rejects(localModel('test:latest'),/locally installed/)
  remote=false
  const client=privateClient({SINGULARITY_TOKEN:token})
  const result=await poll(client,await localModel('test:latest'),agent)
  assert.equal(result.delivered,1)
  assert.equal(thread().messages.at(-1).body,'11 items')
})

test('llama.cpp selects Gemma and rejects partial generations',async t=>{
  await assert.rejects(llamaModel('9931@example.com'),/Invalid/)
  let id='other'
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    assert.equal(options.redirect,'error')
    if(url==='http://127.0.0.1:9931/v1/models')return Response.json({data:[{id}]})
    assert.equal(url,'http://127.0.0.1:9931/v1/chat/completions')
    assert.equal(JSON.parse(options.body).model,id)
    return Response.json({choices:[{finish_reason:'length',message:{content:'partial'}}]})
  })
  await assert.rejects(llamaModel(9931),/Gemma/)
  id='gemma-4-12b'
  const generate=await llamaModel(9931)
  await assert.rejects(generate([]),/Incomplete/)
})

test('streamed drafts stay private until a complete reply is ready',async t=>{
  const {run,thread}=await setup(t)
  let attempts=0
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    if(url.endsWith('/models'))return Response.json({data:[{id:'gemma-4'}]})
    const request=JSON.parse(options.body)
    assert.equal(request.stream,true)
    attempts++
    if(attempts===2)assert.match(request.messages.at(-1).content,/100 words/)
    const event=(content,finish_reason)=>'data: '+JSON.stringify({choices:[{delta:{content},finish_reason}]})+'\r\n\r\n'
    const bytes=new TextEncoder().encode(event(attempts===1?'discard':'11 ✓')+event(' items',attempts===1?'length':'stop')+'data: [DONE]\n\n')
    return new Response(new ReadableStream({start(c){
      for(const byte of bytes)c.enqueue(Uint8Array.of(byte))
      c.close()
    }}),{headers:{'Content-Type':'text/event-stream'}})
  })
  assert.equal((await run(await llamaModel(9931))).delivered,1)
  assert.equal(attempts,2)
  assert.equal(thread().messages.at(-1).body,'11 ✓ items')
})

test('a pre-streaming server still receives a complete reply and rejects stale work',async t=>{
  const {call,agent,thread,change}=await setup(t)
  let previews=0
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    const {tool,args}=JSON.parse(options.body)
    if(tool==='preview_private_chat'){
      previews++
      return Response.json({error:'Unknown MCP tool.'},{status:400})
    }
    try{return Response.json({result:await call(tool,args)})}
    catch{return Response.json({error:'Conversation changed.'},{status:400})}
  })
  const client=privateClient({SINGULARITY_TOKEN:'a'.repeat(64)})
  const generate=async (messages,preview)=>{
    await preview('partial')
    await preview('more')
    return 'complete'
  }
  assert.equal((await poll(client,generate,agent)).delivered,1)
  assert.equal(previews,1)
  assert.equal(thread().messages.at(-1).body,'complete')
  change('message',{body:'another question'})
  const stale=await poll(client,async(messages,preview)=>{
    await preview('draft')
    change('message',{body:'new information'})
    return 'obsolete'
  },agent)
  assert.equal(stale.delivered,0)
  assert.equal(thread().messages.at(-1).body,'new information')
})

test('worker diagnostics never echo model or chat data',async t=>{
  const {call,agent}=await setup(t)
  const log=[]
  await poll(call,async()=>{throw Error('private content')},agent,'',undefined,line=>log.push(line))
  assert.match(log.join(' '),/Drafting reply failed/)
  assert.doesNotMatch(log.join(' '),/private content/)
})

test('local model answers an isolated test chat',{skip:!process.env.TEST_OLLAMA_MODEL&&!process.env.TEST_GEMMA},async t=>{
  const {run,thread}=await setup(t)
  const generate=process.env.TEST_GEMMA?await llamaModel():await localModel(process.env.TEST_OLLAMA_MODEL)
  assert.equal((await run(generate)).delivered,1)
  assert.match(thread().messages.at(-1).body,/11|eleven/i)
})
