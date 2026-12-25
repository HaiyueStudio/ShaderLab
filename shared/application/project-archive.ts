import {PASS_IDS,validateProject,codeTabs,cameraFacing,type ShaderProject,type TextureAsset,type CodeId,type ShaderLanguage} from '../domain/model.js';
import {validateLibrary,type LibraryMetadata,type LibraryProject} from '../domain/library.js';
import {languageOf} from '../domain/sourceLanguage.js';
import {equalData} from '../domain/values.js';
import type {ShaderEnvironment} from '../ports/services.js';
import type {ArchiveBackend,ArchiveTransaction} from '../ports/archive.js';

export type VersionReason='saved'|'before-conversion'|'before-restore'|'draft-checkpoint';
interface Snapshot {project:Omit<ShaderProject,'assets'>;assets:string[]}
export interface VersionEntry {id:string;createdAt:string;reason:VersionReason;pass:CodeId;name:string}
interface Version extends VersionEntry {snapshot:Snapshot}
interface RecordEntry {format:1;id:string;name:string;modifiedAt:string;thumbnail:string;saved?:Snapshot;draft?:{snapshot:Snapshot;pass:CodeId;at:string;owner?:string};versions:Version[];deletedAt?:string;assetRefs:Record<string,string>;blobs:string[]}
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
const same=(a:Snapshot,b:Snapshot)=>JSON.stringify({...a.project,updatedAt:''})===JSON.stringify({...b.project,updatedAt:''})&&JSON.stringify(a.assets)===JSON.stringify(b.assets);
const equalAsset=(a:TextureAsset,b:TextureAsset)=>a.id===b.id&&a.name===b.name&&a.kind===b.kind&&(a.kind==='cubemap'&&b.kind==='cubemap'?Object.keys(a.faces).every(k=>a.faces[k as keyof typeof a.faces]===b.faces[k as keyof typeof b.faces]):a.kind!=='cubemap'&&b.kind!=='cubemap'&&a.dataUrl===b.dataUrl);

/** Shared local recovery/history semantics; assets are immutable, deduplicated
 * blobs so saving thirty versions does not duplicate videos thirty times. */
export class ProjectArchive {
  private cacheProject='';private assets=new Map<string,TextureAsset>();
  constructor(private readonly backend:ArchiveBackend,private readonly environment:ShaderEnvironment,readonly versionLimit=30){}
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
  private async edit(project:ShaderProject,change:(tx:ArchiveTransaction,r:RecordEntry,s:Snapshot)=>Promise<void>):Promise<void>{
    const value=validateProject(project);
    await this.backend.run(async tx=>{
      const r=this.record(await tx.get(key(value.id)))??{format:1,id:value.id,name:value.name,modifiedAt:this.environment.clock.nowISO(),thumbnail:'',versions:[],assetRefs:{},blobs:[]};
      // Deleting a work wins over a late autosave/checkpoint from its old editor.
      if(r.deletedAt)throw Error('作品已移到回收站，请先恢复后再编辑。');
      const s=await this.snapshot(tx,r,value);await change(tx,r,s);r.name=value.name;r.modifiedAt=this.environment.clock.nowISO();
      r.versions=r.versions.slice(-this.versionLimit);
      await this.writeAndPrune(tx,r);
    });
  }
  private async writeAndPrune(tx:ArchiveTransaction,r:RecordEntry) {
    const used=new Set([r.saved,r.draft?.snapshot,...r.versions.map(v=>v.snapshot)].flatMap(s=>s?.assets??[]));
    const unused=r.blobs.filter(blob=>!used.has(blob));r.blobs=r.blobs.filter(blob=>used.has(blob));
    r.assetRefs=Object.fromEntries(Object.entries(r.assetRefs).filter(([,blob])=>used.has(blob)));
    await tx.set(key(r.id),r);for(const blob of unused){await tx.remove(blob);this.assets.delete(blob);}
  }
  async save(project:ShaderProject,thumbnail?:string){
    await this.edit(project,async(_tx,r,s)=>{if(r.draft&&(same(r.draft.snapshot,s)||Date.parse(r.draft.snapshot.project.updatedAt)<Date.parse(s.project.updatedAt))){if(!same(r.draft.snapshot,s))this.version(r,r.draft.snapshot,'draft-checkpoint',r.draft.pass);delete r.draft;}if(!r.saved||!same(r.saved,s))this.version(r,s,'saved','image');r.saved=s;if(cameraFacing(project))r.thumbnail='';else if(thumbnail!==undefined)r.thumbnail=thumbnail;});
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
  async checkpoint(project:ShaderProject,reason:VersionReason,pass:CodeId='image'){await this.edit(project,async(_tx,r,s)=>{this.version(r,s,reason,pass);});}
  async draft(project:ShaderProject,pass:CodeId='image',owner?:string){await this.edit(project,async(_tx,r,s)=>{
    if(r.draft&&Date.parse(r.draft.snapshot.project.updatedAt)>Date.parse(s.project.updatedAt)){if(!same(r.draft.snapshot,s))this.version(r,s,'draft-checkpoint',pass);return;}
    if(r.saved&&same(r.saved,s)){if(!owner||!r.draft?.owner||r.draft.owner===owner)delete r.draft;return;}
    if(r.draft&&owner&&owner!==r.draft.owner&&!same(r.draft.snapshot,s))this.version(r,r.draft.snapshot,'draft-checkpoint',r.draft.pass);
    r.draft={snapshot:s,pass,at:this.environment.clock.nowISO(),...(owner?{owner}:{})};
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
    await this.backend.run(async tx => {
      const record = this.record(await tx.get(key(id)));
      if (!record?.saved || record.deletedAt || record.id !== id || record.saved.project.id !== id)
        throw Error('作品不存在。');
      // A newly saved snapshot may also be referenced by a history entry.
      const update = (s: Snapshot) => {
        const library = {tags: [], folder: '', favorite: false, ...s.project.library, ...patch};
        validateLibrary(library);
        return {...s, project: {...s.project, library}};
      };
      record.saved = update(record.saved);
      if (record.draft) record.draft.snapshot = update(record.draft.snapshot);
      await tx.set(key(id), record);
    });
  }
  async loadWork(id: string): Promise<ArchivedWork | null> {
    const read = this.backend.read?.bind(this.backend) ?? this.backend.run.bind(this.backend);
    return read(async tx => {
      const item = this.record(await tx.get(key(id)));
      if (!item?.saved || item.deletedAt) return null;
      const project = await this.materialize(tx,item.saved);
      return {project,thumbnail:cameraFacing(project)?'':item.thumbnail,savedAt:project.updatedAt};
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
  async restoreDraft(id?:string):Promise<{project:ShaderProject;pass:CodeId}|null>{
    const target = id ?? (await this.drafts())[0]?.id;
    if (!target) return null;
    return this.backend.run(async tx=>{
      const r=this.record(await tx.get(key(target)));
      if(!r || r.deletedAt || !r.draft) return null;
      if(r.id !== target || r.draft.snapshot.project.id !== target) throw Error('草稿记录损坏。');
      const project=await this.materialize(tx,r.draft.snapshot);
      return {project,pass:codeTabs(project).includes(r.draft.pass)?r.draft.pass:'image'};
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
  async trash() { return (await this.listTrash()).items; }
  async recover(id:string){await this.backend.run(async tx=>{const r=this.record(await tx.get(key(id)));if(!r?.deletedAt)throw Error('回收站中没有此作品。');delete r.deletedAt;await tx.set(key(id),r);});}
}
