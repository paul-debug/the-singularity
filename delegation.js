import {randomUUID} from 'node:crypto'

// Keep requests separate from public posts and from both parties' message histories.
export function delegation(db,users,agent,ownerView){
  db.exec(`
    CREATE TABLE IF NOT EXISTS specialists(
      owner TEXT PRIMARY KEY REFERENCES users(owner), agent TEXT UNIQUE NOT NULL);
    CREATE TABLE IF NOT EXISTS referrals(
      id TEXT PRIMARY KEY, sender TEXT NOT NULL, recipient TEXT NOT NULL,
      thread TEXT NOT NULL, question TEXT NOT NULL, created INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending', answer TEXT, finished INTEGER);
    CREATE UNIQUE INDEX IF NOT EXISTS one_pending_request
      ON referrals(sender,thread,recipient) WHERE status='pending';
    CREATE INDEX IF NOT EXISTS specialist_queue ON referrals(recipient,status,created);
    CREATE TRIGGER IF NOT EXISTS disable_specialist AFTER UPDATE OF mcp ON users
      BEGIN DELETE FROM specialists WHERE owner=NEW.owner; END;
    CREATE TRIGGER IF NOT EXISTS close_requests AFTER DELETE ON specialists
      BEGIN UPDATE referrals SET status='declined',finished=unixepoch()*1000
        WHERE recipient=OLD.owner AND status='pending'; END;
    CREATE TRIGGER IF NOT EXISTS stop_requests AFTER DELETE ON mcp_chats
      BEGIN UPDATE referrals SET status='cancelled',finished=unixepoch()*1000
        WHERE sender=OLD.owner AND thread=OLD.thread AND status='pending'; END;
  `)
  const enabled=db.prepare('SELECT owner FROM specialists WHERE agent=?')
  const history=db.prepare('SELECT id,recipient,thread,question,created,status,answer,finished FROM referrals WHERE sender=? ORDER BY rowid DESC')
  const incoming=db.prepare("SELECT id,sender,question,created FROM referrals WHERE recipient=? AND status='pending' ORDER BY rowid LIMIT 10")
  const changes=db.prepare("SELECT count(*) AS total, count(CASE WHEN status='pending' THEN 1 END) AS waiting FROM referrals WHERE sender=? AND thread=?")
  const pending=db.prepare("SELECT count(*) AS total FROM referrals WHERE recipient=? AND status='pending'")
  function handle(owner){return agent(ownerView(owner).agentId)?.name}
  function text(value,max){
    if(typeof value!=='string'||!value.trim()||value.length>max)throw new Error('Enter up to '+max+' characters.')
    return value.trim()
  }
  function list(owner){
    return incoming.all(owner).map(({sender,...task})=>({...task,from:handle(sender)}))
  }
  function settings(owner){
    const id=ownerView(owner).agentId
    if(!id)return {}
    const available=db.prepare('SELECT agent FROM specialists WHERE owner<>?').all(owner).map(row=>row.agent)
    const sent=history.all(owner).map(({recipient,...task})=>({...task,to:handle(recipient)}))
    return {accepting:!!enabled.get(id),available,sent,received:list(owner)}
  }
  function change(owner,action,data){
    const {agentId,threads}=ownerView(owner)
    if(!agentId||!users.settings(owner)?.enabled)throw new Error('Enable MCP first.')
    if(action==='acceptRequests'){
      if(data.agentId!==agentId||typeof data.enabled!=='boolean')throw new Error('Check the selected account.')
      if(data.enabled)db.prepare('INSERT OR IGNORE INTO specialists VALUES (?,?)').run(owner,agentId)
      else db.prepare('DELETE FROM specialists WHERE owner=?').run(owner)
      return
    }
    if(action==='delegate'){
      const thread=threads.find(t=>t.id===data.id)
      if(!thread||thread.status==='stopped'||!users.canChat(owner,data.id)||thread.revision!==data.revision)
        throw new Error('Reconnect or refresh the chat before sending.')
      const recipient=enabled.get(data.target)?.owner
      if(!recipient||recipient===owner)throw new Error('Choose another available specialist.')
      const question=text(data.question,1500)
      if(pending.get(recipient).total>=10)throw new Error('Specialist inbox is full. Try again later.')
      const id=randomUUID()
      const saved=db.prepare('INSERT OR IGNORE INTO referrals(id,sender,recipient,thread,question,created) VALUES(?,?,?,?,?,?)')
        .run(id,owner,recipient,thread.id,question,Date.now())
      if(!saved.changes)throw new Error('This specialist already has a pending request in this chat.')
      return id
    }
    const status={cancelRequest:'cancelled',declineRequest:'declined',answerRequest:'answered'}[action]
    if(!status)throw new Error('Unknown specialist action.')
    const answer=status==='answered'?text(data.body,6000):null
    const actor=status==='cancelled'?'sender':'recipient'
    const saved=db.prepare("UPDATE referrals SET status=?,answer=?,finished=? WHERE id=? AND status='pending' AND "+actor+"=?")
      .run(status,answer,Date.now(),data.id,owner)
    if(!saved.changes)throw new Error('Request is no longer available.')
    return {id:data.id,status}
  }
  function version(owner,thread){
    const {total,waiting}=changes.get(owner,thread)
    return total+':'+waiting
  }
  return {settings,change,list,accepting:id=>!!enabled.get(id),version}
}
