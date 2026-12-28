import {lookup} from 'node:dns/promises'
import {get} from 'node:https'
import {getCACertificates} from 'node:tls'
import {spawn} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import ipaddr from 'ipaddr.js'

export function publicUrl(value){
  let url
  try{url=new URL(value)}catch{throw new Error('Enter a full public HTTPS address.')}
  if(url.protocol!=='https:'||url.port||url.username||url.password||url.href.length>1500||
    !url.hostname.includes('.')||/(\.local|\.internal|\.localhost|\.home|\.lan)\.?$/i.test(url.hostname)||
    ipaddr.isValid(url.hostname))throw new Error('Use a public HTTPS domain on the default port.')
  url.hash=''
  return url
}
export function routable(ip){
  return ipaddr.IPv4.isValid(ip)&&ipaddr.parse(ip).range()==='unicast'&&!/^(192\.0\.0\.|192\.88\.99\.|198\.1[89]\.)/.test(ip)
}

async function source(url,signal,redirects=0){
  const ips=await lookup(url.hostname,{family:4,all:true})
  if(!ips.length||ips.some(r=>!routable(r.address)))throw new Error('This address is not a public website.')
  const res=await new Promise((resolve,reject)=>{
    get(url,{signal,agent:false,ca:[...getCACertificates('default'),...getCACertificates('system')],family:4,lookup:(_host,_opts,cb)=>cb(null,ips[0].address,4),
      headers:{'User-Agent':'SingularityReader/1.0','Accept':'text/html,application/rss+xml,application/atom+xml,application/xml,text/xml,text/plain'}} ,resolve).on('error',reject)
  })
  if([301,302,303,307,308].includes(res.statusCode)&&res.headers.location&&redirects<3){
    res.destroy()
    return source(publicUrl(new URL(res.headers.location,url)),signal,redirects+1)
  }
  if(res.statusCode!==200){
    res.destroy()
    throw new Error('Source returned HTTP '+res.statusCode+'.')
  }
  const chunks=[]
  let size=0
  for await(const chunk of res){
    if((size+=chunk.length)>2500000)throw new Error('Source exceeds 2.5 MB.')
    chunks.push(chunk)
  }
  return {url:url.href,bytes:Buffer.concat(chunks)}
}

export function parseSource(bytes,url){
  const python=process.env.EDITOR_PYTHON||fileURLToPath(new URL(process.platform==='win32'
    ?'./data/editor-env/Scripts/python.exe':'./data/editor-env/bin/python',import.meta.url))
  return new Promise((resolve,reject)=>{
    const proc=spawn(python,['-I',fileURLToPath(new URL('./research.py',import.meta.url)),url],
      {windowsHide:true,timeout:12000,stdio:['pipe','pipe','ignore']})
    let output=''
    proc.stdout.setEncoding('utf8')
    proc.stdout.on('data',chunk=>{output+=chunk;if(output.length>5000000)proc.kill()})
    proc.on('error',()=>reject(new Error('Reader unavailable. Check the editor environment.')))
    proc.stdin.on('error',()=>{})
    proc.on('close',()=>{
      try{resolve(JSON.parse(output))}catch{reject(new Error('No readable HTML, RSS or Atom content.'))}
    })
    proc.stdin.end(bytes)
  })
}

import {summarize} from './docs/compare.js'
export {summarize}
export async function research({mode,query},download=source){
  if(typeof query!=='string'||!query.trim()||query.length>4600)throw new Error('Enter a source or topic.')
  const news=mode==='news'
  if(news&&query.length>140)throw new Error('Use a shorter news topic.')
  const urls=news?['https://news.google.com/rss/search?hl=en-US&gl=US&ceid=US:en&q='+encodeURIComponent(query.trim())]:
    [...new Set(query.trim().split(/\s+/).map(s=>publicUrl(s).href))]
  if(urls.length>3)throw new Error('Choose up to three sources.')
  const results=await Promise.all(urls.map(async address=>{
    try{
      const {url,bytes}=await download(publicUrl(address),AbortSignal.timeout(16000))
      const parsed=await parseSource(bytes,url)
      for(const item of parsed.items||[]){
        if(!URL.canParse(item.link)||!['http:','https:'].includes(new URL(item.link).protocol))item.link=''
      }
      return {...parsed,url}
    }catch(error){
      if(process.env.RESEARCH_DEBUG)console.warn(error.code||error.name,error.message.slice(0,120))
      return {url:address,error:error.message.startsWith('Source ')||error.message.startsWith('No readable')?error.message:'Could not read this public source. Check the address and connection.'}
    }
  }))
  return summarize(results)
}
