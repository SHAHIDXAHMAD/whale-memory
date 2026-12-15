import {randomUUID} from 'node:crypto'
import {entry} from './entry.mjs'
import {vault} from './core/vault.mjs'
import * as work from './core/workspace.js'
import {isPlainObject, cleanItemId, isInt} from './core/util.js'
import {fail} from './core/codes.js'

const tools=new Map(JSON.parse(entry()).tools.map(t=>[t.name,t.parameters]))
const handlers=new Map([
  ['workspace_read',work.read],['workspace_list',work.list],['workspace_create',work.create],
  ['workspace_save',work.save],['workspace_set_status',work.setStatus]
])
const nope=()=>fail('forbidden')
const bad=()=>fail('invalid')
function snapshot(name,args){
  const spec=tools.get(name)
  if(!spec || !isPlainObject(args) || spec.required.some(k=>!Object.hasOwn(args,k)))return
  const clean={}
  for(const k of Reflect.ownKeys(args)){
    if(!Object.hasOwn(spec.properties,k))return
    const {value}=Object.getOwnPropertyDescriptor(args,k)
    const field=spec.properties[k]
    if(field.type==='integer'?(!isInt(value)||value<field.minimum):typeof value!=='string')return
    if(k==='itemId'&&!cleanItemId(value))return
    clean[k]=value
  }
  return Object.freeze(clean)
}
const answer=r=>r.response??r
const plain=result=>({result})
const changed=result=>({result,dirty:true})
const success=data=>({ok:true,...data})
const unconfirmed=()=>fail('commit_unknown')

