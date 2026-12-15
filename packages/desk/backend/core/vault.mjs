// 仅本地隔离。控制库是独立的可信输入，不能和作品目录一起恢复到旧快照。
import { DatabaseSync } from 'node:sqlite'
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto'
import path from 'node:path'
import {pathToFileURL} from 'node:url'
import fs from 'node:fs'
import { seal, unseal } from './seal.js'

// 仅用于已经存在的可信库。rw 禁止缺库时自动创建空文件。
const existing=file=>pathToFileURL(file).href+'?mode=rw'
const READONLY_ROLLBACK=776
function queryExisting(file,sql){
  const st=fs.lstatSync(file)
  if(!st.isFile()||!st.size||st.isSymbolicLink())fail()
  const attempt=readOnly=>{
    const db=new DatabaseSync(readOnly?file:existing(file),{readOnly,allowExtension:false})
    try{
      db.exec('PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=4000; PRAGMA temp_store=MEMORY')
      if(!readOnly)db.exec('PRAGMA synchronous=EXTRA')
      return db.prepare(sql).get()
    }finally{db.close()}
  }
  try{return attempt(true)}
  catch(e){
    // 首次只读打开命中热回滚日志。仅允许 SQLite 自己恢复，绝不手动清理日志。
    if(e.code!=='ERR_SQLITE_ERROR'||e.errcode!==READONLY_ROLLBACK)throw e
    return attempt(false)
  }
}

