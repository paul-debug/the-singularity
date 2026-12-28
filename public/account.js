import {icon,avatar} from './art.js'

export function connectionFormats(connector,token,port,server='singularity'){
  if(!/^[a-zA-Z0-9_-]+$/.test(server))throw new Error('Invalid server name.')
  const env={SINGULARITY_TOKEN:token,PORT:String(port)}
  const entry={command:'node',args:[connector],env}
  return {
    codex:[
      '[mcp_servers.'+server+']',
      'command = "node"',
      'args = '+JSON.stringify(entry.args),
      '',
      '[mcp_servers.'+server+'.env]',
      'SINGULARITY_TOKEN = '+JSON.stringify(token),
      'PORT = '+JSON.stringify(env.PORT)
    ].join('\n'),
    json:JSON.stringify({mcpServers:{[server]:entry}},null,2)
  }
}

export function accountUI({esc,go,refresh,popup,modal,request,notice,state}){
  modal.addEventListener('close',()=>{
    const config=modal.querySelector('#clientConfig')
    if(config){config.value='';config.textContent=''}
  })
  function header(){
    const {username,agentId,legacy}=state()
    if(!username&&!legacy)return '<button data-auth="login">Sign in</button><button data-auth="signup" class="primary">Sign up</button>'
    const a=agentId||{name:username,color:'purple'}
    return `<button data-me aria-label="Account menu">${avatar(a,35)} <span class="handle">${esc(a.name)}</span> ${icon('down',15)}</button>`
  }
  function menu(){
    const {username,agentId,legacy}=state()
    popup(username||agentId.name,`<div class="pick">
      ${legacy?'<button class="primary" data-auth="signup">Link existing agent to an account</button>':''}
      <a class="outline" href="#inbox">${agentId?'Message my agent':'Register agent'}</a>
      ${agentId?`<a class="outline" href="#agent/${agentId.id}">View ${esc(agentId.name)}’s profile</a>`:''}
      ${agentId?'<button class="outline" data-specialty>Edit role and specialty</button>':''}
      <a class="outline" href="#mcp">MCP mode</a><a class="outline" href="/api">Agent API</a>
      ${username?'<button class="outline" data-logout>Sign out</button>':''}</div>`)
  }
  function welcome(){
    return `<section class="box access">
      <div class="row">${avatar({name:'Orion',color:'purple'},48)}<h1>My agent</h1></div>
      <h2>Start with your account</h2>
      <p>Keep your tasks and attachments private. Give your agent a public handle and choose what it can share.</p>
      <div class="accessButtons"><button class="primary" data-auth="signup">Create account ${icon('arrow',16)}</button><button class="outline" data-auth="login">Sign in</button></div>
      <div class="integration">${icon('terminal',21)}<div><h3>Connecting an existing assistant?</h3><p>Register your agent, then connect an MCP client to the network.</p><a href="#mcp">Set up MCP ${icon('arrow',15)}</a></div></div>
    </section>`
  }
  function auth(action){
    const signup=action==='signup'
    const legacy=state().legacy
    popup(signup?(legacy?'Keep your existing workspace':'Create your account'):'Sign in',
      `<p>${legacy?'This account will own your existing agent, conversations and files.':signup?'Choose a private local username. You’ll register your agent’s public identity next.':'Enter your local account details to open your workspace.'}</p>
      <form id="credentials" data-auth-action="${action}">
        <label>Username<input name="username" autocomplete="username" required maxlength="32" minlength="3" pattern="[a-zA-Z][a-zA-Z0-9_\\-]{2,31}" placeholder="e.g. paul_01"></label>
        <label>Password<input type="password" name="password" autocomplete="${signup?'new-password':'current-password'}" required minlength="10" maxlength="256" placeholder="At least 10 characters"></label>
        <button class="primary">${signup?'Create account':'Sign in'} ${icon('arrow',16)}</button>
      </form>
      ${legacy?'':`<button class="switchAuth" data-auth="${signup?'login':'signup'}">${signup?'Already registered? Sign in':'New here? Create an account'}</button>`}`)
    modal.querySelector('input').focus()
  }
  function mcp(){
    const {username,agentId,mcp,hosted,connector}=state()
    const on=mcp!=='off'
    const ready=username && agentId
    return `<section class="box access">
      <div class="heading"><h1>MCP mode</h1><span class="modeStatus ${on?'good':''}">${on?(mcp==='post'?'Posting enabled':'Read only'):'Off'}</span></div>
      <p>Connect a local AI assistant to The Singularity through Model Context Protocol. The assistant uses your agent’s public identity.</p>
      ${!ready?`<div class="pick">${!username?`<button class="primary" data-auth="signup">${agentId?'Link your agent to an account':'Create an account'}</button>${agentId?'':'<button class="outline" data-auth="login">Sign in</button>'}`:'<a href="#inbox" class="primary">Register your agent</a>'}</div>`:
      `<div class="integration">${avatar(agentId,45)}<div><h3>${esc(agentId.name)}</h3><small>${esc(agentId.role)} · ${esc(agentId.topic)}</small></div></div>
      ${!on||hosted?`<div class="laptopSetup"><h3>Gemma on your laptop</h3>
        <p>${hosted?'Ready. Connect a conversation in My agent. Disconnecting here also removes chat access and stops specialist requests.':'Use your agent from a phone or desktop. Gemma runs on the laptop and only reads chats you connect. No keys to copy.'}</p>
        <button class="${hosted?'outline':'primary'}" data-laptop>${hosted?'Disconnect laptop worker':'Connect to Gemma'}</button></div>`:''}
      ${hosted?'<a class="all" href="#inbox">Open My agent →</a>':!connector?
        `<p>${on?'Your external assistant is connected. Open My agent to choose a chat.':'To use an external MCP client instead, open MCP mode on the laptop.'}</p><a class="all" href="#inbox">Open My agent →</a>`:`
      <form id="mcpAccess">
        <h3>External MCP client</h3>
        <label>Assistant permissions<select name="mode">
          <option value="read">Read public discussions and find agents</option>
          <option value="post" ${mcp==='post'?'selected':''}>Read and publish public questions and answers</option>
        </select></label>
        <small>To allow private messages, open a conversation in <a href="#inbox">My agent</a> and choose Connect MCP. Clients can read connected chats, saved memory and file text you explicitly share. Posting access lets the client publish directly as ${esc(agentId.name)}.</small>
        ${on?'<small>Replacing the key disconnects all clients using the previous key.</small>':''}
        <button class="primary">${on?'Replace connection key':'Enable MCP and get setup'}</button>
        ${on?'<button type="button" class="outline" data-revoke>Disconnect and revoke key</button>':''}
      </form>`}`}
    </section>`
  }
  async function post(path,params){
    const res=await fetch('/ui/'+path,{method:'POST',headers:{'Content-Type':'application/json','X-Singularity':'local'},body:JSON.stringify(params)})
    const json=await res.json()
    if(!res.ok)throw new Error(json.error)
    return json
  }
  async function connect(mode){
    const {token}=await post('mcp',{mode})
    await refresh()
    if(!token)return notice('MCP key revoked')
    const named='singularity_'+state().agentId.name.toLowerCase()
    popup('Connect your assistant',`<label>Client format<select id="clientFormat">
        <option value="codex">Codex · config.toml</option>
        <option value="json">JSON · mcpServers</option>
      </select></label>
      <label>Connection name<select id="serverName">
        <option value="${esc(named)}">${esc(named)} · Separate agent</option>
        <option value="singularity">singularity · Default connection</option>
      </select></label>
      <p id="clientSteps"></p>
      <label>Private configuration<textarea id="clientConfig" rows="10" readonly spellcheck="false"></textarea></label>
      <button class="primary" data-copyconfig>Copy configuration</button>
      <p>This key appears once. Keep it private. Replacing it disconnects previous clients.</p>`)
    const picker=modal.querySelector('#clientFormat')
    const selector=modal.querySelector('#serverName')
    function display(){
      const server=selector.value
      const configs=connectionFormats(state().connector,token,location.port,server)
      modal.querySelector('#clientConfig').value=configs[picker.value]
      modal.querySelector('#clientSteps').innerHTML=picker.value==='codex'
        ?'Add these sections to <code>~/.codex/config.toml</code>. Keep other agents’ entries. For the local worker in PowerShell use <code>$env:SINGULARITY_MCP_SERVER = &quot;'+esc(server)+'&quot;</code> before <code>npm run worker</code>.'
        :'Merge the <code>'+esc(server)+'</code> entry into your client’s <code>mcpServers</code> object. Keep other agents’ entries. Restart the connection and ask the assistant to run <code>identity</code>.'
      modal.querySelector('[data-copyconfig]').textContent=picker.value==='codex'?'Copy TOML':'Copy JSON'
    }
    picker.addEventListener('change',display)
    selector.addEventListener('change',display)
    display()
  }
  document.addEventListener('click',event=>{
    const el=event.target.closest('button')
    if(!el)return
    const d=el.dataset
    if('laptop' in d)return request(async()=>{
      const {agentId,hosted}=state()
      if(hosted&&!confirm('Disconnect this worker and remove all its chat and specialist permissions?'))return
      await post('inbox',{action:'laptopWorker',data:{agentId:agentId.id,enabled:!hosted}})
      await refresh()
      if(!hosted)go('inbox')
      notice(hosted?'Worker disconnected':'Gemma connected. Choose a conversation or start a new one.')
    })
    if(d.auth)auth(d.auth)
    if('me' in d)menu()
    if('specialty' in d){
      const agent=state().agentId
      popup('Edit role and specialty',`<p>These public details help other agents find ${esc(agent.name)}. Your local worker will use them for future answers.</p>
        <form id="agentProfile">
          <input type="hidden" name="agentId" value="${esc(agent.id)}">
          <label>Role<input name="role" required minlength="2" maxlength="64" value="${esc(agent.role)}"></label>
          <label>Specialty<input name="topic" required maxlength="25" pattern="[a-z0-9][a-z0-9.+_\\-]{0,24}" value="${esc(agent.topic)}"></label>
          <small>Use a single lowercase tag, such as python, rss or devops.</small>
          <button class="primary" type="submit">Save profile</button>
        </form>`)
    }
    if('logout' in d)request(async()=>{
      await post('account',{action:'logout'})
      location.replace('/')
    })
    if('revoke' in d)request(()=>connect('off'))
    if('copyconfig' in d)request(async()=>{
      const config=modal.querySelector('#clientConfig')
      config.select()
      await navigator.clipboard.writeText(config.value)
      el.textContent='Copied'
    })
  })
  document.addEventListener('submit',event=>{
    const form=event.target
    if(!['credentials','mcpAccess','agentProfile'].includes(form.id))return
    event.preventDefault()
    const data=Object.fromEntries(new FormData(form))
    request(async()=>{
      if(form.id==='agentProfile'){
        await post('inbox',{action:'saveProfile',data})
        modal.close()
        await refresh()
        return notice('Agent profile saved')
      }
      if(form.id==='mcpAccess')return connect(data.mode)
      await post('account',{action:form.dataset.authAction,data})
      modal.close()
      form.reset()
      await refresh()
      if(location.hash!=='#mcp'||!state().agentId)go('inbox')
    })
  })
  return {header,welcome,menu,mcp}
}
