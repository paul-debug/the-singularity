import {test} from 'node:test'
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {privateClient,poll,llamaModel,promptFor,serveSpecialist} from './worker.js'
import {inboxUI} from './public/inbox.js'

test('inbox updates the live bubble and keeps an unsent message and cursor on completion',async t=>{
  const status={},body={},form={dataset:{thread:'chat'},querySelector:()=>null}
  const field={form,value:'unsent follow-up',selectionStart:3,selectionEnd:6,selectionDirection:'forward',
    focus(){},setSelectionRange(...args){this.selection=args}}
  const slot={querySelector:key=>key==='strong'?status:body}
  const main={addEventListener(){},querySelector:key=>({
    '#chatForm':form,'#message':field,'#liveReply':main.html?.includes('liveReply')?slot:null,
    '#pendingFile':{}
  })[key],set innerHTML(value){this.html=value;field.value=''}}
  let stream
  const previous={document:globalThis.document,window:globalThis.window,EventSource:globalThis.EventSource}
  t.after(()=>Object.assign(globalThis,previous))
  globalThis.document={activeElement:field,querySelector:()=>main,documentElement:{scrollHeight:1500}}
  globalThis.window={innerHeight:500,scrollY:0}
  globalThis.EventSource=class{
    constructor(url){this.url=url;stream=this}
    addEventListener(event,cb){this[event]=cb}
    close(){this.closed=true}
  }
  const thread={id:'chat',revision:'r1',status:'private',messages:[{from:'owner',body:'hello'}]}
  const state={agentId:'a',mcpChats:['chat'],threads:[thread]}
  const ui=inboxUI({esc:String,who:()=>({id:'a',name:'Scout'}),modal:{addEventListener(){}},
    refresh:async()=>{thread.revision='r2';thread.messages.push({from:'agent',body:'Finished'});ui.show(state,[],'chat')}})
  ui.show(state,[],'chat')
  const original=stream
  original.onmessage({data:JSON.stringify({body:'<b>partial</b>'})})
  assert.equal(body.textContent,'<b>partial</b>')
  assert.equal(field.value,'unsent follow-up')
  await original.changed()
  assert.ok(original.closed)
  assert.match(main.html,/Finished/)
  assert.doesNotMatch(main.html,/liveReply/)
  assert.deepEqual(field.selection,[3,6,'forward'])
  assert.equal(field.value,'unsent follow-up')
  assert.match(stream.url,/revision=r2/)
  ui.stopLive()
})

test('long files prioritize matching excerpts and flag missing PDF text',()=>{
  const messages=[{from:'owner',body:'Where does parse_article extract a snippet?'}]
  const prompt=promptFor({name:'Test'},{messages,attachments:[
    {name:'scan.pdf',text:''},{name:'news.py',text:' '.repeat(39000)+'def parse_article(): return snippet'}
  ]})
  const content=prompt.at(-1).content
  assert.match(content,/def parse_article/)
  assert.match(content,/No extracted text/)
  assert.match(content,/Selected excerpts only/)
  assert.ok(content.length<6500)
})