// 受信调用方持有这一层。只把 invoke 与固定说明交给私有上下文。
// ticket 必须由受信方核对对象身份和机会，不接受模型声称的身份或权限。
export function privateDesk(options){
  const {authorize,epoch}=options
  if(typeof authorize!=='function')throw TypeError('authorize required')
  const store=vault(options)
  function opportunity(ticket){
    const reads=new Map(), previews=new Set(), session=randomUUID()
    let active=true
    async function allowed(){
      if(!active||!epoch||!ticket)return false
      try{return (await authorize(ticket))===true && active}catch{return false}
    }
    async function perform(phase,fn){
      if(!await allowed()||!active){active=false; reads.clear(); previews.clear(); return nope()}
      try{
        const result=store.access(epoch,phase,fn)
        if(!await allowed()||!active||!store.current(epoch)){
          active=false;reads.clear();previews.clear()
          return phase==='read'||result.ok===false?nope():unconfirmed()
        }

        return result
      }catch{return phase==='read'?fail('storage_error'):unconfirmed()}
    }
    function finalize(id,explicit){
      return perform('finish',({state,pending})=>{
        const p=pending[id]
        if(!p) return plain(fail('not_found'))
        if(explicit ? !previews.has(id) : p.session!==session || p.epoch!==epoch)return plain(nope())
        // 仍须读过当前可编辑版本。新机会重新读正文，不继承前次读凭证。
        const result=handlers.get(p.name)(state,p.args,{readHead:new Map(reads)})
        if(!result.dirty)return plain(answer(result))
        delete pending[id]
        return changed(answer(result))
      })
    }
    function request(name,args={},id=randomUUID()){
      const deny=fn=>Object.freeze({run:async()=>fn()})
      if(!active||!handlers.has(name))return deny(nope)
      let payload
      try{payload=snapshot(name,args)}catch{return deny(bad)}
      if(!payload)return deny(bad)
      if(name==='workspace_list'||name==='workspace_read'){
        return Object.freeze({run:()=>perform('read',({state})=>plain(handlers.get(name)(state,payload,{readHead:reads})))})
      }

      const input={...payload,operationId:id}
      let running=false
      async function run(){
        if(!active)return nope()
        if(running)return unconfirmed()
        running=true
        try{
          const direct=name==='workspace_set_status'
          const result=await perform(direct?'status':'stage',({state,pending})=>{
            if(Object.hasOwn(state.discarded??{},id))return plain(fail('operation_conflict'))
            if(pending[id])return plain(unconfirmed())
            // 阶段 A 施工：同一事务内，任何待确认稿都封住该作用域的全部新写，包括直接状态写。
            if(Object.keys(pending).length>0)return plain(fail('unresolved'))
            const target=direct?state:structuredClone(state)
            const out=handlers.get(name)(target,input,{readHead:new Map(reads)})
            if(!out.dirty)return plain(answer(out))
            if(direct)return changed(out.response)
            if(name==='workspace_save' && Object.values(pending).some(p=>p.args.itemId===input.itemId))
              return plain(fail('conflict'))
            if(name==='workspace_create' && Object.values(pending).some(p=>
              p.name===name && p.args.title===input.title && p.args.text===input.text))return plain(fail('conflict'))
            pending[id]={name,args:input,session,epoch}
            return changed({staged:true})
          })
          // 只有作品库、控制库和防丢库共同提交后才交接。交接中断保留待确认稿。
          if(result.staged && options.onStaged){
            try{ if(await options.onStaged(id)!==true)return unconfirmed() }
            catch{return unconfirmed()}
          }
          const final=result.staged?await finalize(id,false):result
          if(result.staged && final.code==='forbidden')return unconfirmed()
          if(final.ok && payload.itemId)reads.delete(payload.itemId)
          return final
        }finally{running=false}
      }
      return Object.freeze({run,operationId:id,check:()=>check(id)})
    }
    const check=id=>perform('read',({state,pending})=>{
      if(typeof id!=='string')return plain(bad())
      return plain(success({state:Object.hasOwn(state.receipts,id)?'confirmed':
        Object.hasOwn(state.discarded??{},id)?'discarded':Object.hasOwn(pending,id)?'staged':'absent'}))
    })
    // 仅由受信的本人恢复界面显式调用。不进模型工具表，不在启动、list 或 read 时调用。
    const staged=()=>perform('read',({pending})=>plain(success({ids:Object.keys(pending).sort()})))
    async function inspect(id){
      const result=await perform('read',({pending})=>{
        if(typeof id!=='string'||!Object.hasOwn(pending,id))return plain(fail('not_found'))
        const {name,args,session:source,epoch:issued}=pending[id]
        const {operationId,...content}=args
        return plain(success({name,content,stale:source!==session||issued!==epoch}))
      })
      if(result.ok)previews.add(id)
      return result
    }
    async function discard(id,unstaged=false){
      if(!validId(id)||(!unstaged&&!previews.has(id)))return nope()
      const result=await perform('discard',({state,pending})=>{
        if(Object.hasOwn(pending,id)===unstaged||Object.hasOwn(state.receipts,id)||Object.hasOwn(state.discarded??{},id))
          return plain(bad())
        state.discarded??={}
        state.discarded[id]=true
        delete pending[id]
        return changed(success({}))
      })
      previews.delete(id)
      return result
    }
    async function confirm(id){
      if(typeof id!=='string'||!previews.has(id))return nope()
      const result=await finalize(id,true)
      if(result.ok){reads.delete(result.itemId);previews.delete(id)}
      return result
    }
    // 合成验证中的显式另存。只在原作品版本失配后允许，不碰已暂停的原件。
    async function saveCopy(id,title,retained){
      if(!validId(id)||(!retained&&!previews.has(id)))return nope()
      const draft=retained&&snapshot('workspace_save',retained)
      if(retained&&!draft)return bad()
      const result=await perform('copy',({state,pending})=>{
        if(Object.hasOwn(state.receipts,id)||Object.hasOwn(state.discarded??{},id)||(draft&&pending[id]))
          return plain(bad())
        const p=draft?{name:'workspace_save',args:draft}:pending[id]
        if(!p||p.name!=='workspace_save'||typeof title!=='string')return plain(bad())
        const source=state.items[p.args.itemId]
        if(!source||(source.version===p.args.baseVersion&&source.versions.at(-1).revision===p.args.baseRevision))return plain(bad())
        const r=work.create(state,{title,text:p.args.text,operationId:id})
        if(!r.dirty)return plain(answer(r))
        delete pending[id]
        return changed(r.response)
      })
      if(result.ok)previews.delete(id)
      return result
    }
    const prepare=(name,args)=>request(name,args)
    // 只供持有原请求的受信调用方，在确认旧写者已退出并重新授权之后使用。
    // 暂存中的请求只能走 inspect + confirm。未在当前机会重读时不能重投改稿。
    const validId=id=>typeof id==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(id)
    async function reoffer(id,name,args){
      if(!validId(id))return bad()
      if(!['workspace_create','workspace_save'].includes(name))return bad()
      return request(name,args,id).run()
    }
    return Object.freeze({entry,prepare,reoffer,invoke:(name,args)=>prepare(name,args).run(),check,staged,inspect,discard,confirm,saveCopy,
      revoke(){active=false;reads.clear();previews.clear()}})
  }
  return Object.freeze({opportunity})
}




