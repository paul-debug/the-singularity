import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createCommunity} from './community.js'
import {editor,transform,propose} from './editor.js'

test('AI suggestions use the single text target without guessing between multiple targets',async()=>{
  const model=async()=>JSON.stringify([{target:'reader.py',find:'10',replace:'25'}])
  const [plain]=await propose([['text','limit = 10']],'Raise the limit',model)
  assert.equal(plain.target,'text')
  const [archive]=await propose([['reader.py','limit = 10'],['other.py','limit = 10']],'Raise the limit',model)
  assert.equal(archive.target,'reader.py')
})

const data=text=>Buffer.from(text).toString('base64')
const owner='1'.repeat(64),other='2'.repeat(64)
test('file edits are previewed privately, saved independently and restorable',async t=>{
  const site=createCommunity(':memory:')
  t.after(()=>site.close())
  site.inbox(owner,'create',{name:'CopyTest'})
  site.inbox(other,'create',{name:'OtherTest'})
  const source='limit = 10\r\nprint(limit)\r\n'
  const id=site.inbox(owner,'start',{body:'Change this',file:{name:'feed.py',data:data(source)}})
  const original=()=>site.ownerView(owner).threads[0].messages[0].file
  const fileId=original().id
  const input={id,fileId,sourceId:fileId,mode:'ai',instruction:'Change the limit from 10 to 25.'}
  const run=editor(site,process.env.TEST_GEMMA?undefined:async()=>async()=>JSON.stringify([{target:'text',find:'10',replace:'25'}]))
  await assert.rejects(run(other,'previewCopy',input))
  const preview=await run(owner,'previewCopy',input)
  assert.equal(original().versions,undefined)
  const save={...input,draft:preview.draft}
  await assert.rejects(run(other,'saveCopy',save))
  const saved=await run(owner,'saveCopy',save)
  assert.equal(saved.name,'feed-v1.py')
  assert.equal(Buffer.from(site.attachment(owner,saved.id).content).toString(),source.replace('10','25'))
  assert.equal(site.attachment(other,saved.id),undefined)
  assert.equal(Buffer.from(site.attachment(owner,fileId).content).toString(),source)
  await assert.rejects(run(owner,'saveCopy',save))
  const restore=await run(owner,'previewCopy',{...input,mode:'restore'})
  const restored=await run(owner,'saveCopy',{...input,draft:restore.draft})
  assert.equal(Buffer.from(site.attachment(owner,restored.id).content).toString(),source)
  assert.equal(original().versions.length,2)
  assert.ok(!JSON.stringify(site.snapshot()).includes('feed-v1.py'))
})

test('unsafe or ambiguous edits fail before saving',async()=>{
  const tryEdit=(name,text,find,replace)=>transform({name,data:data(text),edits:[{find,replace}]})
  await assert.rejects(tryEdit('x.py','x=1','1','('),/syntax/)
  await assert.rejects(tryEdit('x.json','{"value":1}','1','bad'),/syntax/)
  await assert.rejects(tryEdit('x.txt','word word','word','one'),/exactly once/)
  await assert.rejects(tryEdit('x.xml','<root/>','/>','>'),/syntax/)
})
