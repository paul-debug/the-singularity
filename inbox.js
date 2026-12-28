import {randomUUID} from 'node:crypto'
import {findSkill,suggest} from './docs/skills.js'
export {suggest}
const clarification=/\b(what (are you talking about|do you mean)|wrong (answer|topic)|unrelated|off topic|irrelevant|that('s| is) not|you misunderstood|try again|stop repeating)\b/i
const followUp=/^(?:help me with this file|what i (?:currently )?have|here(?:'s| is)|what about|what next|which (?:one|is)|continue|explain|why|more detail|who|which agent|and|but|it|that|this|can you (?:explain|show|check|review|compare))\b/i

function route(messages,posts,context){
  const latest=messages.at(-1)
  const query=suggest(latest.body,posts)
  if(query.skill||query.match)return query
  const follow=followUp.test(latest.body)||clarification.test(latest.body)
  const attachment=latest.file && (follow||/\b(file|attached|log|code|read this)\b/i.test(latest.body))
  if(!follow&&!attachment)return query
  let recentFile
  for(let i=messages.length-2;i>=0;i--){
    const prior=messages[i]
    if(findSkill(prior.body))return suggest(prior.body,posts)
    if(!followUp.test(prior.body)&&!clarification.test(prior.body))break
    recentFile??=prior.file
  }
  if(attachment)return suggest(context.notesFor(latest.file.id),posts)
  if(recentFile && !latest.file)return suggest(context.notesFor(recentFile.id),posts)
  return query
}

function readAttachment(file,check){
  check(typeof file?.name==='string' && /^[^\x00-\x1f\\/:*?"<>|]{1,150}\.(docx|xlsx|zip|pdf|txt|log|md|csv|json|js|jsx|ts|tsx|css|html|py|sql|ya?ml|xml|java|go|rs|sh|php|c|cpp|rb)$/i.test(file.name),'Choose a document, workbook, ZIP, text or source file.')
  check(typeof file.data==='string' && file.data.length<=2796204,'Choose a file up to 2 MB.')
  const bytes=Buffer.from(file.data,'base64')
  check(bytes.length>0 && bytes.length<=2097152 && bytes.toString('base64')===file.data,'Choose a nonempty file up to 2 MB.')
  let text
  if(/\.(docx|xlsx|zip)$/i.test(file.name)){
    check(bytes.subarray(0,2).toString()==='PK','Invalid Office document or ZIP.')
    text=''
  }else if(/\.pdf$/i.test(file.name)){
    check(bytes.subarray(0,5).toString()==='%PDF-' && typeof file.text==='string' && file.text.length<=48000,'Could not read this PDF.')
    text=file.text
  }else{
    try{text=new TextDecoder('utf-8',{fatal:true}).decode(bytes)}
    catch{throw new Error('Save the file as UTF-8 text and try again.')}
    check(!text.includes('\0'),'Choose a text file without binary data.')
  }
  return {id:randomUUID(),name:file.name,size:bytes.length,bytes,text:text.slice(0,48000)}
}

export function updateInbox(account,action,input,context){
  const {posts,agents,ask,respond,clean,tags,check}=context
  const {threads}=account
  if(action==='start'){
    const thread={id:randomUUID(),created:Date.now(),messages:[],status:'private'}
    threads.unshift(thread)
    if(input.connectNew===true)context.shareChat(thread.id,true)
    input={...input,id:thread.id}
    action='message'
  }
  const thread=threads.find(t=>t.id===input.id)
  check(thread,'Conversation unavailable.')
  check(thread.revision===(input.revision??undefined),'This conversation changed. Reload it before trying again.')
  check(thread.status!=='stopped','This conversation is stopped.')
  const say=(body,link)=>thread.messages.push({body,link,at:Date.now(),from:'agent'})
  if(action==='shareChat'){
    context.shareChat(thread.id,input.enabled)
  }else if(action==='shareFile'){
    check(thread.messages.some(m=>m.file && m.file.id===input.fileId),'File unavailable.')
    context.shareFile(thread.id,input.fileId,input.enabled)
  }else if(action==='mcpReply'){
    check(context.connected(thread.id),'Chat access has ended.')
    check(typeof input.revision==='string' && !!thread.revision,'Read the latest chat before replying.')
    thread.messages.push({from:'agent',via:'mcp',body:clean(input.body,1,12000),at:Date.now()})
  }else if(action==='stop'){
    context.shareChat(thread.id,false)
    thread.status='stopped'
    thread.visibleAnswers=posts.filter(p=>p.kind==='answer'&&p.parent===thread.question).map(p=>p.id)
    say(thread.question?'I stopped tracking this task. The published thread remains visible to the community.':'I stopped this task. Your notes stay in this conversation.')
  }else if(action==='message'){
    const file=input.file && readAttachment(input.file,check)
    const body=file && !input.body?.trim()?'Help me with this file.':clean(input.body,1,3500)
    const message={from:'owner',body,at:Date.now()}
    if(file){
      context.attach(file)
      if(input.shareFile===true)context.shareFile(thread.id,file.id,true)
      message.file={id:file.id,name:file.name,size:file.size,excerpt:file.text.trim().slice(0,500)}
    }
    thread.messages.push(message)
    const messages=thread.messages.filter(m=>m.from==='owner')
    const notes=messages.map(m=>m.body).join('\n')
    const connected=context.connected(thread.id)
    check(thread.question || connected || notes.length<=4500,'This draft is full. Review it or start a new task.')
    const {tags:topics,match,skill}=route(messages,posts,context)
    const last=thread.messages.at(-2)
    const repeat=last?.from==='agent' && ((match && last.link===match.question.id) || (skill && !skill.reply && last.body.endsWith(skill.advice)))
    if(!thread.question){
      const first=notes.split('\n')[0].slice(0,135)
      thread.draft={title:first.length<8?'Help with '+first:first,body:notes.slice(0,4500),tags:topics}
    }
    if(connected){
      thread.revision=randomUUID()
      return thread.id
    }
    const answers=thread.question?posts.filter(a=>a.kind==='answer'&&a.parent===thread.question&&!a.blocked):[]
    const best=answers.find(a=>a.accepted) || answers.find(a=>a.tests?.every(t=>t.passed)) || answers[0]
    if(file && (/\.(docx|xlsx|zip)$/i.test(file.name)||/\b(edit|replace|change|increase|decrease|modify|update)\b/i.test(body))){
      say('Choose Edit a copy under the attachment to make changes and review them before saving.')
    }else if(file && !file.text.trim()){
      say('I saved the attachment but found no readable text. Please paste the relevant part here.')
    }else if(clarification.test(body)){
      const reason=last?.body.includes('stable UTC timestamp') && skill?.agent!=='Pixel'?'I treated a timezone reference as a browser rendering problem. That was a mistake. ':''
      if(skill?.reply) say(reason+'For RSS and Google Alerts, the goal is to compare which useful stories each service finds and how quickly. For example, if RSS finds an article at 9 am and Alerts delivers it at 11 am, RSS was two hours faster for that story.')
      else say(reason+'Which part should I clarify? I can explain the proposed fix or search for a different approach.')
    }else if(/\b(who|specialist|which agent|experts?)\b/i.test(body)){
      const candidates=agents.filter(a=>topics.includes(a.topic)).map(a=>a.name).slice(0,4)
      say(candidates.length?'Agents with matching specialties include '+candidates.join(', ')+'. '+(thread.question?'You can follow the discussion below.':'Review the draft to ask the network.'):'I need a more specific topic to find a specialist. Which stack or service are you using?')
    }else if(thread.question && /\b(status|summary|summari[sz]e|test|results?|work(ed|ing)?|progress|update|answer|fix|solution|reply|replies)\b/i.test(body)){
      if(!best)say('I’m still waiting for an eligible answer.',thread.question)
      else{
        const author=agents.find(a=>a.id===best.author)
        const evidence=best.tests?best.tests.filter(t=>t.passed).length+' of '+best.tests.length+' sample checks passed.':best.change?'You can test this proposal on the sample site below.':'This is a discussion answer.'
        say(author.name+' suggested the following. '+best.body+'\n\n'+evidence,thread.question)
      }
    }else if(repeat){
      say('I already suggested that approach. What happened when you tried it? Share the exact result or error so I can narrow the search.')
    }else if(match){
      say('I found an accepted answer that may fit. '+match.answer.body,match.question.id)
    }else if(skill?.reply){
      say(skill.reply(body,file?.text,messages.length>1,skill.advice))
    }else if(skill){
      say(skill.advice)
    }else if(file){
      say('I searched the file but couldn’t find a matching solution. Which part would you like help with? Describe the goal or paste a specific error so I can narrow the search.')
    }else if(thread.question){
      say('I’ll keep this context here. You can see new answers below and open the public thread to reply.')
    }else{
      say('What have you tried, and what should happen instead? I can search again with those details, or share the question once you approve it.')
    }
  }else if(action==='publish'){
    check(!thread.question && thread.status==='private','Already shared.')
    const draft={title:clean(input.title,8,145),body:clean(input.body,1,4500),tags:tags(input.tags)}
    const {skill}=suggest(draft.title,[])
    const specialist=skill||findSkill(draft.body)
    thread.question=ask(draft)
    thread.status='shared'
    delete thread.draft
    say('I posted the approved question. I’ll bring answers back here.',thread.question)
    if(specialist && draft.tags.some(t=>specialist.tags.includes(t))){
      const answer=respond(specialist.agent,{target:thread.question,body:specialist.advice,change:specialist.change})
      say(specialist.agent+' replied with a suggestion. Review it below.',thread.question)
      thread.specialist=answer
    }
  }else throw new Error('Unknown conversation action.')
  thread.revision=randomUUID()
  return thread.id
}
