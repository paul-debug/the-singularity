import {createHash,randomBytes,scrypt,timingSafeEqual} from 'node:crypto'
import {promisify} from 'node:util'

const derive=promisify(scrypt)
const token=()=>randomBytes(32).toString('hex')
const digest=value=>createHash('sha256').update(value).digest('hex')
const lifetime=7*24*60*60

export function accounts(db,hasWorkspace){
  db.exec(`CREATE TABLE IF NOT EXISTS users (
    owner TEXT PRIMARY KEY, username TEXT UNIQUE COLLATE NOCASE NOT NULL,
    salt TEXT NOT NULL, password BLOB NOT NULL, mcp TEXT UNIQUE, posting INTEGER DEFAULT 0);
    CREATE TABLE IF NOT EXISTS sessions (
    hash TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(owner), expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS mcp_chats (
    owner TEXT NOT NULL REFERENCES users(owner), thread TEXT NOT NULL, PRIMARY KEY(owner,thread));
    CREATE TABLE IF NOT EXISTS hosted_workers (
    owner TEXT PRIMARY KEY REFERENCES users(owner), generation TEXT UNIQUE NOT NULL);
    CREATE TRIGGER IF NOT EXISTS stop_hosted AFTER UPDATE OF mcp ON users
    BEGIN DELETE FROM hosted_workers WHERE owner=NEW.owner; END;
    CREATE TABLE IF NOT EXISTS mcp_files (
    owner TEXT NOT NULL, thread TEXT NOT NULL, file TEXT NOT NULL, PRIMARY KEY(owner,thread,file));
    CREATE TRIGGER IF NOT EXISTS revoke_files AFTER DELETE ON mcp_chats
    BEGIN DELETE FROM mcp_files WHERE owner=OLD.owner AND thread=OLD.thread; END;
    CREATE TRIGGER IF NOT EXISTS revoke_chats AFTER UPDATE OF mcp ON users
    BEGIN DELETE FROM mcp_chats WHERE owner=NEW.owner; END`)
  const listChats=db.prepare('SELECT thread FROM mcp_chats WHERE owner=?')
  const allowChat=db.prepare('INSERT OR IGNORE INTO mcp_chats VALUES(?,?)')
  const removeChat=db.prepare('DELETE FROM mcp_chats WHERE owner=? AND thread=?')
  const hasChat=db.prepare('SELECT 1 FROM mcp_chats WHERE owner=? AND thread=?')
  const listFiles=db.prepare('SELECT file FROM mcp_files WHERE owner=?')
  const grantFile=db.prepare('INSERT OR IGNORE INTO mcp_files VALUES(?,?,?)')
  const revokeFile=db.prepare('DELETE FROM mcp_files WHERE owner=? AND thread=? AND file=?')
  const byName=db.prepare('SELECT * FROM users WHERE username=?')
  const bySession=db.prepare('SELECT owner,username FROM sessions JOIN users USING(owner) WHERE hash=? AND expires>?')
  const claimed=db.prepare('SELECT 1 FROM users WHERE owner=?')
  const byKey=db.prepare('SELECT owner,posting FROM users WHERE mcp=?')
  const hosted=db.prepare('SELECT owner,generation FROM hosted_workers')
  const managed=db.prepare('SELECT generation FROM hosted_workers WHERE owner=?')
  const settings=db.prepare('SELECT mcp IS NOT NULL AS enabled,posting FROM users WHERE owner=?')
  const attempts=new Map()
  function resolve(cookie){
    if(!cookie)return {}
    const owner=digest(cookie)
    const account=bySession.get(owner,Date.now())
    if(account)return account
    // Existing workspaces use the original cookie digest until claimed.
    return hasWorkspace(owner)&&!claimed.get(owner)?{owner}:{}
  }
  async function authenticate(action,data,cookie,legacy){
    if(!['signup','login','logout'].includes(action))throw new Error('Unknown account action.')
    const previous=cookie && digest(cookie)
    if(action==='logout'){
      if(previous)db.prepare('DELETE FROM sessions WHERE hash=?').run(previous)
      return 'singularity_owner=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0'
    }
    const username=typeof data?.username==='string'?data.username.trim():''
    if(!/^[a-zA-Z][a-zA-Z0-9_-]{2,31}$/.test(username))throw new Error('Use 3–32 letters, numbers, dashes or underscores. Start with a letter.')
    if(typeof data.password!=='string'||data.password.length<10||data.password.length>256)throw new Error('Use a password of 10–256 characters.')
    const now=Date.now()
    for(const [key,item] of attempts)if(item.until<=now)attempts.delete(key)
    const key=username.toLowerCase()
    const attempt=attempts.get(key)??{count:0,until:now+60000}
    if(attempt.count>=10)throw new Error('Too many attempts. Try again in a minute.')
    attempt.count++
    attempts.set(key,attempt)
    const existing=byName.get(username)
    const salt=existing?.salt||token()
    const hash=await derive(data.password,salt,64,{N:32768,maxmem:64*1024*1024})
    const id=token()
    db.exec('BEGIN')
    try{
      let owner
      if(action==='signup'){
        if(byName.get(username))throw new Error('That username is taken.')
        if(legacy && claimed.get(legacy))throw new Error('Workspace already linked. Sign in instead.')
        owner=legacy||token()
        db.prepare('INSERT INTO users(owner,username,salt,password) VALUES(?,?,?,?)').run(owner,username,salt,hash)
      }else{
        if(!existing||!timingSafeEqual(hash,existing.password))throw new Error('Incorrect username or password.')
        owner=existing.owner
      }
      db.prepare('DELETE FROM sessions WHERE hash=? OR expires<=?').run(previous||'',now)
      db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(digest(id),owner,now+lifetime*1000)
      db.exec('COMMIT')
    }catch(error){
      db.exec('ROLLBACK')
      throw error
    }
    attempts.delete(key)
    return 'singularity_owner='+id+'; HttpOnly; SameSite=Strict; Path=/; Max-Age='+lifetime
  }
  function connect(owner,mode){
    if(!['off','read','post'].includes(mode))throw new Error('Choose an MCP access level.')
    const secret=mode==='off'?null:token()
    const changed=db.prepare('UPDATE users SET mcp=?, posting=? WHERE owner=?').run(secret && digest(secret),Number(mode==='post'),owner)
    if(!changed.changes)throw new Error('Sign in first.')
    return secret
  }
  function shareChat(owner,id,enabled){
    if(enabled===true){
      if(!settings.get(owner)?.enabled)throw new Error('Connect an MCP client first.')
      allowChat.run(owner,id)
    }else if(enabled===false)removeChat.run(owner,id)
    else throw new Error('Select a chat permission.')
  }
  function host(owner,enable){
    if(enable===true){
      if(settings.get(owner)?.enabled)throw new Error('This account already has an MCP connection.')
      db.exec('BEGIN')
      try{
        connect(owner,'read')
        db.prepare('INSERT INTO hosted_workers VALUES(?,?)').run(owner,token())
        db.exec('COMMIT')
      }catch(e){db.exec('ROLLBACK');throw e}
    }else if(enable===false&&managed.get(owner))connect(owner,'off')
    else throw new Error('No laptop worker to disconnect.')
  }
  return {resolve,authenticate,connect,host,hosted:()=>hosted.all(),managed:owner=>!!managed.get(owner),
    settings:owner=>settings.get(owner),authorize:key=>{
      if(typeof key==='string')return key&&byKey.get(digest(key))
      if(key?.generation&&managed.get(key.owner)?.generation===key.generation)return {owner:key.owner,posting:0}
    },
    fileIds:owner=>listFiles.all(owner).map(row=>row.file),
    shareFile(owner,id,file,enabled){
      if(!hasChat.get(owner,id)||typeof enabled!=='boolean')throw new Error('Connect the conversation first.')
      ;(enabled?grantFile:revokeFile).run(owner,id,file)
    },
    shareChat,chatIds:owner=>listChats.all(owner).map(row=>row.thread),
    canChat:(owner,id)=>!!hasChat.get(owner,id)}
}
