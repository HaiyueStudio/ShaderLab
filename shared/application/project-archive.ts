import {PASS_IDS,validateProject,codeTabs,cameraFacing,type ShaderProject,type TextureAsset,type CodeId,type ShaderLanguage} from '../domain/model.js';
import {validateLibrary,type LibraryMetadata,type LibraryProject} from '../domain/library.js';
import {languageOf} from '../domain/sourceLanguage.js';
import {equalData,utf8Length} from '../domain/values.js';
import type {ShaderEnvironment} from '../ports/services.js';
import type {ArchiveBackend,ArchiveTransaction} from '../ports/archive.js';

export type VersionReason='saved'|'before-conversion'|'before-restore'|'draft-checkpoint';
export type VersionFiles = Partial<Record<'saved'|'sky'|'model'|'track',unknown>>;
interface Snapshot {files?:Record<string,string>;project:Omit<ShaderProject,'assets'>;assets:string[]}
export interface VersionEntry {label?:string;tags?:string[];pinned?:boolean;id:string;createdAt:string;reason:VersionReason;pass:CodeId;name:string}
interface Version extends VersionEntry {snapshot:Snapshot}
interface RecordEntry {format:1;id:string;name:string;modifiedAt:string;thumbnail:string;saved?:Snapshot;saveToken?:string;draft?:{identity?:string;base?:string|null;snapshot:Snapshot;pass:CodeId;at:string;owner?:string};versions:Version[];deletedAt?:string;assetRefs:Record<string,string>;blobs:string[]}
export type SaveBase = string | null;
function draftIdentity(d:NonNullable<RecordEntry['draft']>){
  return d.identity??JSON.stringify([d.at,d.owner,d.base,d.pass,d.snapshot.project.updatedAt,d.snapshot.files]);
}
function token(record:RecordEntry):SaveBase {
  return record.saved ? record.saveToken ?? 'legacy:'+record.saved.project.updatedAt : null;
}
// Older archives kept an empty shell after the last draft was discarded.
function emptyRecord(r:RecordEntry) {
  return r.saved===undefined && r.draft===undefined && !r.versions.length &&
    !r.blobs.length && !Object.keys(r.assetRefs).length && !r.saveToken;
}
export class SaveConflict extends Error {
  constructor(){super('此作品已在另一个窗口保存，请先比较版本。');}
}
export interface DraftEntry {id:string;name:string;modifiedAt:string;pass:CodeId;saved:boolean}
export interface TrashEntry {id:string;name:string;deletedAt:string}
export interface ArchivedWork {project:ShaderProject;thumbnail:string;savedAt:string}
export interface ArchivedWorkSummary {
  project: LibraryProject;
  thumbnail: string;
  passCount: number;
  imageLanguage: ShaderLanguage;
  usesCamera: boolean;
}
export function summarizeWork(project: Snapshot['project'], thumbnail: string): ArchivedWorkSummary {
  const {id,name,description,updatedAt,library} = project;
  return {
    project: {id,name,description,updatedAt,...(library?{library}:{})},
    thumbnail,
    passCount: project.passes.filter(pass => pass.enabled).length,
    imageLanguage: languageOf(project,'image'),
    usesCamera: project.passes.some(pass => pass.enabled && pass.channels.some(channel => channel.kind === 'camera')),
  };
}
const key=(id:string)=>'record:'+id;
function sameFile(a:unknown,b:unknown):boolean{
  if(a===b)return true;
  if(a instanceof ArrayBuffer&&b instanceof ArrayBuffer){
    if(a.byteLength!==b.byteLength)return false;
    const x=new Uint8Array(a),y=new Uint8Array(b);
    for(let i=0;i<x.length;i++)if(x[i]!==y[i])return false;
    return true;
  }
  if(ArrayBuffer.isView(a)&&ArrayBuffer.isView(b)){
    if(a.byteLength!==b.byteLength)return false;
    const x=new Uint8Array(a.buffer,a.byteOffset,a.byteLength),y=new Uint8Array(b.buffer,b.byteOffset,b.byteLength);
    return x.every((v,i)=>v===y[i]);
  }
  if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
  return Object.keys(a).length===Object.keys(b).length&&Object.entries(a).every(([k,v])=>Object.prototype.hasOwnProperty.call(b,k)&&sameFile(v,(b as Record<string,unknown>)[k]));
}
const same=(a:Snapshot,b:Snapshot)=>JSON.stringify(a.files)===JSON.stringify(b.files)&&JSON.stringify({...a.project,updatedAt:''})===JSON.stringify({...b.project,updatedAt:''})&&JSON.stringify(a.assets)===JSON.stringify(b.assets);
const equalAsset=(a:TextureAsset,b:TextureAsset)=>a.id===b.id&&a.name===b.name&&a.kind===b.kind&&(a.kind==='cubemap'&&b.kind==='cubemap'?Object.keys(a.faces).every(k=>a.faces[k as keyof typeof a.faces]===b.faces[k as keyof typeof b.faces]):a.kind!=='cubemap'&&b.kind!=='cubemap'&&a.dataUrl===b.dataUrl);

