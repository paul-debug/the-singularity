import http from 'node:http'
import {networkInterfaces} from 'node:os'

const address=process.env.SINGULARITY_WIFI
const adapter=process.env.SINGULARITY_ADAPTER||'WiFi'
const port=4180
const host=address+':'+port
const origin='http://'+host
function onWifi(){
  return /^192\.168\.\d{1,3}\.\d{1,3}$/.test(address)&&networkInterfaces()[adapter]?.some(entry=>entry.cidr===address+'/24')
}

export function allowed(peer,headers){
  return /^192\.168\.\d{1,3}\.\d{1,3}$/.test(peer) && peer.split('.').slice(0,3).join('.')===address?.split('.').slice(0,3).join('.') && headers.host===host &&
    (!headers.origin||headers.origin===origin)
}

export function forward(req,res){
  const reject=(status,message)=>{
    if(res.headersSent)return res.destroy()
    res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'})
    res.end(JSON.stringify({error:message}))
  }
  if(!allowed(req.socket.remoteAddress,req.headers)||!onWifi())return reject(403,'Wi-Fi only.')
  let url
  try{url=new URL(req.url,origin)}catch{return reject(400,'Invalid request.')}
  if(url.origin!==origin||url.pathname.startsWith('//')||!['GET','POST'].includes(req.method))return reject(403,'Invalid request.')
  if(req.method==='POST'&&!['/ui/account','/ui/inbox','/ui/action'].includes(url.pathname))
    return reject(403,'Use the local computer for this action.')
  const headers={'x-singularity-wifi':'1'}
  for(const key of ['content-type','cookie','x-singularity','accept']){
    if(req.headers[key])headers[key]=req.headers[key]
  }
  if(req.headers.origin)headers.origin='http://127.0.0.1:'+port
  const upstream=http.request({host:'127.0.0.1',port,method:req.method,
    path:url.pathname+url.search,headers},reply=>{
    res.writeHead(reply.statusCode,reply.headers)
    reply.on('error',()=>res.destroy())
    reply.pipe(res)
  })
  upstream.on('error',()=>reject(502,'Start the local Singularity server.'))
  req.on('error',()=>upstream.destroy())
  res.on('close',()=>upstream.destroy())
  req.pipe(upstream)
}

if(import.meta.main){
  if(!onWifi())throw new Error('Set SINGULARITY_WIFI to your 192.168.x.x Wi-Fi address on a /24 network and SINGULARITY_ADAPTER to your adapter name.')
  const check=await fetch('http://127.0.0.1:'+port+'/ui/inbox',{headers:{'X-Singularity':'local'}})
  if(!check.ok||!Array.isArray((await check.json()).threads))throw new Error('Start Singularity first.')
  const server=http.createServer(forward)
  server.listen(port,address,()=>console.log('Singularity Wi-Fi access · '+origin+'/#inbox'))
  setInterval(()=>{if(!onWifi())process.exit(0)},3000).unref()
}
