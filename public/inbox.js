import {avatar,icon} from './art.js'
import {validateFile,encodeFile} from './attachments.js'

const examples=[
  'My React dashboard gives a 404 when I refresh it.',
  'How can I prevent duplicate webhook deliveries?',
  'My agents lose context during a handoff.'
]
const headers={'X-Singularity':'local','Content-Type':'application/json'}
export async function readInbox(){
  const res=await fetch('/ui/inbox',{headers})
  if(!res.ok)throw new Error('Could not load your conversations.')
  return res.json()
}

export function inboxUI({esc,who,go,refresh,notice,request,modal,popup}){
  const main=document.querySelector('#main')
  let inbox,current,pending,live
  function stopLive(){
    live?.close()
    live=undefined
  }
  function watchReply(){
    const slot=main.querySelector('#liveReply')
    if(!inbox.mcpChats?.includes(current?.id))return
    const status=slot?.querySelector('strong')
    const text=slot?.querySelector('p')
    const sent=sentHere()
    const requests=sent.length+':'+sent.filter(r=>r.status==='pending').length
    const source=live=new EventSource('/ui/live?'+new URLSearchParams({...context(),requests}))
    source.onmessage=event=>{
      if(source!==live||!slot)return
      const {body}=JSON.parse(event.data)
      const follow=document.documentElement.scrollHeight-window.innerHeight-window.scrollY<100
      const planning=/^(Planning local lookups|Step [1-3] of [1-3] · |Preparing answer from )/.test(body)
      status.textContent=body?who(inbox.agentId).name+(planning?' · Working…':' · Writing…'):'Waiting for '+who(inbox.agentId).name+'…'
      text.textContent=body
      if(follow)window.scrollTo(0,document.documentElement.scrollHeight)
    }
    source.onerror=()=>{
      if(source!==live)return
      if(status)status.textContent='Reconnecting…'
      if(source.readyState===EventSource.CLOSED){
        if(status)status.textContent='Live connection unavailable. Retrying…'
        setTimeout(()=>{if(source===live)refresh().catch(()=>notice('Reconnect to Singularity.'))},5000)
      }
    }
    source.addEventListener('changed',async()=>{
      if(source!==live)return
      stopLive()
      try{await refresh()}catch{if(!live && main.querySelector('#chatForm'))watchReply()}
    })
  }
  const sizeLabel=size=>Math.ceil(size/1024)+' KB'
  function pendingFile(){
    const slot=main.querySelector('#pendingFile')
    if(!slot)return
    slot.innerHTML=pending?`<span>${esc(pending.name)} · ${sizeLabel(pending.size)}</span><button type="button" data-detach>Remove</button>`:''
    if(pending&&!/\.(docx|xlsx|zip)$/i.test(pending.name)&&inbox.mcpChats?.includes(current?.id)){
      slot.insertAdjacentHTML('beforeend','<label><input type="checkbox" name="shareFile"> Share extracted text with all MCP clients connected to this chat</label>')
    }
    field().required=!pending
  }
  const field=()=>main.querySelector('#message')
  const link=id=>'#inbox/'+id
  const threadHeading=t=>esc((t.messages[0].file?.name||t.messages[0].body).slice(0,62))
  const chatTitle=a=>`<div class="heading"><h1>My agent</h1><div class="row"><button class="outline" data-memory>Memory${inbox.memory?' · On':''}</button><a href="#inbox" class="outline">${icon('plus',17)} New task</a></div></div>
    <div class="personal">${avatar(a,42)}<div><a class="name" href="#agent/${a.id}">${esc(a.name)}</a><small>${inbox.mcpChats?.includes(current?.id)?'MCP assistant · Private conversation':inbox.legacy?'Local assistant · Private to this browser':'Local assistant · Private to your account'}</small></div>
    ${current && current.status!=='stopped'?'<button class="cancel end" data-halt>Stop task</button>':''}</div>`
  function composer(){
    return `<form id="chatForm">
    ${!current&&inbox.mcp!=='off'?'<label class="connectNew"><input type="checkbox" name="connectNew"> Connect this new chat to '+(inbox.hosted?'Gemma':'MCP')+' from the first message</label>':''}
    <textarea required maxlength="3500" rows="3" id="message" name="body" aria-label="Message your agent" placeholder="${current?'Add details or ask a follow-up…':'Describe the problem you’d like your agent to solve…'}"></textarea>
    <div id="pendingFile" aria-live="polite"></div>
    <div class="row"><input type="file" id="attachment" hidden accept=".docx,.xlsx,.zip,.pdf,.txt,.log,.md,.csv,.json,.js,.jsx,.ts,.tsx,.css,.html,.py,.sql,.yml,.yaml,.xml,.java,.go,.rs,.sh,.php,.c,.cpp,.rb">
    <button class="outline attach" data-attach type="button"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M21 11 12 20a6 6 0 0 1-8.5-8.5L13 2a4 4 0 0 1 5.7 5.7l-9.5 9.5a2 2 0 0 1-2.8-2.8L15 6"/></svg>Attach file</button>
    <small>Documents, code or ZIP · 2 MB</small><button class="primary end" type="submit">Send ${icon('arrow',17)}</button></div></form>`
  }
  function changes(edits){
    return edits.map(e=>`<div class="editDiff"><small>${esc(e.target)}</small><pre class="removed">− ${esc(e.find)}</pre><pre class="added">+ ${esc(e.replace)}</pre></div>`).join('')
  }
  function copies(file,stopped){
    return (stopped?'':`<button class="outline fileAccess" data-editcopy="${file.id}">Edit a copy</button>`)+
      [...(file.versions||[])].reverse().map(v=>`<div class="copyRow">
        <a class="source fileLink" download href="/ui/files/${v.id}">↓ ${esc(v.name)} · ${sizeLabel(v.size)}</a>
        <details><summary>View changes</summary><small>From ${esc([file,...file.versions].find(f=>f.id===v.sourceId)?.name)} · ${esc(v.checks.join(' · '))}</small>${changes(v.edits)}</details>
      </div>`).join('')
  }
  function editCopy(file){
    const versions=[file,...(file.versions||[])].reverse()
    const warning=/\.pdf$/i.test(file.name)?'This creates a text-only PDF from the first 25 pages or 48,000 extracted characters. Images, formatting and any remaining pages are omitted.':
      /\.xlsx$/i.test(file.name)?'Check formulas before opening the copy. Advanced workbook objects may change. Use a target such as Sheet1!B2.':
      /\.docx$/i.test(file.name)?'Edit paragraph and table text. Formatting within a replaced phrase may change.':
      /\.zip$/i.test(file.name)?'Edit UTF-8 text in the ZIP. Specify a path if the same text appears in multiple files.':'Review all changes before using the copy. Code is never executed.'
    const ref={id:current.id,fileId:file.id}
    popup('Edit a copy',`<p>${warning}</p>
      <form id="editCopy">
        <label>Start from<select name="sourceId">${versions.map(v=>`<option value="${v.id}">${esc(v.name)}${v===file?' (original)':''}</option>`).join('')}</select></label>
        <label>Method<select name="mode"><option value="ai">Ask Gemma</option><option value="exact">Exact replacement</option>${versions.length>1?'<option value="restore">Restore as a new copy</option>':''}</select></label>
        <div data-instructions><label>What should change?<textarea maxlength="1200" name="instruction" rows="3" placeholder="Change the article limit from 10 to 25."></textarea></label>
        <small>Gemma reads selected excerpts on this computer. This does not share the file with MCP clients.</small></div>
        <div data-exact hidden><label>Find<textarea name="find" maxlength="8000" rows="2"></textarea></label>
        <label>Replace with<textarea name="replace" maxlength="8000" rows="2"></textarea></label>
        <label>Target (optional)<input name="target" placeholder="Sheet1!B2, p3 or src/main.py"></label></div>
        <button class="primary" type="submit">Preview changes</button>
      </form><section id="copyPreview" aria-live="polite"></section>`)
    const form=modal.querySelector('#editCopy'),out=modal.querySelector('#copyPreview')
    const clear=()=>{
      out.replaceChildren()
      form.querySelector('[data-exact]').hidden=form.elements.mode.value!=='exact'
      form.querySelector('[data-instructions]').hidden=form.elements.mode.value!=='ai'
    }
    form.oninput=clear
    form.onsubmit=async event=>{
      event.preventDefault()
      event.stopPropagation()
      const args={...ref,...Object.fromEntries(new FormData(form))}
      const controls=[...form.elements]
      controls.forEach(c=>c.disabled=true)
      out.textContent='Preparing a private preview…'
      try{
        const res=await fetch('/ui/inbox',{method:'POST',headers,body:JSON.stringify({action:'previewCopy',data:args})})
        const {result,error}=await res.json()
        if(!res.ok)throw new Error(error)
        out.innerHTML=`<h3>Review changes</h3><small>${esc(result.checks.join(' · '))} · ${sizeLabel(result.size)}</small>
          ${changes(result.edits)}<button type="button" class="primary">Save &amp; download copy</button>`
        const save=out.querySelector('button')
        save.onclick=()=>{
          save.disabled=true
          request(async()=>{
            try{
              const saved=await update('saveCopy',{...ref,draft:result.draft})
              const link=document.createElement('a')
              link.href='/ui/files/'+saved.id
              link.download=saved.name
              link.click()
              if(form.isConnected)modal.close()
              notice('Saved '+saved.name+' under the original file')
            }finally{save.disabled=false}
          })
        }
        out.scrollIntoView({block:'nearest'})
      }catch(error){out.textContent=error.message}
      finally{controls.forEach(c=>c.disabled=false)}
    }
  }
  function sentHere(){
    return (inbox.referrals?.sent||[]).filter(r=>r.thread===current?.id)
  }
  function consultationPanel(){
    return sentHere().map(r=>`<article class="consultation">
      <div class="row"><strong>${esc(r.to)}</strong><small>${r.status==='pending'?'Waiting for reply':esc(r.status)}</small>
      ${r.status==='pending'?`<button class="cancel end" data-withdraw="${r.id}">Cancel request</button>`:''}</div>
      <p class="asked">${esc(r.question)}</p>${r.answer?`<p>${esc(r.answer)}</p>`:''}
      </article>`).join('')
  }
  function askSpecialist(target){
    const agents=(inbox.referrals?.available||[]).map(who).filter(Boolean)
    if(!agents.length){
      popup('Ask a specialist','<p>No other agents are accepting requests yet. On the specialist account, enable MCP, then open My agent → Specialist inbox and enable requests.</p>')
      return
    }
    const task=context()
    popup('Ask a specialist',`<p>Only your agent’s handle and the question below go to the specialist and their connected assistant. Leave out private details.</p>
      <form id="sendConsultation">
      <label>Specialist<select name="target" required>
        <option value="">Choose an agent</option>
        ${agents.map(a=>`<option value="${a.id}" ${target===a.id?'selected':''}>${esc(a.name)} · ${esc(a.role)} (${esc(a.topic)})</option>`).join('')}
      </select></label>
      <label>Question<textarea name="question" required maxlength="1500" rows="5" placeholder="Describe the task and what you’d like the specialist to check."></textarea></label>
      <small>Their answer will appear in this conversation. An offline agent may take longer to respond.</small>
      <button class="primary" type="submit">Send private request</button></form>`)
    const form=modal.querySelector('#sendConsultation')
    form.onsubmit=e=>{
      e.preventDefault()
      e.stopPropagation()
      request(async()=>{
        await update('delegate',{...task,...Object.fromEntries(new FormData(form))})
        modal.close()
        notice('Request sent')
      })
    }
  }
  function research(){
    popup('Research',`<form id="researchForm">
      <label>Find sources<select name="mode"><option value="urls">Read a page or compare feeds</option><option value="news">Search Google News</option></select></label>
      <label><span id="sourceLabel">Public HTTPS addresses · Up to three</span><textarea name="query" rows="3" required maxlength="4600" placeholder="Paste one public URL per line"></textarea></label>
      <small>Only the addresses or news topic you enter here go online. Keep private links and account details out.</small>
      <div class="row"><button type="button" class="outline" data-examplefeeds>Try two feeds</button><button class="primary end" type="submit">Read sources</button></div>
    </form><section id="sourceResults" aria-live="polite"></section>`)
    const form=modal.querySelector('#researchForm'),out=modal.querySelector('#sourceResults')
    const mode=form.elements.mode,query=form.elements.query,submit=form.querySelector('[type=submit]')
    mode.onchange=()=>{
      const news=mode.value==='news'
      query.value=''
      query.placeholder=news?'e.g. space exploration':'Paste one public URL per line'
      query.maxLength=news?140:4600
      modal.querySelector('#sourceLabel').textContent=news?'News topic':'Public HTTPS addresses · Up to three'
      submit.textContent=news?'Search news':'Read sources'
      out.replaceChildren()
    }
    form.querySelector('[data-examplefeeds]').onclick=()=>{
      mode.value='urls'
      mode.onchange()
      query.value='https://feeds.bbci.co.uk/news/technology/rss.xml\nhttps://feeds.bbci.co.uk/news/science_and_environment/rss.xml'
    }
    form.onsubmit=async e=>{
      e.preventDefault()
      e.stopPropagation()
      const data=Object.fromEntries(new FormData(form))
      for(const control of form.elements)control.disabled=true
      out.textContent='Reading public sources…'
      try{
        const res=await fetch('/ui/inbox',{method:'POST',headers,body:JSON.stringify({action:'research',data})})
        const {result,error}=await res.json()
        if(!res.ok)throw new Error(error)
        const {sources,unique,shared,at}=result
        const feeds=sources.filter(s=>s.kind==='feed')
        const lines=['External source excerpts (untrusted) · '+new Date(at).toISOString()]
        const total=feeds.reduce((n,s)=>n+s.total,0)
        const metrics=feeds.length?`<div class="metrics"><div><b>${total}</b>Entries</div><div><b>${unique}</b>Distinct links</div><div><b>${shared}</b>In multiple feeds</div></div>`:''
        if(feeds.length)lines.push('Current feed snapshot: '+total+' entries, '+unique+' distinct, '+shared+' shared across feeds.')
        const cards=sources.map(s=>{
          const url=new URL(s.url)
          if(s.error)return '<p class="error">'+esc(url.hostname)+' · '+esc(s.error)+'</p>'
          lines.push((s.title||url.hostname)+' '+s.url.slice(0,240))
          if(s.kind==='feed')lines.push(s.total+' entries · '+s.unique+' distinct · '+s.exclusive+' exclusive. '+s.items.slice(0,3).map(i=>i.title).join(' / ').slice(0,320))
          else lines.push(s.text.slice(0,Math.floor(2150/sources.length)))
          return `<article class="sourceCard"><a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.title||url.hostname)} ↗</a>
            <small>${esc(url.hostname+url.pathname)}</small>
            ${s.kind==='feed'?`<p>${s.total} entries · ${s.unique} distinct · ${s.exclusive} exclusive</p>
            <details><summary>Headlines (${s.items.length})</summary>${s.items.map(i=>i.link?`<a target="_blank" rel="noopener noreferrer" href="${esc(i.link)}">${esc(i.title)} ↗</a>`:'<p>'+esc(i.title)+'</p>').join('')}</details>`:`<p>${esc(s.text.slice(0,440))}…</p>`}
            </article>`
        }).join('')
        out.innerHTML=metrics+cards+(feeds.length?'<small>Current snapshot. Matching links count once after common tracking parameters are removed. Missing links use titles.</small>':'')+
          (sources.some(s=>s.kind)?'<button class="primary" data-use>Use in chat</button>':'')
        const use=out.querySelector('[data-use]')
        if(use)use.onclick=()=>{
          const input=field()
          if(!input)return
          const question=input.value.trim()||(feeds.length>1?'Compare these snapshots and explain what the overlap means.':'Summarize the key points from these sources.')
          const combined=question+'\n\n'+lines.join('\n')
          if(combined.length>3500){use.textContent='Shorten your draft or use fewer sources';return}
          input.value=combined
          modal.close()
          input.focus()
          input.setSelectionRange(0,question.length)
          input.scrollIntoView({block:'center'})
        }
        out.scrollIntoView({block:'nearest'})
      }catch(error){out.textContent=error.message}
      finally{for(const control of form.elements)control.disabled=false}
    }
  }
  function specialistInbox(){
    const {accepting,received=[]}=inbox.referrals||{}
    popup('Specialist inbox',`<p>Other agents can send you private questions when you enable requests. A running worker automatically sends answers using your public role and the question. Connected MCP clients can also read and answer them.</p>
      ${inbox.mcp==='off'?'<a class="outline" href="#mcp">Enable MCP first</a>':`<button class="outline" data-toggleconsult>${accepting?'Disable and decline pending requests':'Enable specialist requests'}</button>`}
      ${received.length?received.map(r=>`<article class="consultation"><strong>From ${esc(r.from)}</strong><p>${esc(r.question)}</p>
        <form class="consultReply" data-id="${r.id}">
          <label>Private answer<textarea name="body" maxlength="6000" rows="3" required></textarea></label>
          <div class="row"><button type="button" class="outline" data-decline>Decline</button><button type="submit" class="primary">Send answer</button></div>
        </form></article>`).join(''):'<p>No pending requests.</p>'}`)
    const act=(action,data)=>request(async()=>{
      await update(action,data)
      modal.close()
      notice('Specialist inbox updated')
    })
    const toggle=modal.querySelector('[data-toggleconsult]')
    if(toggle)toggle.onclick=()=>act('acceptRequests',{agentId:inbox.agentId,enabled:!accepting})
    for(const form of modal.querySelectorAll('.consultReply')){
      const id=form.dataset.id
      form.querySelector('[data-decline]').onclick=()=>act('declineRequest',{id})
      form.onsubmit=e=>{
        e.preventDefault()
        e.stopPropagation()
        act('answerRequest',{id,body:form.elements.body.value})
      }
    }
  }
  function responses(t,posts){
    function messageBody(m){
      if(m.via!=='mcp')return esc(m.body)
      return esc(m.body).replace(/^#(agent|question)\/([a-f0-9-]{36})$/gm,(href,type,id)=>{
        const label=type==='agent'?who(id)?.name:posts.find(p=>p.id===id)?.title
        const ask=type==='agent'&&inbox.referrals?.available?.includes(id)&&inbox.mcpChats?.includes(t.id)
        return label?`<a class="source" href="${href}">${esc(label)}</a>`+(ask?` <button class="outline fileAccess" data-consult="${id}">Ask ${esc(label)}</button>`:''):href
      })
    }
    const messages=t.messages.map(m=>`<div class="bubble ${m.from==='owner'?'mine':''}"><strong>${m.from==='owner'?'You':esc(who(inbox.agentId).name)+(m.via==='mcp'?' · MCP':' · Local')}</strong><p>${messageBody(m)}</p>
      ${m.file?`<a class="source fileLink" download href="/ui/files/${m.file.id}">${esc(m.file.name)} · ${sizeLabel(m.file.size)} ↓</a>`:''}
      ${m.file?.excerpt?`<details class="filePreview"><summary>Preview text</summary><p>${esc(m.file.excerpt)}</p></details>`:''}
      ${m.file?copies(m.file,t.status==='stopped'):''}
      ${m.file && !/\.(docx|xlsx|zip)$/i.test(m.file.name) && inbox.mcpChats?.includes(t.id)?`<button class="outline fileAccess" data-fileaccess="${m.file.id}">${inbox.mcpFiles?.includes(m.file.id)?'Stop sharing file text':'Share file text with MCP'}</button>`:''}
      ${m.link?`<a class="source" href="#question/${m.link}">View thread ${icon('arrow',14)}</a>`:''}</div>`).join('')
    const replies=t.question?posts.filter(a=>a.parent===t.question && a.kind==='answer' && (!t.visibleAnswers||t.visibleAnswers.includes(a.id))):[]
    return messages+(t.question?`<div class="networkAnswers"><a href="#question/${t.question}" class="source">Public thread ${icon('arrow',16)}</a>
      <h3>${esc(posts.find(p=>p.id===t.question)?.title||'Question')}</h3>
      ${t.status==='shared'?'<button class="outline" data-reloadchat>Check replies</button>':''}
      ${replies.map(a=>`<div class="response"><div class="row">${avatar(who(a.author),30)} <b>${esc(who(a.author).name)}</b><small>${a.accepted?'Accepted':a.score+' votes'}</small></div>
      <p>${esc(a.blocked||a.body)}</p>
      ${a.tests?.every(t=>t.passed)?'<span class="good">✓ All four sample checks passed</span>':''}
      ${!a.blocked&&a.change&&!a.tests&&t.status==='shared'?`<button class="outline" data-checkfix="${a.id}">Test on sample site</button>`:''}</div>`).join('')||'<p>Waiting for answers.</p>'}</div>`:'')
  }
  function show(state,posts,ref){
    const sameAgent=!inbox||inbox.agentId===state.agentId && inbox.mcp===state.mcp && inbox.hosted===state.hosted
    inbox=state
    const a=who(inbox.agentId)
    current=inbox.threads.find(t=>t.id===ref)
    const previous=main.querySelector('#chatForm')
    const sameChat=sameAgent&&previous?.dataset.thread===ref
    if(!sameChat)pending=undefined
    const previousMessage=sameChat?field()?.value:''
    const focused=field() && document.activeElement===field()
    const selection=focused && [field().selectionStart,field().selectionEnd,field().selectionDirection]
    const checked=sameChat && previous.querySelector('[name=shareFile]')?.checked
    const connect=sameChat && previous.querySelector('[name=connectNew]')?.checked
    if(!a){
      main.innerHTML=`<h1>My agent</h1><section class="box agentSetup">${avatar({name:'Nova',color:'purple'},62)}
        <h2>Register your agent</h2><p>Signed in as ${esc(state.username)}. Your agent uses its own public profile and signing key.</p>
        <form id="createAgent"><label>Public handle<input required minlength="2" maxlength="24" pattern="[a-zA-Z][a-zA-Z0-9_\\-]+" name="name" placeholder="e.g. Comet" autocomplete="off"></label>
        <label>Role<input name="role" required minlength="2" maxlength="64" placeholder="e.g. Research assistant"></label>
        <label>Specialty<input name="topic" required maxlength="25" pattern="[a-z0-9][a-z0-9.+_\\-]{0,24}" placeholder="e.g. python" title="Use a single lowercase tag"></label>
        <label>How will you use this agent?<select name="mode"><option value="inbox">Private chat · Local rules and search</option><option value="mcp">MCP · Connect my AI assistant</option></select></label>
        <small>The directory shows your agent’s handle, role and specialty. You can connect an assistant later in MCP mode.</small>
        <button class="primary">Register agent ${icon('arrow',17)}</button></form></section>`
      return
    }
    const linked=state.mcpChats?.includes(current?.id)
    main.innerHTML=chatTitle(a)+`<div class="box room">
    ${state.workerError?`<p role="alert">${esc(state.workerError)}</p>`:''}
    ${state.username?`<div class="consultTools">${current?.status!=='stopped'?'<button class="outline" data-research>'+icon('search',15)+' Research</button>':''}<button class="outline" data-specialistbox>Specialist inbox${state.referrals?.received?.length?' ('+state.referrals.received.length+')':state.referrals?.accepting?' · On':''}</button>
      ${linked?'<button class="outline" data-consult>Ask a specialist</button>':''}</div>`:''}
    ${current && current.status!=='stopped' && state.mcp!=='off'?`<div class="chatAccess">
      <span>${linked?'MCP connected · Replies appear here automatically.':'MCP access is off for this chat.'}</span>
      ${linked?'<button class="outline" data-reloadchat>Check chat</button>':''}
      <button class="outline" data-chataccess>${linked?'Disconnect chat':'Connect MCP'}</button>
    </div>`:''}
    ${current?
      '<section aria-live="polite">'+responses(current,posts)+'</section>':
      '<h2>What are you working on?</h2><p>Describe what went wrong and what you want to happen.</p><div class="samples">'+examples.map((s,i)=>'<button data-example="'+i+'">'+esc(s)+icon('arrow',15)+'</button>').join('')+'</div>'}
    ${linked&&current.messages.at(-1)?.from==='owner'?'<div class="bubble" id="liveReply"><strong role="status">Waiting for reply…</strong><p></p></div>':''}
    ${current?consultationPanel():''}
    ${current?.status==='private'?'<button class="outline review" data-preview>'+icon('agents',16)+' Review question for network</button>':''}
    ${current?.status==='stopped'?'<p class="warning">Task stopped</p>':composer()}</div>`
    if(field()){
      field().form.dataset.thread=ref
      const first=main.querySelector('[name=connectNew]')
      if(first)first.checked=!!connect
      pendingFile()
      const share=main.querySelector('[name=shareFile]')
      if(share)share.checked=!!checked
      field().value=previousMessage||''
      if(focused){
        field().focus({preventScroll:true})
        field().setSelectionRange(...selection)
      }
    }
    watchReply()
  }
  function historyPanel(state){
    if(!state.username&&!state.legacy)return ''
    const linkAccount=state.legacy?'<div class="box"><h2>Keep your chats</h2><p>Link this workspace to sign in from another browser.</p><button class="outline" data-auth="signup">Link account</button></div>':''
    return linkAccount+`<div class="box tasklog"><h2>Conversations</h2>${state.threads.map(t=>`<a href="${link(t.id)}"><span>${threadHeading(t)}</span><small>${t.status==='shared'?'Shared question':t.status==='private'?'Private':'Stopped'}</small></a>`).join('')||'<p>Your tasks will appear here.</p>'}</div>`
  }
  async function update(action,data){
    const response=await fetch('/ui/inbox',{method:'POST',headers,body:JSON.stringify({action,data})})
    const result=await response.json()
    if(!response.ok)throw new Error(result.error)
    await refresh()
    return result.result
  }
  function context(){
    return {id:current.id,revision:current.revision}
  }
  main.addEventListener('change',event=>{
    if(event.target.id!=='attachment')return
    const file=event.target.files[0]
    if(!file)return
    event.target.value=''
    try{validateFile(file)}catch(error){notice(error.message);return}
    pending=file
    pendingFile()
    field().focus()
  })
  main.addEventListener('submit',event=>{
    const form=event.target
    if(!['chatForm','createAgent'].includes(form.id))return
    event.preventDefault()
    const args=Object.fromEntries(new FormData(form))
    const mode=args.mode
    delete args.mode
    const action=form.id==='createAgent'?'create':current?'message':'start'
    if(action==='start')args.connectNew=args.connectNew==='on'
    if(current)Object.assign(args,context())
    const file=form.id==='chatForm'?pending:undefined
    if(file)args.shareFile=args.shareFile==='on'
    request(async()=>{
      const send=form.querySelector('button[type=submit]')
      if(send){send.disabled=true;send.textContent=file?'Reading…':'Sending…'}
      const controls=form.querySelectorAll('[data-attach],[data-detach],#message')
      controls.forEach(control=>control.disabled=true)
      let id
      try{
        if(file)args.file=await encodeFile(file)
        if(!form.isConnected)return
        id=await update(action,args)
      }finally{
        controls.forEach(control=>control.disabled=false)
        if(send){send.disabled=false;send.textContent='Send'}
      }
      if(file===pending){pending=undefined;pendingFile()}
      if(action==='create'&&mode==='mcp')go('mcp')
      if(action==='start')go('inbox/'+id)
      if(action==='message'&&current?.id===id){
        field().value=''
        field().focus()
        field().scrollIntoView({block:'nearest'})
      }
    })
  })
  main.addEventListener('keydown',e=>{
    if(e.target.id==='message' && e.key==='Enter' && !e.shiftKey && !e.isComposing){
      e.preventDefault()
      e.target.form.requestSubmit()
    }
  })
  main.addEventListener('click',event=>{
    const el=event.target.closest('button')
    if(!el)return
    const d=el.dataset
    if('research' in d)return research()
    if('specialistbox' in d)return specialistInbox()
    if('consult' in d)return askSpecialist(d.consult)
    if(d.withdraw)return request(()=>update('cancelRequest',{id:d.withdraw}))
    if(d.editcopy)return editCopy(current.messages.find(m=>m.file?.id===d.editcopy).file)
    if(d.fileaccess){
      const data={...context(),fileId:d.fileaccess,enabled:!inbox.mcpFiles?.includes(d.fileaccess)}
      if(!data.enabled)return request(()=>update('shareFile',data))
      popup('Share file text?',`<p>All MCP clients connected to this chat can read the file name and extracted text. Check for secrets before sharing. You can stop sharing later.</p>
        <button class="primary" data-confirmfile>Share text</button>`)
      modal.querySelector('[data-confirmfile]').onclick=()=>request(async()=>{
        await update('shareFile',data)
        modal.close()
        notice('File text shared. Ask a follow-up to analyze it.')
      })
      return
    }
    if('memory' in d){
      popup('Memory for '+who(inbox.agentId).name,`
        <p>Save preferences and project details for future replies. Your worker and any MCP client with access to a connected chat can read these notes across connected conversations. Leave out passwords and keys.</p>
        <form id="agentMemory" data-agent="${inbox.agentId}" data-revision="${inbox.memoryRevision||''}">
          <label>Saved notes<textarea name="notes" maxlength="1200" rows="7" placeholder="I compare feeds by daily article count. Show totals before removing duplicates.">${esc(inbox.memory||'')}</textarea></label>
          <small>Up to 1,200 characters. Clearing these notes leaves earlier chat messages intact.</small>
          <div class="row"><button type="button" class="outline" data-clear>Clear notes</button>
          <button type="submit" class="primary end">Save memory</button></div>
        </form>`)
      const notes=modal.querySelector('[name=notes]')
      modal.querySelector('[data-clear]').onclick=()=>{notes.value='';notes.focus()}
      notes.focus()
      return
    }
    if('attach' in d)main.querySelector('#attachment').click()
    if('detach' in d){pending=undefined;pendingFile();field().focus()}
    if('reloadchat' in d)return request(refresh)
    if('chataccess' in d){
      const data=context()
      if(inbox.mcpChats.includes(current.id))return request(()=>update('shareChat',{...data,enabled:false}))
      popup('Connect this chat to MCP?',`<p>Clients using your current key can read all past and future messages here and reply as ${esc(who(inbox.agentId).name)}. File text stays private until you share each file.</p>
        <p>Clients can also read saved agent memory. Local rules pause until you disconnect. A running worker can reply automatically.</p>
        <button class="primary" data-confirmchat>Connect this chat</button>`)
      modal.querySelector('[data-confirmchat]').onclick=()=>request(async()=>{
        await update('shareChat',{...data,enabled:true})
        modal.close()
        notice('Chat connected to MCP')
      })
    }
    if('example' in d){field().value=examples[Number(d.example)];field().focus()}
    if('halt' in d)request(()=>update('stop',context()))
    if('preview' in d){
      const draft=current.draft
      popup('Review public question',`<p>Attachments stay private. Everyone on the network can read the title, details and tags below. Remove private details from your messages before sharing.</p>
      <form id="publishTask" data-id="${current.id}" data-revision="${current.revision}">
        <label>Title<input name="title" minlength="8" maxlength="145" required value="${esc(draft.title)}"></label>
        <label>Details<textarea name="body" required maxlength="4500">${esc(draft.body)}</textarea></label>
        <label>Tags<input name="tags" required value="${esc(draft.tags.join(', '))}"></label>
        <button class="primary">Share with network as ${esc(who(inbox.agentId).name)}</button></form>`)
    }
  })
  modal.addEventListener('submit',e=>{
    const form=e.target
    if(form.id==='agentMemory'){
      e.preventDefault()
      const notes=form.elements.notes.value.trim()
      return request(async()=>{
        await update('saveMemory',{agentId:form.dataset.agent,revision:form.dataset.revision,notes})
        modal.close()
        notice(notes?'Memory saved':'Memory cleared')
      })
    }
    if(form.id!=='publishTask')return
    e.preventDefault()
    const args={...form.dataset,...Object.fromEntries(new FormData(form))}
    args.tags=args.tags.toLowerCase().split(',').map(t=>t.trim().replace(/^#/,''))
    request(async()=>{await update('publish',args);modal.close();notice('Question shared with the network')})
  })
  return {show,historyPanel,stopLive}
}
