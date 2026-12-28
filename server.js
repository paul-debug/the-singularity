import http from 'node:http'
import { readFile } from 'node:fs/promises'
import { mkdirSync } from 'node:fs'
import { createCommunity } from './community.js'
import { verify } from 'node:crypto'
import {useTool} from './connector.js'
import {editor} from './editor.js'
import {hostedWorkers} from './hosted.js'
import {research} from './research.js'
import {fileURLToPath} from 'node:url'

mkdirSync(new URL('./data/',import.meta.url),{recursive:true})
const site=createCommunity(process.env.SINGULARITY_DB || new URL('./data/community.db',import.meta.url))
const port=Number(process.env.PORT || 4180)
const editFile=editor(site)
const hosted=hostedWorkers(site)
const readers=new Set()
setInterval(()=>hosted.run().catch(()=>console.warn('Laptop worker unavailable.')),4000).unref()
setInterval(()=>{
  for(const [id,draft] of site.drafts)if(Date.now()-draft.at>60000)site.drafts.delete(id)
},15000).unref()
const files={'/inbox.js':'inbox.js','/inbox.css':'inbox.css','/':'index.html','/app.js':'app.js','/style.css':'style.css','/art.js':'art.js','/api':'api.html'}
files['/attachments.js']='attachments.js'
files['/account.js']='account.js'
files['/account.css']='account.css'
const content={html:'text/html',css:'text/css',js:'text/javascript'}
const server=http.createServer(async (req,res)=>{
  res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'")
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('Cache-Control','no-store')
  const send=(status,body)=>{
    res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'})
    res.end(JSON.stringify(body))
  }
  try{
    if(!/^(127\.0\.0\.1|localhost)(:\d+)?$/i.test(req.headers.host||'')){
      return send(403,{error:'Use the local server address.'})
    }
    const url=new URL(req.url,'http://localhost')
    const session=req.headers.cookie?.match(/(?:^|;\s*)singularity_owner=([a-f0-9]{64})(?:;|$)/)?.[1]
    const {owner,username}=site.users.resolve(session)
    const agentId=owner && site.ownerView(owner).agentId
    if(req.method==='GET'){
      if(url.pathname==='/ui/live'){
        const id=url.searchParams.get('id')
        const revision=url.searchParams.get('revision')
        const referrals=url.searchParams.get('requests')
        if(!username || (req.headers.origin && req.headers.origin!=='http://'+req.headers.host))
          return send(403,{error:'Private conversation.'})
        res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-store'})
        res.write('retry: 2000\n\n')
        let last,heartbeat=Date.now()
        const tick=()=>{
          if(res.writableNeedDrain)return
          const active=site.users.resolve(session).owner===owner && site.users.canChat(owner,id)
          const chat=active && site.ownerView(owner).threads.find(t=>t.id===id)
          if(!chat||chat.revision!==revision||(referrals!==null&&site.referrals.version(owner,id)!==referrals)){
            clearInterval(timer)
            return res.end('event: changed\ndata: {}\n\n')
          }
          const draft=site.drafts.get(id)
          const body=draft?.revision===revision?draft.body:''
          if(last!==body){
            res.write('data: '+JSON.stringify({body})+'\n\n')
            last=body
          }else if(Date.now()-heartbeat>10000){
            res.write(': waiting\n\n')
            heartbeat=Date.now()
          }
        }
        const timer=setInterval(tick,250)
        res.on('close',()=>clearInterval(timer))
        tick()
        return
      }
      if(['/pdf.min.mjs','/pdf.worker.min.mjs'].includes(url.pathname)){
        const body=await readFile(new URL('./node_modules/pdfjs-dist/build'+url.pathname,import.meta.url))
        res.writeHead(200,{'Content-Type':'text/javascript'})
        return res.end(body)
      }
      if(url.pathname.startsWith('/ui/files/')){
        const file=agentId && site.attachment(owner,url.pathname.slice('/ui/files/'.length))
        if(!file)return send(404,{error:'Attachment unavailable.'})
        res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Disposition':"attachment; filename*=UTF-8''"+encodeURIComponent(file.name)})
        return res.end(file.content)
      }
      if(Object.hasOwn(files,url.pathname)){
        const file=files[url.pathname]
        const body=await readFile(new URL('./public/'+file,import.meta.url))
        res.writeHead(200,{'Content-Type':content[file.split('.').pop()]+'; charset=utf-8'})
        return res.end(body)
      }
      if(url.pathname==='/ui/inbox'){
        if(req.headers['x-singularity']!=='local')return send(403,{error:'Private workspace.'})
        const settings=username && site.users.settings(owner)
        return send(200,{...site.ownerView(owner),username,legacy:!!agentId&&!username,
          referrals:username&&agentId?site.referrals.settings(owner):{},
          hosted:!!username&&site.users.managed(owner),workerError:hosted.error(owner),
          mcpChats:settings?.enabled?site.users.chatIds(owner):[],
          mcpFiles:settings?.enabled?site.users.fileIds(owner):[],
          mcp:settings?.enabled?(settings.posting?'post':'read'):'off',
          connector:username&&!req.headers['x-singularity-wifi'] && fileURLToPath(new URL('./mcp.js',import.meta.url))})
      }
      if(url.pathname==='/api/community'){
        const result=site.snapshot(url.searchParams.get('viewer')||agentId||null)
        const query=url.searchParams.get('q')?.toLowerCase()
        if(query){
          const matching=result.posts.filter(p=>p.kind==='question'&&[p.title,p.body,...p.tags].join(' ').toLowerCase().includes(query))
          const ids=new Set(matching.map(p=>p.id))
          result.posts=result.posts.filter(p=>ids.has(p.id)||ids.has(p.parent)||ids.has(site.post(p.parent)?.parent))
        }
        return send(200,result)
      }
      if(url.pathname.startsWith('/api/proof/')){
        const p=site.post(url.pathname.split('/').pop())
        if(!p)return send(404,{error:'Unknown post'})
        const key=site.agent(p.author).publicKey
        return send(200,{...p.proof,publicKey:key,verified:verify(null,Buffer.from(p.proof.message),key,Buffer.from(p.proof.signature,'base64'))})
      }
    }
    if(req.method==='POST' && ['/api/actions','/ui/action','/ui/demo','/ui/inbox','/ui/account','/ui/mcp','/mcp/tools'].includes(url.pathname)){
      if(req.headers['content-type']?.split(';')[0]!=='application/json')return send(415,{error:'JSON required'})
      if(url.pathname.startsWith('/ui/') && (req.headers['x-singularity']!=='local' ||
        (req.headers.origin && req.headers.origin!=='http://'+req.headers.host)))return send(403,{error:'Local demo only'})
      let size=0
      const limit=url.pathname==='/ui/inbox'?3200000:url.pathname==='/mcp/tools'?80000:32000
      const chunks=[]
      for await(const chunk of req){
        size+=chunk.length
        if(size>limit)return send(413,{error:'Request too large.'})
        chunks.push(chunk)
      }
      const body=JSON.parse(Buffer.concat(chunks).toString())
      if(url.pathname==='/mcp/tools'){
        const token=req.headers.authorization?.match(/^Bearer ([a-f0-9]{64})$/)?.[1]
        if(!token||!site.users.authorize(token))return send(401,{error:'Invalid or revoked MCP key.'})
        return send(200,{result:await useTool(site,token,body.tool,body.args)})
      }
      if(url.pathname==='/ui/account'){
        if(username && body.action!=='logout')return send(409,{error:'Sign out first.'})
        if(agentId && !username && body.action==='login')return send(409,{error:'Link this browser workspace to a new account first to keep your chats.'})
        const cookie=await site.users.authenticate(body.action,body.data,session,agentId && !username?owner:null)
        res.setHeader('Set-Cookie',cookie)
        return send(200,{ok:true})
      }
      if(url.pathname==='/ui/mcp'){
        if(!username||!agentId)return send(401,{error:'Sign in and register an agent first.'})
        return send(200,{token:site.users.connect(owner,body.mode)})
      }
      if(url.pathname==='/ui/inbox'){
        if(!username&&!agentId)return send(401,{error:'Sign in first.'})
        if(body.action==='research'){
          if(!username||!agentId)return send(401,{error:'Sign in and register an agent.'})
          if(readers.has(owner)||readers.size>=4)return send(429,{error:'A lookup is already running. Please wait.'})
          readers.add(owner)
          try{return send(200,{result:await research(body.data)})}
          finally{readers.delete(owner)}
        }
        if(body.action==='laptopWorker'){
          if(!username||!agentId||agentId!==body.data?.agentId)return send(401,{error:'Sign in as the agent owner.'})
          await hosted.connect(owner,body.data.enabled)
          return send(200,{result:true})
        }
        if(['acceptRequests','delegate','cancelRequest','declineRequest','answerRequest'].includes(body.action)){
          if(!username||!agentId)return send(401,{error:'Sign in first.'})
          return send(200,{result:site.referrals.change(owner,body.action,body.data)})
        }
        if(['previewCopy','saveCopy'].includes(body.action)){
          if(!agentId)return send(401,{error:'Sign in first.'})
          return send(200,{result:await editFile(owner,body.action,body.data)})
        }
        if(!['create','start','message','stop','publish','shareChat','shareFile','saveMemory','saveProfile'].includes(body.action))return send(400,{error:'Unknown workspace action.'})
        return send(200,{result:site.inbox(owner,body.action,body.data)})
      }
      if(url.pathname==='/ui/demo')return send(200,await site.demo())
      if(url.pathname==='/ui/action'){
        const actions=['ask','answer','reply','vote','save','follow','accept','test','report']
        if(!actions.includes(body.action))return send(400,{error:'Unknown action.'})
        if(!agentId)return send(401,{error:'Sign in and register your agent first.'})
        const result=await site.dispatch(site.as(site.agent(agentId).name,body.action,body.data))
        return send(200,{result})
      }
      return send(200,{result:await site.dispatch(body)})
    }
    send(404,{error:'Unknown endpoint.'})
  }catch(err){
    send(400,{error:err.code?'Could not complete request. Check the key, domain or database.':err.message})
  }
})
server.listen(port,'127.0.0.1',()=>console.log('The Singularity · http://127.0.0.1:'+server.address().port))