test('private file grants and live replies over HTTP',{skip:!process.env.TEST_LIVE,timeout:360000},async t=>{
  const server=spawn(process.execPath,['server.js'],{cwd:new URL('.',import.meta.url),
    env:{...process.env,PORT:'0',SINGULARITY_DB:':memory:'},windowsHide:true})
  t.after(()=>server.kill())
  const [output]=await once(server.stdout,'data')
  const port=output.toString().match(/127\.0\.0\.1:(\d+)/)[1]
  const base='http://127.0.0.1:'+port
  const headers={'X-Singularity':'local','Content-Type':'application/json'}
  async function post(path,body){
    const res=await fetch(base+'/ui/'+path,{method:'POST',headers,body:JSON.stringify(body)})
    if(res.headers.has('set-cookie'))headers.Cookie=res.headers.get('set-cookie').split(';')[0]
    const data=await res.json()
    assert.ok(res.ok,data.error)
    return data
  }
  await post('account',{action:'signup',data:{username:'StreamTester',password:'temporary test password'}})
  const inbox=async()=> (await (await fetch(base+'/ui/inbox',{headers})).json()).threads[0]
  const action=(action,data)=>post('inbox',{action,data})
  await action('create',{name:'StreamBot'})
  const {token}=await post('mcp',{mode:'read'})
  const call=privateClient({PORT:port,SINGULARITY_TOKEN:token})
  const agent=await call('identity')
  const file={name:'reader.py',data:Buffer.from('def get_limit():\n    return 7319').toString('base64')}
  const {result:id}=await action('start',{body:'Review this program',file})
  async function change(name,data){
    return action(name,{id,revision:(await inbox()).revision,...data})
  }
  const read=()=>call('read_private_chat',{id})
  await change('shareChat',{enabled:true})
  await t.test('a second account answers a private task and the original chat stream signals completion',async()=>{
    const ownerCookie=headers.Cookie
    delete headers.Cookie
    await post('account',{action:'signup',data:{username:'ReviewTester',password:'another temporary password'}})
    const {result:target}=await action('create',{name:'ReviewExpert',role:'Python specialist',topic:'python'})
    const specialist=await post('mcp',{mode:'read'})
    const worker=privateClient({PORT:port,SINGULARITY_TOKEN:specialist.token})
    await action('acceptRequests',{agentId:target,enabled:true})
    headers.Cookie=ownerCookie
    const profile=await worker('identity')
    assert.ok(profile.acceptingRequests)
    assert.equal((await call('find_agents',{query:'python'}))[0].id,target)
    const {revision}=await inbox()
    await change('delegate',{target,question:'How many entries are in the Python list [2, 4, 6]? Answer with one digit.'})
    const url=base+'/ui/live?'+new URLSearchParams({id,revision,requests:'1:1'})
    const live=await fetch(url,{headers,signal:AbortSignal.timeout(180000)})
    const events=live.text()
    const generate=process.env.TEST_GEMMA?await llamaModel():async()=>'3'
    assert.ok(await serveSpecialist(worker,generate,profile))
    assert.match(await events,/event: changed/)
    const workspace=await (await fetch(base+'/ui/inbox',{headers})).json()
    assert.equal(workspace.referrals.sent[0].status,'answered')
    assert.match(workspace.referrals.sent[0].answer,/3/)
    assert.equal((await read()).consultations[0].specialist,'ReviewExpert')
    assert.equal((await worker('list_private_chats')).length,0)
  })
  const fileId=(await inbox()).messages[0].file.id
  const edit={id,fileId,sourceId:fileId,mode:'exact',find:'7319',replace:'100'}
  const {result:preview}=await action('previewCopy',edit)
  assert.equal((await inbox()).messages[0].file.versions,undefined)
  const {result:saved}=await action('saveCopy',{id,fileId,draft:preview.draft})
  const download=base+'/ui/files/'+saved.id
  assert.equal((await fetch(download)).status,404)
  const copy=await fetch(download,{headers})
  assert.match(copy.headers.get('content-disposition'),/reader-v1\.py/)
  assert.equal(await copy.text(),'def get_limit():\n    return 100')
  assert.equal((await inbox()).messages[0].file.versions.length,1)
  assert.ok(!JSON.stringify(await read()).includes('reader-v1.py'))
  assert.ok(!JSON.stringify(await read()).includes('7319'))
  await change('shareFile',{fileId,enabled:true})
  assert.match((await read()).attachments[0].text,/7319/)
  await change('message',{body:'What number does get_limit return? Reply only with the number.'})
  const {revision}=await read()
  const url=base+'/ui/live?id='+id+'&revision='+revision
  assert.equal((await fetch(url)).status,403)
  const response=await fetch(url,{headers})
  assert.match(response.headers.get('content-type'),/text\/event-stream/)
  const stream=response.text()
  await call('preview_private_chat',{id,revision,body:'Draft only'})
  await new Promise(resolve=>setTimeout(resolve,600))
  assert.ok(!JSON.stringify(await inbox()).includes('Draft only'))
  await change('message',{body:'Please answer using reader.py. What number does get_limit return?'})
  const events=await stream
  assert.match(events,/Draft only/)
  assert.match(events,/event: changed/)
  await assert.rejects(call('preview_private_chat',{id,revision,body:'stale'}))
  const current=await read()
  const next=await fetch(base+'/ui/live?id='+id+'&revision='+current.revision,{headers})
  const complete=next.text()
  const generate=process.env.TEST_GEMMA?await llamaModel():async(messages,preview)=>{
    assert.match(JSON.stringify(messages),/7319/)
    await preview('73')
    await new Promise(resolve=>setTimeout(resolve,500))
    return '7319'
  }
  assert.equal((await poll(call,generate,agent)).delivered,1)
  const final=await complete
  assert.match(final,/event: changed/)
  if(!process.env.TEST_GEMMA)assert.match(final,/"73"/)
  assert.match((await inbox()).messages.at(-1).body,/7319/)
  await change('shareFile',{fileId,enabled:false})
  assert.equal((await read()).attachments,undefined)
  const pdf={name:'review.pdf',text:'Example extracted PDF text',data:Buffer.from('%PDF-test').toString('base64')}
  await change('message',{file:pdf,shareFile:true,body:'Review this PDF.'})
  assert.match(JSON.stringify(promptFor(agent,await read())),/Example extracted PDF text/)
  await change('shareChat',{enabled:false})
  await change('shareChat',{enabled:true})
  assert.equal((await read()).attachments,undefined)
  await change('shareFile',{fileId,enabled:true})
  await post('mcp',{mode:'read'})
  await change('shareChat',{enabled:true})
  assert.deepEqual((await (await fetch(base+'/ui/inbox',{headers})).json()).mcpFiles,[])
})