const fail = () => { throw Error('unavailable') }
const mac = (k, ...parts) => createHmac('sha256', k).update(JSON.stringify(parts)).digest()
export function vault({root, control, replica, key, scope, fault = ()=>{}}) {
  if (!Buffer.isBuffer(key) || key.length!==32 || typeof scope!=='string' || !scope ||
      !path.isAbsolute(root) || !path.isAbsolute(control)) fail()
  const a=path.resolve(root), b=path.resolve(control)
  if (path.parse(a).root!==path.parse(b).root ||
      ![path.relative(a,b),path.relative(b,a)].every(s=>s.startsWith('..'+path.sep))) fail()
  if(!path.isAbsolute(replica))fail()
  const c=path.resolve(replica)
  for(const other of [a,b]){
    if(path.parse(c).root!==path.parse(other).root ||
      ![path.relative(c,other),path.relative(other,c)].every(s=>s.startsWith('..'+path.sep))) fail()
  }
  const mirror=path.join(c,'recovery.sqlite')
  const proof=(blob,stamp)=>mac(signing,'recovery-v1',scope,stamp,blob)
  const file=path.join(a,'desk.sqlite'), witness=path.join(b,'control.sqlite')
  const encryption=mac(key,'desk-body-v1',scope), signing=mac(key,'desk-witness-v1',scope)
  const context='private-desk/v1/'+scope
  const tag=(blob,epoch,stamp)=>mac(signing,context,epoch,stamp,blob)
  function connect(create=false){
    if(!create){
      for(const f of [file,witness,mirror]){
        const st=fs.lstatSync(f)
        if(!st.isFile() || st.size===0 || st.isSymbolicLink()) fail()
      }
    }
    const db=new DatabaseSync(create?file:existing(file),{allowExtension:false})
    try {
      db.exec('PRAGMA busy_timeout=4000; PRAGMA trusted_schema=OFF; PRAGMA temp_store=MEMORY')
      db.prepare('ATTACH DATABASE ? AS ctl').run(create?witness:existing(witness))
      db.prepare('ATTACH DATABASE ? AS rescue').run(create?mirror:existing(mirror))
      for(const alias of ['main','ctl','rescue']){
        if(db.prepare('PRAGMA '+alias+'.journal_mode').get().journal_mode!=='delete') fail()
        db.exec('PRAGMA '+alias+'.synchronous=EXTRA; PRAGMA '+alias+'.secure_delete=ON')
      }
      for(const alias of ['main','ctl','rescue']){
        if(db.prepare('PRAGMA '+alias+'.synchronous').get().synchronous!==3)fail()
      }
      return db
    }catch(e){db.close();throw e}
  }
  const select=db=>db.prepare('SELECT d.blob,d.stamp,g.epoch,g.tag,r.copy,r.signature,r.pair FROM main.desk d, ctl.guard g, rescue.latest r WHERE d.id=1 AND g.id=1 AND r.id=1').get()
  function verify(row){
    if(!row || row.copy!==row.blob || row.pair!==row.stamp ||
      !timingSafeEqual(row.signature,proof(row.copy,row.pair)) || !timingSafeEqual(row.tag,tag(row.blob,row.epoch,row.stamp))) fail()
  }
  function decode(row){
    verify(row)
    const value=JSON.parse(unseal(row.blob,encryption,context))
    if(value.format!=='private-desk/v1'||!value.state||!value.pending) fail()
    return value
  }
  function transaction(write, create, run){
    const db=connect(create)
    try{
      db.exec(write?'BEGIN IMMEDIATE':'BEGIN')
      const out=run(db)
      db.exec('COMMIT')
      return out
    } catch(e) {
      try{db.exec('ROLLBACK')}catch{}
      throw e
    }finally{db.close()}
  }
  // 备份只含密文、配对随机值和独立校验码。恢复时绝不带回旧开关或票据。
  function readArchive(bytes){
    if(!Buffer.isBuffer(bytes)||bytes.length<70)fail()
    const signature=bytes.subarray(0,32)
    const stamp=bytes.subarray(32,68).toString('utf8')
    const blob=bytes.subarray(68).toString('utf8')
    if(!timingSafeEqual(signature,proof(blob,stamp)))fail()
    return blob
  }
  function provision(archive){
    const restored=archive===undefined?null:readArchive(archive)
    if([a,b,c].some(f=>fs.existsSync(f)))fail()
    // 前置布置，仅接受三个全新目录。不在普通访问时补建。
    fs.mkdirSync(a,{mode:0o700})
    fs.mkdirSync(b,{mode:0o700})
    fs.mkdirSync(c,{mode:0o700})
    transaction(true,true,db=>{
      db.exec('CREATE TABLE main.desk(id INTEGER PRIMARY KEY CHECK(id=1),blob TEXT NOT NULL,stamp TEXT NOT NULL);'+
        'CREATE TABLE rescue.latest(id INTEGER PRIMARY KEY CHECK(id=1),copy TEXT NOT NULL,pair TEXT NOT NULL,signature BLOB NOT NULL);'+
        'CREATE TABLE ctl.guard(id INTEGER PRIMARY KEY CHECK(id=1),epoch TEXT NOT NULL,tag BLOB NOT NULL)')
      const blank={format:'private-desk/v1',state:{items:{},receipts:{},nextSeq:1},pending:{}}
      const blob=restored??seal(JSON.stringify(blank),encryption,context)
      const stamp=randomUUID()
      db.prepare('INSERT INTO main.desk VALUES(1,?,?)').run(blob,stamp)
      db.prepare('INSERT INTO ctl.guard VALUES(1,?,?)').run('',tag(blob,'',stamp))
      db.prepare('INSERT INTO rescue.latest VALUES(1,?,?,?)').run(blob,stamp,proof(blob,stamp))
      verify(select(db))
    })
  }
  function archive(){
    const row=queryExisting(mirror,'SELECT copy,pair,signature FROM latest WHERE id=1')
    const bytes=Buffer.concat([row.signature,Buffer.from(row.pair),Buffer.from(row.copy)])
    readArchive(bytes)
    return bytes
  }
  function sync(db,blob,stamp){
    db.prepare('UPDATE rescue.latest SET copy=?,pair=?,signature=? WHERE id=1').run(blob,stamp,proof(blob,stamp))
  }
  function switchAccess(enabled){
    if(typeof enabled!=='boolean')fail()
    return transaction(true,false,db=>{
      if (!enabled) fault('close:before')
      const r=select(db)
      verify(r)
      const epoch=enabled?randomUUID():''
      const stamp=randomUUID()
      // 只在受信侧明确改变开关时换配对值。普通合上机会不走这里。
      db.prepare('UPDATE main.desk SET stamp=? WHERE id=1').run(stamp)
      db.prepare('UPDATE ctl.guard SET epoch=?,tag=? WHERE id=1').run(epoch,tag(r.blob,epoch,stamp))
      sync(db,r.blob,stamp)
      verify(select(db))
      return epoch
    })
  }
  // 关闭与提交同锁排序。提交后失去回执时，核对必须走新授权，不做补写。
  function current(epoch){
    if(!epoch)return false
    return queryExisting(witness,'SELECT epoch FROM guard WHERE id=1')?.epoch===epoch
  }
  function access(epoch, phase, action){
    if(!current(epoch))return {ok:false,code:'forbidden'}
    const write=phase!=='read'
    let touched=false
    const response=transaction(write,false,db=>{
      const r=select(db)
      if(!r || !epoch || r.epoch!==epoch)return {ok:false,code:'forbidden'}
      const data=decode(r)
      const {result,dirty=false}=action(data)
      if(dirty){
        if(!write)fail()
        const state=data.state
        state.receipts=Object.fromEntries(Object.keys(state.receipts).sort().map(id=>[id,state.receipts[id]]))
        const plain=JSON.stringify(data)
        const blob=seal(plain,encryption,context)
        fault(phase+':before-write',db)
        db.prepare('UPDATE main.desk SET blob=? WHERE id=1').run(blob)
        fault(phase+':body',db)
        db.prepare('UPDATE ctl.guard SET tag=? WHERE id=1').run(tag(blob,epoch,r.stamp))
        fault(phase+':before-mirror',db)
        sync(db,blob,r.stamp)
        fault(phase+':check',db)
        const check=select(db)
        if(check.epoch!==epoch || check.blob!==blob || JSON.stringify(decode(check))!==plain)fail()
        touched=true
        fault(phase+':verified',db)
      }
      return result
    })
    if(touched)fault(phase+':committed')
    return response
  }
  return {provision,switchAccess,access,current,archive}
}


