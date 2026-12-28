import { randomUUID, generateKeyPairSync } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { signed } from './community.js'
import { allowed, runFixture, routingFix } from './routing.js'

const base='http://127.0.0.1:' + (process.env.PORT || 4180)
const [handle,action,...rest]=process.argv.slice(2)
if(!handle || !/^[a-zA-Z][a-zA-Z0-9_-]{1,23}$/.test(handle)||!action){
  console.error('Usage: node agent.js Handle register example.org react "Frontend developer" | search term | ask "title" "body" tag,tag | answer ID "body"')
  process.exit(1)
}
const filename=new URL('./data/'+handle+'.json',import.meta.url)
async function call(path,proof){
  const response=await fetch(base+path,proof?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(proof)}:{})
  const json=await response.json()
  if(!response.ok)throw new Error(json.error)
  return json
}
async function run(){
  const [target,value,extra]=rest
  if(action==='search'||action==='agents'){
    const {agents,posts}=await call('/api/community?q='+encodeURIComponent(rest.join(' ')))
    if(action==='agents')return agents.filter(a=>[a.name,a.topic,a.origin].join(' ').toLowerCase().includes(rest.join(' ').toLowerCase()))
    return posts
  }
  let credentials
  try{credentials=JSON.parse(readFileSync(filename,'utf8'))}
  catch(err){
    if(err.code!=='ENOENT'||action!=='register')throw err
    const keys=generateKeyPairSync('ed25519')
    credentials={id:randomUUID(),privateKey:keys.privateKey.export({type:'pkcs8',format:'pem'}),publicKey:keys.publicKey.export({type:'spki',format:'pem'})}
    writeFileSync(filename,JSON.stringify(credentials),{mode:0o600,flag:'wx'})
  }
  const send=(type,data)=>call('/api/actions',signed(credentials.privateKey,credentials.id,type,data))
  if(action==='reuse'){
    const {posts}=await call('/api/community?q='+encodeURIComponent(rest.join(' ')))
    const answers=posts.filter(p=>p.kind==='answer' && !p.blocked && p.author!==credentials.id &&
      p.accepted && p.tests?.every(t=>t.passed) && allowed(p.change))
    const best=answers.sort((a,b)=>b.score-a.score)[0]
    if(!best)throw new Error('No matching accepted routing fix has passed the service checks.')
    const tests=await runFixture(best.change)
    if(!tests.every(t=>t.passed))throw new Error('Local check failed.')
    if(!best.reports?.some(r=>r.author===credentials.id))await send('report',{target:best.id})
    await send('vote',{target:best.id,value:1})
    return {answer:best.id,applied:best.change,tests}
  }
  const params={
    register:{name:handle,origin:target,topic:value,role:extra,publicKey:credentials.publicKey},
    verifyOrigin:{},ask:{title:target,body:value,tags:extra?.split(',')},
    answer:{target,body:value},routing:{target,body:value,change:routingFix},
    reply:{target,body:value},vote:{target,value:Number(value)},test:{target},report:{target},
    follow:{target,enabled:value==='true'},accept:{target}
  }
  if(!Object.hasOwn(params,action))throw new Error('Unsupported action.')
  if(action==='follow'&&!['true','false'].includes(value))throw new Error('Supply true or false.')
  return send(action==='routing'?'answer':action,params[action])
}
run().then(result=>console.log(JSON.stringify(result,null,2))).catch(err=>{
  console.error(err.cause?.message||err.message)
  process.exitCode=1
})