/** Shared local recovery/history semantics; assets are immutable, deduplicated
 * blobs so saving thirty versions does not duplicate videos thirty times. */
export class ProjectArchive {
  private cacheProject='';private assets=new Map<string,TextureAsset>();
  // Native snapshots replace binary buffers instead of mutating them. Only reuse
  // a cached reference when it is still owned by this committed project record.
  private readonly binaryRefs=new WeakMap<ArrayBuffer,string>();
  constructor(private readonly backend:ArchiveBackend,private readonly environment:ShaderEnvironment,readonly versionLimit=30,private readonly immutableBinary=false){}
  private record(value:unknown):RecordEntry|undefined {
    if(value===undefined)return;
    if(!value||typeof value!=='object')throw Error('作品恢复记录损坏；原始文件已保留。');
    const r=value as RecordEntry;if(r.format!==1||typeof r.id!=='string'||!Array.isArray(r.versions)||!Array.isArray(r.blobs)||!r.assetRefs)throw Error('作品恢复记录损坏；原始文件已保留。');return r;
  }
  private async snapshot(tx:ArchiveTransaction,r:RecordEntry,project:ShaderProject):Promise<Snapshot>{
    if(this.cacheProject!==r.id){this.cacheProject=r.id;this.assets.clear();}
    const assets:string[]=[];
    for(const asset of project.assets){
      let blob=Object.prototype.hasOwnProperty.call(r.assetRefs,asset.id)?r.assetRefs[asset.id]:undefined;
      const cached=blob?this.assets.get(blob):undefined;
      const existing=cached??(blob?await tx.get(blob) as TextureAsset|undefined:undefined);
      if(!existing||!equalAsset(existing,asset)){
        blob='blob:'+r.id+':'+this.environment.ids.next();await tx.set(blob,asset);r.blobs.push(blob);Object.defineProperty(r.assetRefs,asset.id,{value:blob,enumerable:true,writable:true,configurable:true});
      }
      this.assets.set(blob!,asset);assets.push(blob!);
    }
    const {assets:_,...rest}=project;return {project:rest,assets};
  }
  private async materialize(tx:Pick<ArchiveTransaction,'get'>,snapshot:Snapshot):Promise<ShaderProject>{
    const assets:TextureAsset[]=[];for(const blob of snapshot.assets){const asset=await tx.get(blob);if(!asset)throw Error('历史版本的素材缺失，未覆盖当前作品。');assets.push(asset as TextureAsset);}
    return validateProject({...snapshot.project,assets});
  }
  private async edit(project:ShaderProject,change:(tx:ArchiveTransaction,r:RecordEntry,s:Snapshot)=>Promise<void>,expected?:SaveBase):Promise<void>{
    const value=validateProject(project);
    await this.backend.run(async tx=>{
      const r=this.record(await tx.get(key(value.id)))??{format:1,id:value.id,name:value.name,modifiedAt:this.environment.clock.nowISO(),thumbnail:'',versions:[],assetRefs:{},blobs:[]};
      // Deleting a work wins over a late autosave/checkpoint from its old editor.
      if(r.deletedAt)throw Error('作品已移到回收站，请先恢复后再编辑。');
      if(expected!==undefined && token(r)!==expected) throw new SaveConflict();
      const s=await this.snapshot(tx,r,value);if(r.saved?.files)s.files={...r.saved.files};await change(tx,r,s);r.name=value.name;r.modifiedAt=this.environment.clock.nowISO();
      let discard=r.versions.filter(v=>!v.pinned).length-this.versionLimit
      r.versions=r.versions.filter(v=>v.pinned||discard--<=0);
      await this.writeAndPrune(tx,r);
    });
  }
  private async writeAndPrune(tx:ArchiveTransaction,r:RecordEntry) {
    const used=new Set([r.saved,r.draft?.snapshot,...r.versions.map(v=>v.snapshot)].flatMap(s=>[...s?.assets??[],...Object.values(s?.files??{})]));
    const unused=r.blobs.filter(blob=>!used.has(blob));r.blobs=r.blobs.filter(blob=>used.has(blob));
    r.assetRefs=Object.fromEntries(Object.entries(r.assetRefs).filter(([,blob])=>used.has(blob)));
    if(emptyRecord(r))await tx.remove(key(r.id));
    else await tx.set(key(r.id),r);
    for(const blob of unused){await tx.remove(blob);this.assets.delete(blob);}
  }
  async save(project:ShaderProject,thumbnail?:string){
    await this.saveChecked(project,undefined,thumbnail);
  }
  // The same transaction owns the project, attachment references and pruning.
  private async attach(tx:ArchiveTransaction,r:RecordEntry,s:Snapshot,files?:VersionFiles){
    if(!files)return;
    const refs=s.files??={};
    for(const [name,data] of Object.entries(files)){
      if(data===undefined){delete refs[name];continue;}
      const cached=this.immutableBinary&&data instanceof ArrayBuffer?this.binaryRefs.get(data):undefined;
      if(cached&&r.blobs.includes(cached)){refs[name]=cached;continue;}
      if(!(this.immutableBinary&&data instanceof ArrayBuffer)){
        const candidates=new Set([r.draft?.snapshot.files?.[name],refs[name]]);
        let reused=false;
        for(const ref of candidates)if(ref&&sameFile(await tx.get(ref),data)){
          refs[name]=ref;reused=true;break;
        }
        if(reused)continue;
      }
      const blob=(data instanceof ArrayBuffer?'binary:':'blob:')+r.id+':'+this.environment.ids.next();
      await tx.set(blob,data);r.blobs.push(blob);refs[name]=blob;
      if(this.immutableBinary&&data instanceof ArrayBuffer)this.binaryRefs.set(data,blob);
    }
  }
  async versionFiles(id:string,version?:string,draft=false){return (await this.sceneEntry(id,version,draft)).files;}
  async sceneEntry(id:string,version?:string,draft=false,expectedDraft?:string,include?:readonly (keyof VersionFiles)[]){
    return this.backend.run(async tx=>{
      const r=this.record(await tx.get(key(id)));
      if(expectedDraft&&(!r?.draft||draftIdentity(r.draft)!==expectedDraft))throw Error('草稿已更新，请重新打开。');
      const s=version?r?.versions.find(v=>v.id===version)?.snapshot:(draft?r?.draft?.snapshot:undefined)??r?.saved;
      const files:VersionFiles={};
      for(const [name,ref] of Object.entries(s?.files??{})){
        // Hover previews don't consume the HDR environment or recorded input.
        if(include&&!include.includes(name as keyof VersionFiles))continue;
        const data=await tx.get(ref);
        if(data===undefined)throw Error('历史版本附件缺失');
        if(this.immutableBinary&&data instanceof ArrayBuffer)this.binaryRefs.set(data,ref);
        Object.assign(files,{[name]:data});
      }
      return {files,base:!r?null:draft&&r.draft?.base!==undefined?r.draft.base:token(r)};
    })
  }
  /** Compare and publish in one transaction, even when timestamps coincide. */
  async saveChecked(project:ShaderProject,expected:SaveBase|undefined,thumbnail?:string,owner?:string,scene=false,files?:VersionFiles,recoveredDraft?:string|null){
    let version='';
    await this.edit(project,async(_tx,r,s)=>{
      await this.attach(_tx,r,s,files);
      const restored=r.draft&&recoveredDraft===draftIdentity(r.draft);
      const own=r.draft&&(!owner||!r.draft.owner||owner===r.draft.owner);
      const sameEdit=r.draft&&recoveredDraft!==undefined&&owner&&owner===r.draft.owner&&
        r.draft.snapshot.project.updatedAt===s.project.updatedAt;
      if (r.draft && (restored || sameEdit || (own && (same(r.draft.snapshot,s) ||
          Date.parse(r.draft.snapshot.project.updatedAt)<Date.parse(s.project.updatedAt))) ||
          (recoveredDraft===undefined&&same(r.draft.snapshot,s)))) {
        if(!same(r.draft.snapshot,s)) this.version(r,r.draft.snapshot,'draft-checkpoint',r.draft.pass);
        delete r.draft;
      }
      const changed=!r.saved||!same(r.saved,s);
      if(changed) this.version(r,s,'saved','image');
      version=r.saveToken=changed||scene ? this.environment.ids.next() : token(r)!;
      r.saved=s;
      if(scene&&files?.saved)await _tx.set('sync-scene:'+r.id,version);
      if(cameraFacing(project)) r.thumbnail='';
      else if(thumbnail!==undefined) r.thumbnail=thumbnail;
    },expected);
    return version;
  }
  /** Attaching a rendered preview never creates history or overwrites a newer save. */
  async updateThumbnail(project:ShaderProject,thumbnail:string):Promise<boolean>{
    const expected=validateProject(project);
    if(cameraFacing(expected))return false;
    return this.backend.run(async tx=>{const r=this.record(await tx.get(key(project.id)));if(!r||r.deletedAt||!r.saved)return false;
      if(!equalData(await this.materialize(tx,r.saved),expected))return false;
      r.thumbnail=thumbnail;await tx.set(key(r.id),r);return true;
    });
  }
  private version(r:RecordEntry,snapshot:Snapshot,reason:VersionReason,pass:CodeId){
    const last=r.versions.at(-1);if(last&&last.reason===reason&&same(last.snapshot,snapshot))return;
    r.versions.push({id:this.environment.ids.next(),createdAt:this.environment.clock.nowISO(),reason,pass,name:snapshot.project.name,snapshot});
  }
  private describe(v:Version,meta:Partial<VersionEntry>){
    v.label=String(meta.label??'').slice(0,80);v.pinned=meta.pinned===true
    v.tags=Array.isArray(meta.tags)?meta.tags.slice(0,12).map(x=>String(x).slice(0,32)):[]
  }
  async labelVersion(id:string,version:string,meta:Partial<VersionEntry>){
    await this.backend.run(async tx=>{
      const r=this.record(await tx.get(key(id))),v=r?.versions.find(v=>v.id===version)
      if(!r||r.deletedAt||!v)throw Error('版本已不存在')
      this.describe(v,meta);await this.writeAndPrune(tx,r)
    })
  }
  async checkpoint(project:ShaderProject,reason:VersionReason,pass:CodeId='image',meta?:Partial<VersionEntry>,files?:VersionFiles){await this.edit(project,async(_tx,r,s)=>{
    await this.attach(_tx,r,s,files);
    this.version(r,s,reason,pass)
    if(meta){
      const v=r.versions.at(-1)!
      this.describe(v,meta)
      if(typeof meta.createdAt==='string'&&Number.isFinite(Date.parse(meta.createdAt)))v.createdAt=meta.createdAt
    }
  });}
  async draft(project:ShaderProject,pass:CodeId='image',owner?:string,base?:SaveBase,scene=false,files?:VersionFiles){await this.edit(project,async(_tx,r,s)=>{
    await this.attach(_tx,r,s,files);
    if(r.draft&&Date.parse(r.draft.snapshot.project.updatedAt)>Date.parse(s.project.updatedAt)){if(!same(r.draft.snapshot,s))this.version(r,s,'draft-checkpoint',pass);return;}
    if(!scene&&r.saved&&same(r.saved,s)){if(!owner||!r.draft?.owner||r.draft.owner===owner)delete r.draft;return;}
    if(r.draft&&owner&&owner!==r.draft.owner&&!same(r.draft.snapshot,s))this.version(r,r.draft.snapshot,'draft-checkpoint',r.draft.pass);
    r.draft={identity:this.environment.ids.next(),base:base===undefined?token(r):base,snapshot:s,pass,at:this.environment.clock.nowISO(),...(owner?{owner}:{})};
  });}
  private async records(tx:ArchiveTransaction){const values:RecordEntry[]=[];for(const name of await tx.keys())if(name.startsWith('record:')){const r=this.record(await tx.get(name));if(r)values.push(r);}return values;}
  // A broken record must not hide unrelated projects. Storage/transaction errors
  // still propagate; a malformed native JSON file is local to its own key.
  private async scan<T>(project: (record: RecordEntry) => T | undefined) {
    const read = this.backend.read?.bind(this.backend) ?? this.backend.run.bind(this.backend);
    return read(async tx => {
      const items: T[] = [], unreadable: string[] = [];
      for (const name of await tx.keys()) {
        if (!name.startsWith('record:')) continue;
        const id = name.slice('record:'.length);
        let raw: unknown;
        try { raw = await tx.get(name); }
        catch (error) {
          if (!(error instanceof SyntaxError)) throw error;
          unreadable.push(id);
          continue;
        }
        try {
          const record = this.record(raw);
          if (!record || record.id !== id) throw Error('记录 ID 无效');
          const item = project(record);
          if (item !== undefined) items.push(item);
        } catch { unreadable.push(id); }
      }
      return {items, unreadable};
    });
  }

