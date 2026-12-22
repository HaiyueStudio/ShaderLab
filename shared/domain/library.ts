import type {ShaderProject} from './model.js';
export interface LibraryMetadata{tags:string[];folder:string;favorite:boolean}
export function withFavorite<T extends {library?:LibraryMetadata}>(project:T, favorite:boolean) {
  return {...project, library:{tags:[], folder:'', ...project.library, favorite}};
}
export type LibraryProject = Pick<ShaderProject,'id'|'name'|'description'|'updatedAt'|'library'>;
export function validateLibrary(value:unknown){if(value===undefined)return;const p=value as LibraryMetadata;if(!p||!Array.isArray(p.tags)||p.tags.length>12||p.tags.some(v=>typeof v!=='string'||!v.trim()||v.length>30)||new Set(p.tags).size!==p.tags.length||typeof p.folder!=='string'||p.folder.length>60||typeof p.favorite!=='boolean')throw Error('作品标签、文件夹或收藏设置无效。');}
export interface LibraryFilter{query?:string;folder?:string;tag?:string;favorites?:boolean;sort?:'updated'|'name'|'oldest'}
export function filterLibrary<T extends {project:LibraryProject}>(items:readonly T[],filter:LibraryFilter):T[]{
 const query=(filter.query??'').trim().toLocaleLowerCase();return items.filter(({project:p})=>(!query||[p.name,p.description,p.library?.folder,...p.library?.tags??[]].join(' ').toLocaleLowerCase().includes(query))&&(!filter.folder||p.library?.folder===filter.folder)&&(!filter.tag||p.library?.tags.includes(filter.tag))&&(!filter.favorites||p.library?.favorite)).slice().sort((a,b)=>filter.sort==='name'?a.project.name.localeCompare(b.project.name):filter.sort==='oldest'?a.project.updatedAt.localeCompare(b.project.updatedAt):b.project.updatedAt.localeCompare(a.project.updatedAt));
}
export function duplicateProject(project:ShaderProject,id:string,at:string):ShaderProject{return{...JSON.parse(JSON.stringify(project)),id,updatedAt:at,name:(project.name+' · Copy').slice(0,120)};}
/** Import conflicts create a sibling project; never overwrite local work or history. */
export function receiveProject(incoming:ShaderProject,existing:readonly ShaderProject[],id:string,at:string){const saved=existing.find(p=>p.id===incoming.id);const stable=(value:unknown):unknown=>Array.isArray(value)?value.map(stable):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([key,item])=>[key,stable(item)])):value;const canonical=(p:ShaderProject)=>JSON.stringify(stable({...p,updatedAt:''}));if(!saved||canonical(saved)===canonical(incoming))return incoming;return{...duplicateProject(incoming,id,at),name:(incoming.name+' · Imported').slice(0,120)};}
