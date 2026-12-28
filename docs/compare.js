function canonical(article){
  if(!article.link)return 'title:'+article.title.toLowerCase().trim()
  const url=new URL(article.link)
  for(const key of [...url.searchParams.keys()])if(/^(utm_|fbclid$|gclid$)/i.test(key))url.searchParams.delete(key)
  if(url.pathname!=='/')url.pathname=url.pathname.replace(/\/$/,'')
  url.hash=''
  url.searchParams.sort()
  return url.href
}

export function summarize(results){
  const counts=new Map()
  const keys=results.map(result=>{
    const set=new Set((result.items||[]).map(canonical))
    for(const key of set)counts.set(key,(counts.get(key)||0)+1)
    return set
  })
  return {at:Date.now(),unique:counts.size,shared:[...counts.values()].filter(n=>n>1).length,
    sources:results.map(({items,...rest},i)=>items?{...rest,total:items.length,unique:keys[i].size,
      exclusive:[...keys[i]].filter(k=>counts.get(k)===1).length,items:items.slice(0,8)}:rest)}
}
