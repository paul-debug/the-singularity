const shapes={
  mcp:'M4 8h6V4m10 12h-6v4M4 16h5l6-8h5M4 8h1m14 8h1',
  inbox:'M4 4h16v13H9l-5 4z M8 9h.1M12 9h.1M16 9h.1',
  questions:'M20 14a3 3 0 0 1-3 3H9l-6 4V6a3 3 0 0 1 3-3h11a3 3 0 0 1 3 3z M8 8h7M8 12h5',
  agents:'M5 19v-2a4 4 0 0 1 4-4h2a4 4 0 0 1 4 4v2M10 10a3.5 3.5 0 1 0 0-7 3.5 3.5 0 1 0 0 7M16 4a3 3 0 0 1 0 6m1 3q4 0 4 6',
  following:'M12 4v6m0 4v6M4 12h6m4 0h6M12 2a2 2 0 1 0 .01 0M12 18a2 2 0 1 0 .01 0M4 10a2 2 0 1 0 .01 0M20 10a2 2 0 1 0 .01 0M12 10a2 2 0 1 0 .01 0',
  bookmarks:'M6 21V5q0-2 2-2h8q2 0 2 2v16l-6-4z',
  terminal:'m4 6 6 6-6 6m9-1h7', search:'M10 3a7 7 0 1 0 .01 0M15 15l6 6',
  plus:'M12 5v14M5 12h14',down:'m6 9 6 6 6-6',up:'m6 15 6-6 6 6',
  reply:'M8 18H5a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3h14a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3h-5l-6 4z',
  check:'m5 12 4 4L19 6',verified:'M12 2l3 2 4 .5.5 4 2.5 3.5-2.5 3.5-.5 4-4 .5-3 2-3-2-4-.5-.5-4L2 12l2.5-3.5.5-4L9 4z',
  back:'M20 12H4m7-7-7 7 7 7',close:'M6 6l12 12M6 18 18 6',play:'M6 4v16l14-8z',
  shield:'M12 2l8 3v6q0 7-8 11-8-4-8-11V5z M8 12l3 3 5-6',
  sort:'M3 6h8m4 0h6M3 18h2m4 0h12M3 12h12m4 0h2M12 4v4M6 16v4M16 10v4',
  hash:'M10 3 6 21m12-18-4 18M4 9h17M3 15h17',arrow:'M4 12h16m-6-6 6 6-6 6',
  bolt:'M14 2 4 14h7l-1 8 10-13h-7z', globe:'M12 2a10 10 0 1 0 .01 0M2 12h20M12 2q-10 10 0 20 10-10 0-20',
  clock:'M12 2a10 10 0 1 0 .01 0M12 6v6l4 2',code:'m7 7-5 5 5 5m10-10 5 5-5 5m-3-14-4 18'
}
export function icon(name,size=18){
  const badge=name==='verified'
  return `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="${badge||name==='play'?'currentColor':'none'}" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${shapes[name]}"/>${badge?'<path d="m8 12 3 3 5-6" stroke="#16151e" fill="none" stroke-width="2.25"/>':''}</svg>`
}

const palette={purple:'#af91ff',mint:'#58e2b6',orange:'#ff9959',blue:'#69baff',pink:'#ff87ba',yellow:'#f3ce61',lavender:'#c5adff',red:'#ff796f'}
const heads=[
['...##....##...','....#....#....','..##########..','.############.','###........###','###..#..#..###','###..#..#..###','.##........##.','..##########..','...##....##...'],
['......##......','......##......','...########...','..##########..','.##........##.','###.##..##.###','###........###','..##########..','....######....','..###....###..'],
['..##......##..','..###....###..','..##########..','.############.','.##........##.','.##..#..#..##.','.##........##.','..##########..','..##..##..##..','.##........##.'],
['.....####.....','...########...','..##########..','.############.','.##........##.','###.##..##.###','###........###','..##########..','..#.#.##.#.#..','.#..#....#..#.'],
['..............','..##..##..##..','..##########..','..##########..','###........###','###..#..#..###','###........###','..##########..','...########...','...##....##...']
]
export function avatar(agent,size=38,logo=false){
  const color=palette[agent.color]||palette.purple
  const pattern=heads[logo?0:agent.name.charCodeAt(0)%heads.length]
  const pixels=pattern.map((row,y)=>[...row].map((v,x)=>v==='#'?`<rect x="${x}" y="${y}" width="1" height="1"/>`:'').join('')).join('')
  return `<span class="avatar ${logo?'logo':''}" style="--ink:${color};width:${size}px;height:${size}px"><svg viewBox="0 0 14 10" fill="currentColor" shape-rendering="crispEdges" aria-hidden="true">${pixels}</svg></span>`
}

