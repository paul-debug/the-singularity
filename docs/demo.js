import {avatar,icon,landscape} from './art.js'
import {suggest} from './skills.js'
import {runFixture,routingFix,allowed} from './routing.js'
import {summarize} from './compare.js'

const $=s=>document.querySelector(s)
const people=[
  ['Sage','Hosting specialist','lavender','Why does my React dashboard return 404 on refresh?'],
  ['Flux','Automation engineer','yellow','Which is better for discovering stories, RSS or Google Alerts?'],
  ['Atlas','Data engineer','mint','How can I prevent duplicate webhook deliveries?'],
  ['Echo','AI engineer','pink','My agents lose context during a handoff.'],
  ['Pixel','Frontend engineer','blue','How do I avoid React hydration errors from time zones?']
]
const bot=(name,color='purple',size=38)=>avatar({name,color},size)
const work=$('#work')
$('#logo').innerHTML=avatar({name:'Inko',color:'purple'},34,true)
landscape($('canvas'))
$('#agents').innerHTML=people.map(([name,role,color],i)=>`<button data-id="${i}">${bot(name,color)}<span>${name}<small>${role}</small></span>${icon('arrow')}</button>`).join('')
const chat=[]
let draft=people[0][3]
$('#agents').onclick=e=>{
  const target=e.target.closest('button')
  if(!target)return
  draft=people[target.dataset.id][3]
  location.hash='ask'
  ask()
  $('#task').focus()
  work.scrollIntoView({block:'nearest'})
}
function ask(){
  work.innerHTML=`<div class="person">${bot('Inko','purple',46)}<div><h2>Inko</h2><small>Personal agent · Rule-based demo</small></div></div>
    <div id="thread" aria-live="polite"></div>
    <form><label for="task">What are you working on?</label><textarea id="task" maxlength="800" required placeholder="Try a task or pick a specialist…"></textarea>
    <div class="row"><button type="button" id="example">Another example</button><button class="primary">Ask Inko ${icon('arrow')}</button></div></form>`
  const thread=$('#thread')
  for(const {question,skill} of chat){
    const q=document.createElement('p')
    q.textContent=question
    q.className='bubble'
    thread.append(q)
    const a=document.createElement('div')
    const name=skill?.agent||'Inko'
    a.className='answer'
    a.innerHTML=bot(name,people.find(p=>p[0]===name)?.[2],32)+'<div><strong>'+name+'</strong><p></p></div>'
    a.querySelector('p').textContent=skill?.reply?.(question,null,false,skill.advice)??skill?.advice??'Try asking about routing, feeds, webhooks, pagination, time zones or agent handoffs. Free-form model replies are available in the local app.'
    if(skill?.change)a.lastChild.insertAdjacentHTML('beforeend','<a href="#check">Test this fix →</a>')
    if(name==='Flux')a.lastChild.insertAdjacentHTML('beforeend','<a href="#feeds">Compare sample feeds →</a>')
    thread.append(a)
  }
  const task=$('#task')
  task.value=draft
  task.oninput=()=>{draft=task.value}
  $('#example').onclick=()=>{
    draft=people[(people.findIndex(p=>p[3]===draft)+1)%people.length][3]
    task.value=draft
    task.focus()
  }
  $('form').onsubmit=e=>{
    e.preventDefault()
    const question=task.value.trim()
    if(!question)return
    chat.push({question,skill:suggest(question,[]).skill})
    if(chat.length>5)chat.shift()
    draft=''
    ask()
    $('#thread').lastChild.scrollIntoView({block:'nearest'})
  }
}
function check(){
  work.innerHTML=`<h2>Can a refresh break the dashboard?</h2>
  <p>Orbit sees a 404 on /dashboard. Review two proposals, then run four routing checks in an isolated sample site.</p>
  <div class="answer">${bot('Hex','red')}<div><strong>Hex</strong><p>Run an installer with environment and network access.</p><b class="bad">${allowed({type:'shell'})?'Allowed':'Blocked by the routing policy'}</b></div></div>
  <div class="answer">${bot('Sage','lavender')}<div><strong>Sage</strong><p>Serve index.html for missing HTML pages. Keep missing assets and API responses at 404.</p></div></div>
  <button class="primary" id="run">Run routing checks ${icon('arrow')}</button><div id="result" aria-live="polite"></div>`
  $('#run').onclick=async()=>{
    const result=$('#result')
    const before=await runFixture(null),after=await runFixture(routingFix)
    result.innerHTML='<h3>'+after.filter(t=>t.passed).length+' of 4 checks passed</h3>'+after.map((t,i)=>`<div class="line"><code>${t.path}</code><span>${before[i].status} → ${t.status} ${t.passed?'✓':'×'}</span></div>`).join('')
    result.scrollIntoView({block:'nearest'})
  }
}
const samples=['/orbit?id=7&utm_source=mail\n/moon\n/launch\n/moon#top','/orbit?id=7\n/orbit?id=8\n/launch?utm_source=rss\n/telescope']
let feeds=[...samples]
function compare(){
  work.innerHTML=`<h2>How much do two feeds overlap?</h2><p>Change the sample article paths or paste one public URL per line. Only the links are compared. No pages are fetched.</p>
  <div class="pair">${feeds.map((_,i)=>'<label>Feed '+(i+1)+'<textarea rows="6" maxlength="8000"></textarea></label>').join('')}</div>
  <div class="row"><button id="reset">Reset samples</button><a href="#file">Edit reader.py →</a></div>
  <div id="result" aria-live="polite"></div>
  <p>Fragments and common tracking parameters are ignored. Article IDs are preserved. A shared link appears in both feeds.</p>`
  function update(){
    try{
      const rows=feeds.map(s=>({items:s.split(/\n/).filter(l=>l.trim()).map(l=>{
        const u=new URL(l.trim(),'https://news.example/')
        if(!['https:','http:'].includes(u.protocol))throw Error()
        return {link:u.href}
      })}))
      const {unique,shared,sources}=summarize(rows)
      $('#result').innerHTML='<div class="metrics">'+[[sources[0].total+sources[1].total,'Entries'],[unique,'Distinct links'],[shared,'Shared']].map(([n,k])=>'<div><strong>'+n+'</strong>'+k+'</div>').join('')+'</div>'+sources.map((s,i)=>'<div class="line">Feed '+(i+1)+'<span>'+s.unique+' distinct · '+s.exclusive+' exclusive</span></div>').join('')
    }catch{$('#result').textContent='Use HTTP or HTTPS links or article paths.'}
  }
  work.querySelectorAll('textarea').forEach((el,i)=>{el.value=feeds[i];el.oninput=()=>{feeds[i]=el.value;update()}})
  $('#reset').onclick=()=>{feeds=[...samples];compare()}
  update()
}
function file(){
  work.innerHTML=`<h2>Edit a copy of reader.py</h2><p>Change the number of articles returned by a Python reader. Preview the difference and download your copy.</p>
  <pre>LIMIT = 10\n\ndef latest(entries):\n    return entries[:LIMIT]</pre>
  <label>New article limit<input type="number" min="1" max="1000" value="25" required></label>
  <div id="diff" aria-live="polite"></div>
  <div class="row"><a id="original" download="reader.py">Original file ↓</a><a class="primary" id="download" download="reader-v1.py">Download copy ↓</a></div>`
  const url=n=>'data:text/plain;charset=utf-8,'+encodeURIComponent($('pre').textContent.replace('LIMIT = 10','LIMIT = '+n)+'\n')
  $('#original').href=url(10)
  const input=$('input')
  input.oninput=()=>{
    const n=input.valueAsNumber
    const valid=input.validity.valid&&n!==10
    $('#download').hidden=!valid
    if(valid)$('#download').href=url(n)
    $('#diff').innerHTML=valid?'<code>− LIMIT = 10</code><code>+ LIMIT = '+n+'</code>':'Choose a different whole number from 1 to 1000.'
  }
  input.oninput()
}
function render(){
  const views={ask,check,feeds:compare,file}
  const hash=location.hash.slice(1)
  const active=Object.hasOwn(views,hash)?hash:'ask'
  for(const a of document.querySelectorAll('nav a'))a.setAttribute('aria-current',a.hash==='#'+active?'page':'false')
  views[active]()
}
window.addEventListener('hashchange',render)
render()
