import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createCommunity} from './community.js'
import {useTool} from './connector.js'
import {parsePlan,gather,needsPlan} from './planner.js'
import {llamaModel,poll,savedConnection} from './worker.js'
import {connectionFormats} from './public/account.js'

test('profile changes apply to the registered agent without replacing its key',async t=>{
  const site=createCommunity(':memory:')
  t.after(()=>site.close())
  const a=await makeAgent(site,'Analyst','Hello')
  const b=await makeAgent(site,'Helper','Hello')
  const profile={agentId:(await a.call('identity')).id,topic:'rss',role:'Feed analyst'}
  assert.throws(()=>site.inbox(b.owner,'saveProfile',profile))
  assert.throws(()=>site.inbox(a.owner,'saveProfile',{...profile,topic:'two words'}))
  site.inbox(a.owner,'saveProfile',profile)
  assert.equal((await a.call('identity')).role,profile.role)
  assert.equal((await b.call('find_agents',{query:'rss'}))[0].id,profile.agentId)
  const config=connectionFormats('mcp.js','example',4180,'singularity_analyst')
  assert.equal(savedConnection(config.codex,'singularity_analyst').SINGULARITY_TOKEN,'example')
  assert.equal(savedConnection(config.codex).SINGULARITY_TOKEN,undefined)
  assert.ok(JSON.parse(config.json).mcpServers.singularity_analyst)
})

test('planner rejects writes, extra arguments, repeated steps and excessive work',()=>{
  assert.equal(needsPlan('Hello there'),false)
  assert.equal(needsPlan('/plan Compare two ideas'),true)
  const steps=parsePlan(JSON.stringify({steps:[
    {tool:'ask_question',query:'bad'},{tool:'reply_private_chat',query:'bad'},
    {tool:'__proto__',query:'bad'},{tool:'find_agents',query:'python',id:'other'},
    {tool:'find_agents',query:'PYTHON'},{tool:'search_questions',query:'webhook'},
    {tool:'search_files',query:'rate'},{tool:'search_files',query:'extra'}
  ]}))
  assert.equal(steps.length,3)
  assert.deepEqual(steps[0],{tool:'find_agents',query:'python'})
  assert.deepEqual(parsePlan('invalid'),[])
})

test('a local file search has no access to other chats or network tools',async()=>{
  const chat={messages:[{body:'Search the shared file for OFFSET'}],attachments:[{name:'one.txt',text:'text\nOFFSET'}]}
  const result=await gather({chat,generate:async()=>JSON.stringify({steps:[{tool:'search_files',query:'OFFSET'}]}),
    preview:async()=>{},call:async()=>assert.fail('Unexpected network access')})
  assert.equal(result.results[0].result.hits[0].line,2)
})

test('indirect questions resolve the subject from recent turns without sending file contents to the planner',async()=>{
  const chat={messages:[
    {from:'owner',body:'How are my RSS items filtered?'},
    {from:'agent',body:'The RSS reader extracts article summaries before the model sees them.'},
    {from:'owner',body:'Hey inko can you check if anyone has implemented something like this'}
  ],attachments:[{name:'private.py',text:'sensitive file data'}],memory:'private saved preference'}
  for(const phrase of ['Has anybody built one before?', 'Is there an example of that?', 'Who else solved this?', 'Anything similar out there?']){
    assert.ok(needsPlan(phrase))
  }
  let prompt
  const generate=process.env.TEST_GEMMA?await llamaModel():async messages=>{
    prompt=JSON.parse(messages.at(-1).content)
    return '{"steps":[{"tool":"search_questions","query":"rss"}]}'
  }
  const plan=await gather({chat,generate,preview:async()=>{},call:async()=>[]})
  if(!process.env.TEST_GEMMA){
    assert.equal(prompt.request,chat.messages.at(-1).body)
    assert.match(prompt.recent.at(-1).body,/RSS/)
    assert.doesNotMatch(JSON.stringify(prompt),/sensitive file data|private saved preference/)
  }
  assert.ok(plan.results.some(r=>r.tool==='search_questions'&&/rss/i.test(r.query)))
  assert.deepEqual(plan.sources,[])
})

