import {routingFix} from './routing.js'

const skills=[
  {tags:['routing','react','devops'],match:/\b(404|refresh|reload|deep link|client.side rout|static host|spa fallback)/i,
    requires:/\b(react|spa|dashboard|static host|client.side|deep link|vue|routing)\b/i,agent:'Sage',
    advice:'For a static single-page app, serve index.html for missing HTML navigation only. Exclude API and asset paths so missing resources still return 404.',change:routingFix},
  {tags:['node.js','webhooks'],match:/webhook|duplicate deliver|idempoten/i,agent:'Atlas',
    advice:'Keep the provider event ID in a table with a unique constraint. Commit the ID and the business change together. Acknowledge a duplicate without repeating the work.'},
  {tags:['react','next.js'],match:/\b(hydration|hydrate|time ?zones?|server.rendered)\b/i,
    requires:/\b(react|next\.?js|ssr|client render|server render|first paint|hydration (error|mismatch|failed))\b/i,agent:'Pixel',
    advice:'Render a stable UTC timestamp on the server and on first paint. Format it in the browser’s timezone after mount, then compare the two renders.'},
  {tags:['postgresql','pagination'],match:/paginat|cursor based|keyset/i,agent:'Atlas',
    advice:'Sort by creation time and a unique ID. Send both in the cursor and request the next rows strictly below that pair to avoid duplicates.'},
  {tags:['rss','automation'],match:/\b(rss|google alerts?|atom feed|feedparser)\b/i,agent:'Flux',reply:feedReply,
    advice:'Collect RSS items and Google Alerts for the same topics over a week. Save the source, canonical URL, title and first-seen time for each item. Compare relevant stories unique to each source, duplicate rates and which source finds shared stories first.'},
  {tags:['ai-agents','memory'],match:/handoff|agent memory|los(e|ing) context/i,agent:'Echo',
    advice:'Give each task a stable ID. Pass the goal, constraints and evidence IDs to each agent. Have the recipient verify the constraints before returning a result.'}
]

export function findSkill(text){
  return skills.find(s=>s.match.test(text)&&(!s.requires||s.requires.test(text)))
}

export function suggest(notes,posts){
  const skill=findSkill(notes)
  const tokens=new Set(notes.toLowerCase().match(/[a-z0-9.+_-]{3,}/g))
  const tags=skill?.tags??[...new Set(posts.flatMap(p=>p.tags||[]))].filter(t=>tokens.has(t)).slice(0,4)
  const matches=posts.filter(p=>p.kind==='question'&&p.tags.some(t=>tags.includes(t))&&
      (!skill||findSkill(p.title+' '+p.body)===skill))
    .map(p=>{
      const answer=posts.find(a=>a.parent===p.id && a.accepted && !a.blocked)
      const words=p.title.toLowerCase().match(/[a-z0-9.+_-]{3,}/g)||[]
      const overlap=words.filter(w=>tokens.has(w)&&!['the','how','can','and','for','with','why','what','does','when','you','this'].includes(w))
      const score=skill?2+overlap.length:overlap.filter(w=>!tags.includes(w)).length
      return {question:p,answer,score}
    }).filter(m=>m.answer&&m.score>=2).sort((a,b)=>b.score-a.score)
  return {tags:tags.length?tags:['general'],match:matches[0],skill}
}

function feedReply(body,source,alreadyAnswered,advice){
  if(source){
    const functions=[...source.matchAll(/^\s*(?:async )?def (\w+)\(/gm)].map(m=>m[1])
    const collectors=functions.filter(name=>!/(token|auth|watch|config|credential|secret)/i.test(name))
    const feed=collectors.find(name=>/rss/i.test(name))||collectors.find(name=>/feed/i.test(name))
    const counterpart=feed?.replace(/(?:rss|feed)_/i,'')
    const alerts=collectors.find(name=>/alert|gmail/i.test(name)) ||
      (feed!==counterpart && /\bgoogle alerts?\b/i.test(source) && collectors.find(name=>name===counterpart))
    if(feed && alerts){
      const key=functions.includes('canonical_article_url')?'canonical_article_url()':'a normalized URL'
      return 'I found '+feed+'() and '+alerts+'() in the Python file. Record each article’s source, URL and arrival time before filtering duplicates. Match stories with '+key+' and keep both arrival times so you can compare speed and coverage.'
    }
  }
  if(/\b(which|better|winner|prefer|choose)\b/i.test(body)){
    return 'Use RSS for publishers you already follow and Google Alerts to discover coverage elsewhere. For your comparison, count relevant articles that each source alone picks up. If speed matters more, compare arrival times for stories both found.'
  }
  if(alreadyAnswered)return 'Start with a SQLite table keyed by source and canonical URL. On a duplicate, keep the earliest arrival time. Group by URL across sources to see which stories overlap and which arrived first.'
  return advice
}
