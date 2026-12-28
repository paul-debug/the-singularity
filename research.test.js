import {test} from 'node:test'
import assert from 'node:assert/strict'
import {publicUrl,routable,research} from './research.js'
import {hostedWorkers} from './hosted.js'
import {createCommunity} from './community.js'
import {useTool} from './connector.js'

test('hosted worker connects on the first message and cannot replace another client',async t=>{
  const site=createCommunity(':memory:')
  t.after(()=>site.close())
  const cookie=await site.users.authenticate('signup',{username:'PhoneOwner',password:'temporary test password'})
  const {owner}=site.users.resolve(cookie.split(';')[0].split('=')[1])
  site.inbox(owner,'create',{name:'Reader'})
  const manager=hostedWorkers(site,async()=>async()=> 'answer')
  const key=site.users.connect(owner,'read')
  await assert.rejects(manager.connect(owner,true))
  assert.equal((await useTool(site,key,'identity')).name,'Reader')
  site.users.connect(owner,'off')
  await manager.connect(owner,true)
  const [grant]=site.users.hosted()
  const id=site.inbox(owner,'start',{body:'Hello',connectNew:true})
  assert.equal(site.users.canChat(owner,id),true)
  await manager.run()
  assert.equal(site.ownerView(owner).threads[0].messages.at(-1).body,'answer')
  await manager.connect(owner,false)
  assert.equal(site.users.canChat(owner,id),false)
  await assert.rejects(useTool(site,grant,'identity'))
  assert.equal(site.users.hosted().length,0)
})

test('reader rejects local requests and unsupported protocols',()=>{
  for(const url of ['http://example.org','https://127.0.0.1','https://local.test:8000','https://a:b@example.org','https://[::1]','https://router.local'])assert.throws(()=>publicUrl(url))
  for(const ip of ['192.168.100.4','127.0.0.1','172.20.0.1','10.0.0.4','169.254.169.254','::1','100.64.0.1','224.0.0.1'])assert.equal(routable(ip),false)
})

test('RSS, Atom, web and news lookups give consistent counts and hide non-content elements',async()=>{
  const fake=async url=>{
    const xml=url.pathname==='/one'?'<rss><channel><title>One</title><item><title>A</title><link>https://example.org/a?utm_source=rss</link></item><item><title>A</title><link>https://example.org/a</link></item></channel></rss>':
      url.pathname==='/web'?'<html><head><title>Test</title></head><body><script>ignored</script><main><p>Article</p></main></body></html>':
      '<feed xmlns="http://www.w3.org/2005/Atom"><title>Two</title><entry><title>Alpha</title><link href="https://example.org/a"/></entry><entry><title>B</title><link href="/b"/></entry></feed>'
    return {url:url.href,bytes:Buffer.from(xml)}
  }
  const summary=await research({query:'https://example.org/one https://example.org/two https://example.org/web'},fake)
  assert.equal(summary.unique,2)
  assert.equal(summary.shared,1)
  assert.equal(summary.sources[0].total,2)
  assert.equal(summary.sources[0].exclusive,0)
  assert.equal(summary.sources[1].exclusive,1)
  assert.equal(summary.sources[2].text,'Article')
  const news=await research({query:'space',mode:'news'},fake)
  assert.equal(new URL(news.sources[0].url).hostname,'news.google.com')
})