  async listSummaries() {
    const {items, unreadable} = await this.scan(item => {
      if (!item.saved || item.deletedAt) return;
      const project = item.saved.project;
      if (project?.id !== item.id || typeof project.name !== 'string' || typeof project.updatedAt !== 'string')
        throw Error('作品恢复记录损坏；原始文件已保留。');
      const summary = summarizeWork(project, item.thumbnail);
      if (summary.usesCamera) summary.thumbnail = '';
      return summary;
    });
    return {works: items.sort((a,b) => b.project.updatedAt.localeCompare(a.project.updatedAt)), unreadable};
  }

  setFavorite(id: string, favorite: boolean) {
    return this.updateLibrary(id, {favorite});
  }

  // Only apply fields changed in the dialog. The saved work and its draft may have diverged.
  organize(id: string, before: LibraryMetadata | undefined, after: LibraryMetadata) {
    validateLibrary(after);
    const patch: Partial<LibraryMetadata> = {};
    if ((before?.folder ?? '') !== after.folder) patch.folder = after.folder;
    if ((before?.favorite ?? false) !== after.favorite) patch.favorite = after.favorite;
    if (JSON.stringify(before?.tags ?? []) !== JSON.stringify(after.tags)) patch.tags = [...after.tags];
    if (!Object.keys(patch).length) return Promise.resolve();
    return this.updateLibrary(id, patch);
  }

