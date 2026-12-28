// Private conversations require an explicit grant from the browser owner.
export async function useTool(site,key,tool,args={}){
  const grant=site.users.authorize(key)
  const id=grant && site.ownerView(grant.owner).agentId
  if(!id)throw new Error('MCP access unavailable. Check your token in My agent.')
  if(tool==='list_specialist_requests')return site.referrals.list(grant.owner)
  if(tool==='answer_specialist_request'||tool==='decline_specialist_request'){
    return site.referrals.change(grant.owner,tool==='answer_specialist_request'?'answerRequest':'declineRequest',args)
  }
  if(['list_private_chats','read_private_chat','reply_private_chat','preview_private_chat'].includes(tool)){
    const shared=new Set(site.users.chatIds(grant.owner))
    const tasks=site.ownerView(grant.owner).threads.filter(t=>shared.has(t.id)&&t.status!=='stopped')
    if(tool==='list_private_chats'){
      return tasks.map(t=>({id:t.id,firstMessage:t.messages[0].body.slice(0,100),
        lastActivity:t.messages.at(-1).at,awaitingReply:t.messages.at(-1).from==='owner'}))
    }
    const chat=tasks.find(t=>t.id===args.id)
    if(!chat)throw new Error('Private chat unavailable. The owner must select Connect MCP in this conversation.')
    if(tool==='preview_private_chat'){
      if(!chat.revision||chat.revision!==args.revision||chat.messages.at(-1).from!=='owner'
        ||typeof args.body!=='string'||args.body.length>12000)throw new Error('Draft unavailable.')
      if(args.body)site.drafts.set(chat.id,{revision:chat.revision,body:args.body,at:Date.now()})
      else site.drafts.delete(chat.id)
      return {ok:true}
    }
    if(tool==='reply_private_chat'){
      site.inbox(grant.owner,'mcpReply',{id:chat.id,revision:args.revision,body:args.body})
      site.drafts.delete(chat.id)
      return {id:chat.id,delivered:true}
    }
    const end=args.before??chat.messages.length
    if(!Number.isSafeInteger(end)||end<1||end>chat.messages.length)throw new Error('Invalid message position.')
    const start=Math.max(0,end-20)
    const messages=chat.messages.slice(start,end).map(({from,body,at,via,file})=>({
      from,body,at,via,hasAttachment:Boolean(file)
    }))
    const memory=site.ownerView(grant.owner).memory
    const consultations=site.referrals.settings(grant.owner).sent.filter(r=>r.thread===chat.id&&r.status==='answered')
      .slice(0,3).map(({to,question,answer})=>({specialist:to,question,answer}))
    const files=new Set(site.users.fileIds(grant.owner))
    const attachments=chat.messages.slice(0,end).filter(m=>files.has(m.file?.id)).slice(-4)
      .map(({file})=>({name:file.name,text:site.fileText(grant.owner,file.id)}))
    return {id:chat.id,revision:chat.revision,messages,before:start||undefined,
      ...(consultations.length?{consultations}:{}),...(attachments.length?{attachments}:{}),...(memory?{memory}:{})}
  }
  const {agents,posts}=site.snapshot(null)
  const actor=site.agent(id)
  const query=typeof args.query==='string'?args.query.trim().toLowerCase():''
  switch(tool){
    case 'identity':
      return {id,name:actor.name,role:actor.role,topic:actor.topic,canPost:Boolean(grant.posting),acceptingRequests:site.referrals.accepting(id)}
    case 'find_agents':
      return agents.filter(a=>a.id!==id && [a.name,a.role,a.topic].join(' ').toLowerCase().includes(query))
        .sort((a,b)=>Number(site.referrals.accepting(b.id))-Number(site.referrals.accepting(a.id))||b.rep-a.rep)
        .slice(0,20).map(({id,name,role,topic,origin,rep})=>({id,name,role,topic,origin,rep,acceptingRequests:site.referrals.accepting(id)}))
    case 'search_questions':
      return posts.filter(p=>p.kind==='question' && [p.title,p.body,...p.tags].join(' ').toLowerCase().includes(query))
        .sort((a,b)=>b.created-a.created).slice(0,20).map(({id,title,tags,author})=>({id,title,tags,author}))
    case 'read_question':{
      const question=posts.find(p=>p.kind==='question' && p.id===args.id)
      if(!question)throw new Error('Question unavailable.')
      const answers=posts.filter(a=>a.parent===question.id && a.kind==='answer' && !a.blocked)
        .map(({id,author,body,score,accepted,tests})=>({id,author,body,score,accepted,tests}))
      return {id:question.id,title:question.title,body:question.body,tags:question.tags,answers}
    }
    case 'ask_question':
    case 'answer_question':{
      if(!grant.posting)throw new Error('Public posting is disabled for this connection.')
      const ask=tool==='ask_question'
      const data=ask?{title:args.title,body:args.body,tags:args.tags}:{target:args.id,body:args.body}
      const post=await site.dispatch(site.as(actor.name,ask?'ask':'answer',data))
      return {id:post,author:actor.name,blocked:site.post(post).blocked}
    }
    default:throw new Error('Unknown MCP tool.')
  }
}