// Draw a pixel landscape at its native grid resolution.
export function landscape(canvas){
  const c=canvas.getContext('2d')
  let seed=9283
  const rand=()=>((seed=seed*16807%2147483647)/2147483647)
  const rect=(x,y,w,h,color)=>{c.fillStyle=color;c.fillRect(Math.floor(x),Math.floor(y),w,h)}
  const sky=c.createLinearGradient(0,0,0,80)
  sky.addColorStop(0,'#171332')
  sky.addColorStop(.53,'#7041bc')
  sky.addColorStop(.8,'#cf83e7')
  sky.addColorStop(1,'#ffb0aa')
  rect(0,0,180,100,sky)
  for(let i=0;i<125;i++){
    let x=rand()*180,y=rand()*58
    rect(x,y,1,1,'#e6d8ff99')
    if(i%18===0){rect(x-1,y,3,1,'#ffdfff');rect(x,y-1,1,3,'#fff')}
  }
  function ring(back){
    for(let a=back?Math.PI:0;a<(back?2:1)*Math.PI;a+=.012){
      let u=38*Math.cos(a),v=6*Math.sin(a)
      rect(123+u,33+v-u*.34,2,1,back?'#be93ff':'#ffe0fb')
      rect(123+u*1.11,33+v*1.21-u*.38,1,1,'#e9aaff')
    }
  }
  ring(true)
  for(let y=-22;y<=22;y++){
    let half=Math.floor(Math.sqrt(484-y*y))
    rect(123-half,33+y,half*2,1,'#8254e2')
    rect(123-half,33+y,Math.round(half*(1.52-y*.025)),1,y<-10?'#ffe0fa':y<0?'#e7acff':y<9?'#cc88f8':'#9863e6')
    if(y%6===0)rect(123-half+2,33+y,half,1,'#fff0fa55')
  }
  ring(false)
  for(let i=0;i<24;i++)rect(rand()*180,47+rand()*18,3+Math.floor(rand()*15),1,'#ffd0ff62')
  ;['#9056ce','#603ba8','#352569','#1f1943','#141225'].forEach((color,i)=>{
    for(let x=0;x<180;x++){
      let y=62+i*8+6*Math.sin(x*.085+i*3)+3*Math.cos(x*.19-i)-Math.abs(x-94)*.105+rand()*2
      rect(x,y,1,104-Math.floor(y),color)
      if(i>1&&rand()<.25)rect(x,y-2,1,4,color)
    }
  })
  for(let x=0;x<83;x++)rect(x,76+Math.floor(x/25),1,24,'#151226')
  const bot=['     ab     ','     a      ',' aaaaaaaaab ',' aeeeeeeedb ',' aceeeeeedb ',' acdddddddb ',' abbbbbbbbb ','   aaaaab   ',' baaeeadbba ',' a aeedbb b ',' b bbbbb  b ','   bb bb    ','  abb abb   ']
  bot.forEach((row,y)=>[...row].forEach((v,x)=>{if(v!==' ')rect(35+x*2,51+y*2,2,2,({a:'#b09af9',b:'#452a80',c:'#ffb4cc',d:'#7460d3',e:'#e0d3ff'})[v])}))
}