  private async updateLibrary(id: string, patch: Partial<LibraryMetadata>) {
    return this.backend.run(async tx => {
      const record = this.record(await tx.get(key(id)));
      if (!record?.saved || record.deletedAt || record.id !== id || record.saved.project.id !== id)
        throw Error('作品不存在。');
      // A newly saved snapshot may also be referenced by a history entry.
      const update = (s: Snapshot) => {
        const library = {tags: [], folder: '', favorite: false, ...s.project.library, ...patch};
        validateLibrary(library);
        return {...s, project: {...s.project, library}};
      };
      const before = token(record);
      record.saved = update(record.saved);
      record.saveToken = this.environment.ids.next();
      if(record.draft && record.draft.base===before) record.draft.base=record.saveToken;
      if (record.draft) record.draft.snapshot = update(record.draft.snapshot);
      await tx.set(key(id), record);
      return {before,after:record.saveToken};
    });
  }
  async loadWork(id: string): Promise<(ArchivedWork & {base:SaveBase}) | null> {
    const read = this.backend.read?.bind(this.backend) ?? this.backend.run.bind(this.backend);
    return read(async tx => {
      const item = this.record(await tx.get(key(id)));
      if (!item?.saved || item.deletedAt) return null;
      const project = await this.materialize(tx,item.saved);
      return {project,base:token(item),thumbnail:cameraFacing(project)?'':item.thumbnail,savedAt:project.updatedAt};
    });
  }
  async list():Promise<ArchivedWork[]>{return this.backend.run(async tx=>{const result:ArchivedWork[]=[];for(const r of await this.records(tx))if(!r.deletedAt&&r.saved)result.push({project:await this.materialize(tx,r.saved),thumbnail:r.thumbnail,savedAt:r.saved.project.updatedAt});return result.sort((a,b)=>b.savedAt.localeCompare(a.savedAt));});}
  async listDrafts() {
    const result = await this.scan<DraftEntry>(r => {
      if (r.deletedAt || !r.draft) return;
      const {snapshot, at, pass} = r.draft;
      if (snapshot?.project?.id !== r.id || typeof snapshot.project.name !== 'string' ||
          !Array.isArray(snapshot.assets) || typeof at !== 'string' || !Number.isFinite(Date.parse(at)) ||
          !['common','sound',...PASS_IDS].includes(pass))
        throw Error('草稿记录损坏。');
      return {id:r.id, name:snapshot.project.name, modifiedAt:at, pass, saved:!!r.saved};
    });
    result.items.sort((a,b) => b.modifiedAt.localeCompare(a.modifiedAt));
    return result;
  }
  async drafts() { return (await this.listDrafts()).items; }
  async restoreDraft(id?:string):Promise<{project:ShaderProject;pass:CodeId;base:SaveBase;identity:string}|null>{
    const target = id ?? (await this.drafts())[0]?.id;
    if (!target) return null;
    return this.backend.run(async tx=>{
      const r=this.record(await tx.get(key(target)));
      if(!r || r.deletedAt || !r.draft) return null;
      if(r.id !== target || r.draft.snapshot.project.id !== target) throw Error('草稿记录损坏。');
      const project=await this.materialize(tx,r.draft.snapshot);
      return {project,identity:draftIdentity(r.draft),base:r.draft.base===undefined?token(r):r.draft.base,pass:codeTabs(project).includes(r.draft.pass)?r.draft.pass:'image'};
    });
  }
  async discardDraft(id:string,owner?:string){await this.backend.run(async tx=>{const r=this.record(await tx.get(key(id)));if(r&&!r.deletedAt&&r.draft&&(!owner||!r.draft.owner||r.draft.owner===owner)){delete r.draft;await this.writeAndPrune(tx,r);}});}
  async history(id:string):Promise<VersionEntry[]>{return this.backend.run(async tx=>(this.record(await tx.get(key(id)))?.versions??[]).map(({snapshot:_,...v})=>v).reverse());}
  async loadVersion(id:string,version:string):Promise<ShaderProject>{return this.backend.run(async tx=>{const r=this.record(await tx.get(key(id))),v=r?.versions.find(v=>v.id===version);if(!r||r.deletedAt||!v)throw Error('历史版本不存在或作品已删除。');return this.materialize(tx,v.snapshot);});}
  async remove(id:string){await this.backend.run(async tx=>{const r=this.record(await tx.get(key(id)));if(r){r.deletedAt=this.environment.clock.nowISO();await tx.set(key(id),r);}});}
  async listTrash() {
    const result = await this.scan<TrashEntry>(r => {
      if (!r.deletedAt) return;
      if (typeof r.name !== 'string' || typeof r.deletedAt !== 'string' || !Number.isFinite(Date.parse(r.deletedAt)))
        throw Error('回收站记录损坏。');
      return {id:r.id, name:r.name, deletedAt:r.deletedAt};
    });
    result.items.sort((a,b) => b.deletedAt.localeCompare(a.deletedAt));
    return result;
  }
  /** List only keys and version IDs. Never load media to display the storage panel. */
  async maintenance() {
    return this.scan(r=>({
      id:r.id, name:r.name, saved:!!r.saved, draft:!!r.draft, deletedAt:r.deletedAt,
      history:r.versions.filter(v=>!v.pinned).map(entry=>entry.id)
    }));
  }
  async cleanup(selection: readonly {id:string;deletedAt?:string|undefined;history:readonly string[]}[],kind:'trash'|'history') {
    return this.backend.run(async tx=>{
      let removed=0;
      for(const item of selection){
        const r=this.record(await tx.get(key(item.id)));
        if(!r || r.id!==item.id)continue;
        if(kind==='trash'){
          if(!item.deletedAt || item.deletedAt!==r.deletedAt)continue;
          if(r.blobs.some(blob=>typeof blob!=='string'||(!blob.startsWith('blob:'+r.id+':')&&!blob.startsWith('binary:'+r.id+':'))))throw Error('素材索引无效');
          for(const blob of r.blobs)await tx.remove(blob);
          await tx.remove(key(r.id));
          await tx.remove('sync-scene:'+r.id);
          await this.backend.onPurge?.(tx,r.id);
          removed++;
        }else if(!r.deletedAt && !item.deletedAt){
          const ids=new Set(item.history);
          const kept=r.versions.filter(entry=>entry.pinned||!ids.has(entry.id));
          if(kept.length===r.versions.length)continue;
          removed+=r.versions.length-kept.length;
          r.versions=kept;
          await this.writeAndPrune(tx,r);
        }
      }
      return removed;
    });
  }
  /** Collect immutable data once per reference, under one consistent archive read. */
  async bundle(ids?:readonly string[],maxBytes=128*1024*1024) {
    const selected=ids&&new Set(ids);
    return this.backend.run(async tx=>{
      const records:RecordEntry[]=[],entries=new Map<string,unknown>();
      let used=0;
      const charge=(n:number)=>{used+=n;if(used>maxBytes)throw Error('工程包超过 128 MiB，请分批选择作品或清理历史版本')};
      for(const name of await tx.keys()){
        if(!name.startsWith('record:')||selected&&!selected.has(name.slice(7)))continue;
        const record=this.record(await tx.get(name));
        if(!record||emptyRecord(record))continue;
        if(!record.saved&&!record.draft&&!record.versions.length)throw Error('备份缺少作品');
        const item={...record,thumbnail:''};
        if(item.draft){item.draft={...item.draft};delete item.draft.owner}
        charge(utf8Length(JSON.stringify(item)));
        records.push(item);
        for(const ref of record.blobs){
          if(entries.has(ref))continue;
          const value=await tx.get(ref);
          if(value===undefined)throw Error('作品附件缺失，未生成不完整的备份');
          charge(value instanceof ArrayBuffer?value.byteLength:utf8Length(JSON.stringify(value)));
          entries.set(ref,value)
        }
      }
      if(!records.length||selected&&records.length!==selected.size)throw Error('请选择有效的作品');
      return {records,entries}
    })
  }
  /** Import into fresh IDs in a single transaction. Never trust archive keys, ownership or save tokens. */
  async importBundle(records:readonly unknown[],entries:ReadonlyMap<string,unknown>,validateFiles:(files:VersionFiles,id:string,project:Readonly<ShaderProject>)=>void){
    return this.backend.run(async tx=>{
      if(!records.length||records.length>5000)throw Error('无效的备份数量');
      const imported:string[]=[];
      const now=this.environment.clock.nowISO()
      const next=()=>this.environment.ids.next()
      let count=0
      for(const raw of records){
        const item=this.record(raw)
        if(item&&emptyRecord(item))continue;
        if(!item||(!item.saved&&!item.draft&&!item.versions.length))throw Error('备份缺少作品')
        const id=next()
        if(await tx.get(key(id))!==undefined)throw Error('作品编号冲突')
        const r:RecordEntry={format:1,id,name:'',modifiedAt:now,thumbnail:'',versions:[],assetRefs:{},blobs:[]}
        const read=(ref:string)=>{
          if(typeof ref!=='string'||!entries.has(ref))throw Error('缺少附件')
          return entries.get(ref)
        }
        const restore=async(source:Snapshot)=>{
          if(++count>25000||!Array.isArray(source.assets)||source.assets.length>16||source.project.id!==item.id)throw Error('工程包索引错误')
          const project=validateProject({...source.project,id,assets:source.assets.map(read)})
          const files:VersionFiles={}
          for(const field of ['model','sky','track','saved'] as const){
            const ref=source.files?.[field]
            if(ref!==undefined)files[field]=read(ref)
          }
          validateFiles(files,id,project)
          const snap=await this.snapshot(tx,r,project)
          await this.attach(tx,r,snap,files)
          r.name=project.name
          return snap
        }
        for(const v of item.versions){
          if(!['saved','before-conversion','before-restore','draft-checkpoint'].includes(v.reason)||!Number.isFinite(Date.parse(v.createdAt)))throw Error('历史版本元数据错误')
          const snapshot=await restore(v.snapshot)
          const entry:Version={id:next(),snapshot,reason:v.reason,name:snapshot.project.name,createdAt:v.createdAt,pass:codeTabs(snapshot.project as ShaderProject).includes(v.pass)?v.pass:'image'}
          this.describe(entry,v);r.versions.push(entry)
        }
        if(item.draft){
          const snapshot=await restore(item.draft.snapshot)
          r.draft={snapshot,identity:next(),at:now,pass:codeTabs(snapshot.project as ShaderProject).includes(item.draft.pass)?item.draft.pass:'image'}
        }
        if(item.saved){r.saved=await restore(item.saved);r.saveToken=next()}
        // Preserve conflicts without trusting incoming tokens as local identifiers.
        if(r.draft){
          const base=item.draft?.base
          r.draft.base=base===undefined||base===token(item)?token(r):next()
        }
        if(item.deletedAt)r.deletedAt=now
        await this.writeAndPrune(tx,r)
        imported.push(id)
      }
      if(!imported.length)throw Error('备份没有可恢复的作品')
      return imported
    })
  }
  async backup(emit:(group:string,project:ShaderProject,metadata?:VersionEntry,draftPass?:CodeId)=>void,includeHistory=false,drain? :()=>Promise<void>) {
    const read=this.backend.read?.bind(this.backend)??this.backend.run.bind(this.backend);
    // Disk writes must not suspend an IndexedDB transaction. In streaming
    // mode, pin the immutable refs in the record and reopen reads as needed.
    const visit=async(tx:Pick<ArchiveTransaction,'keys'|'get'>)=>{
      const skipped:string[]=[];
      for(const name of await tx.keys()){
        if(!name.startsWith('record:'))continue;
        const raw=await tx.get(name);
        let r: RecordEntry|undefined;
        try { r=this.record(raw); } catch { skipped.push(name); continue; }
        if(!r)continue;
        const prefix=r.deletedAt?'trash/':'';
        const add=async(group:string,s?:Snapshot,meta?:VersionEntry)=>{
          if(!s)return;
          if(!Array.isArray(s.assets)||s.assets.some(key=>typeof key!=='string')||s.project?.id!==r.id){
            skipped.push(prefix+group+'/'+r.id);return;
          }
          let project:ShaderProject;
          try{project=await this.materialize(tx,s);}
          catch(error){if(error instanceof Error && error.name!=='Error')throw error; skipped.push(prefix+group+'/'+r.id);return;}
          emit(prefix+group,project,meta,group==='drafts'?r.draft?.pass:undefined);
          if(drain)await drain();
        };
        await add('projects',r.saved);
        await add('drafts',r.draft?.snapshot);
        if(includeHistory)for(const v of r.versions){
          if(!v?.snapshot){skipped.push(prefix+'history/'+r.id);continue;}
          const {snapshot,...meta}=v;await add('history',snapshot,meta);
        }
      }
      return skipped;
    };
    return drain?visit({keys:()=>read(tx=>tx.keys()),get:key=>read(tx=>tx.get(key))}):read(visit);
  }
  async trash() { return (await this.listTrash()).items; }
  async recover(id:string){await this.backend.run(async tx=>{const r=this.record(await tx.get(key(id)));if(!r?.deletedAt)throw Error('回收站中没有此作品。');delete r.deletedAt;await tx.set(key(id),r);});}
}