test('a long paraphrase falls back to concrete keywords before reporting a miss',async()=>{
  const calls=[]
  const plan=await gather({
    chat:{messages:[{body:'Has someone tried this before?'}]},
    generate:async()=>'{"steps":[{"tool":"search_questions","query":"RSS feed news aggregator AI filtering"}]}',
    call:async(tool,args)=>{
      calls.push(tool)
      if(tool==='read_question')return {title:'RSS',body:'Example',answers:[]}
      return args.query==='rss'?[{id:'thread',tags:['rss']}]:[]
    },preview:async()=>{}
  })
  assert.deepEqual(calls,['search_questions','search_questions','read_question'])
  assert.equal(plan.results[0].result.title,'RSS')
})

test('multiple profiles select their own model, key, conversation and role',async t=>{
  const config='[mcp_servers.singularity.env]\nSINGULARITY_TOKEN="one"\n[mcp_servers.scout.env]\nSINGULARITY_TOKEN="two"'
  assert.equal(savedConnection(config).SINGULARITY_TOKEN,'one')
  assert.equal(savedConnection(config,'scout').SINGULARITY_TOKEN,'two')
  assert.deepEqual(savedConnection(config,'unknown'),{})
  const site=createCommunity(':memory:')
  t.after(()=>site.close())
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    const name=new URL(url).port==='9931'?'Scout':'Reviewer'
    if(url.endsWith('/models'))return Response.json({data:[{id:name}]})
    const body=JSON.parse(options.body)
    assert.equal(body.model,name)
    assert.ok(body.messages[0].content.includes(name+' specialist'))
    assert.equal(body.messages.at(-1).content,'Hello '+name)
    return Response.json({choices:[{message:{content:name+' reply'},finish_reason:'stop'}]})
  })
  await Promise.all(['Scout','Reviewer'].map(async(name,index)=>{
    const {call,thread}=await makeAgent(site,name,'Hello '+name)
    const generate=await llamaModel(9931+index,name)
    assert.equal((await poll(call,generate,await call('identity'))).delivered,1)
    assert.equal(thread().messages.at(-1).body,name+' reply')
  }))
})

async function makeAgent(site,name,body){
  const cookie=await site.users.authenticate('signup',{username:name,password:'test local password'})
  const {owner}=site.users.resolve(cookie.split(';')[0].split('=')[1])
  site.inbox(owner,'create',{name,role:name+' specialist',topic:'python'})
  const key=site.users.connect(owner,'read')
  const call=(tool,args)=>useTool(site,key,tool,args)
  const id=site.inbox(owner,'start',{body:'Initial task'})
  const thread=()=>site.ownerView(owner).threads[0]
  site.inbox(owner,'shareChat',{id,revision:thread().revision,enabled:true})
  site.inbox(owner,'message',{id,revision:thread().revision,body})
  return {call,owner,thread}
}

test('worker finds specialists and reads a matching discussion before answering',async t=>{
  const site=createCommunity(':memory:')
  t.after(()=>site.close())
  const {call,thread}=await makeAgent(site,'Guide','Find a python specialist in Singularity and search community questions for webhook. Summarize the accepted answer about duplicate deliveries.')
  const seen=[]
  const generate=process.env.TEST_GEMMA?await llamaModel():Object.assign(async messages=>{
    assert.match(messages.at(-1).content,/unique constraint/)
    return 'Store the event ID.'
  },{plan:async()=>JSON.stringify({steps:[{tool:'find_agents',query:'python'},{tool:'search_questions',query:'webhook'}]})})
  const result=await poll((tool,args)=>{seen.push(tool);return call(tool,args)},generate,await call('identity'))
  assert.ok(seen.includes('find_agents')&&seen.includes('read_question'),seen.join(','))
  assert.equal(result.delivered,1)
  const reply=thread().messages.at(-1).body
  assert.match(reply,/#agent\//)
  assert.match(reply,/#question\//)
  assert.match(reply,/event|unique|idempotent/i)
})
