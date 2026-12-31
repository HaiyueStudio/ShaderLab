import { crc32 } from '../../shared/dist/domain/sharing.js';
import { parseProject, codeTabs } from './model.js';
import { parseCreationBundle } from '../../shared/dist/domain/creationLibrary.js';
import { LEARNING_STORAGE } from '../../shared/dist/domain/learning.js';
import { parseScene } from './sceneSnapshot.js';
import { runRestore, type RestoreStep } from './restoreJournal.js';
import { restoreStudioExtra } from './studioExtras.js';
import type { GalleryStore } from './storage.js';

// ShaderLab emits stored (uncompressed) ZIP records. No filesystem extraction.
export function unpackBackup(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length),
    files = new Map<string, Uint8Array>();
  const decode = new TextDecoder('utf-8', { fatal: true });
  let at = 0;
  while (at + 30 <= bytes.length && view.getUint32(at, true) === 0x04034b50) {
    const n = view.getUint32(at + 18, true),
      length = view.getUint16(at + 26, true),
      start = at + 30 + length + view.getUint16(at + 28, true);
    const name = decode.decode(bytes.subarray(at + 30, at + 30 + length));
    if (
      !name ||
      files.has(name) ||
      name.includes('..') ||
      name.includes('\\') ||
      name.startsWith('/') ||
      view.getUint16(at + 8, true) ||
      view.getUint16(at + 6, true) & 9 ||
      view.getUint32(at + 22, true) !== n ||
      start + n > bytes.length ||
      files.size >= 301
    )
      throw Error('不支持的备份格式');
    const data = bytes.subarray(start, start + n);
    if (crc32(data) !== view.getUint32(at + 14, true)) throw Error('备份校验失败 ' + name);
    files.set(name, data);
    at = start + n;
  }
  const end = bytes.length - 22;
  if (
    !files.size ||
    end < at ||
    view.getUint32(end, true) !== 0x06054b50 ||
    view.getUint16(end + 10, true) !== files.size ||
    view.getUint32(end + 16, true) !== at
  )
    throw Error('备份不完整');
  return files;
}

const decoder = new TextDecoder('utf-8', { fatal: true });
const readText = async (file: Blob) => decoder.decode(await file.arrayBuffer());
const json = async (file: Blob) => JSON.parse(await readText(file));
async function digest(data: ArrayBuffer) {
  const hash = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hash), (v) => v.toString(16).padStart(2, '0')).join('');
}
type Files = Map<string, Blob>;
type Options = {
  progress?: (message: string) => void;
  warn?: (message: string) => void;
  writeExtra?: typeof restoreStudioExtra;
  digest?: string;
  restored?: (ids: string[]) => void;
};

// Retain slices of the source Files, never the decoded ZIPs or their projects.
async function indexPart(file: File, all: Files) {
  if (file.size > 130 * 1024 ** 2) throw Error('单个分包过大');
  const buffer = await file.arrayBuffer();
  let manifest;
  for (const [name, data] of unpackBackup(new Uint8Array(buffer))) {
    if (name === 'shaderlab-part.json') {
      manifest = JSON.parse(decoder.decode(data));
      if (!manifest || typeof manifest.batch !== 'string') throw Error('分包标识无效');
    } else {
      if (all.has(name)) throw Error('请仅选择同一批次的全部分包');
      all.set(name, file.slice(data.byteOffset, data.byteOffset + data.byteLength));
    }
  }
  return { manifest, hash: await digest(buffer) };
}
async function indexBackup(parts: File[], progress: Options['progress']) {
  if (!parts.length) throw Error('请选择 ShaderLab 备份');
  const all: Files = new Map(),
    hashes: string[] = [],
    manifests: { batch: string; index: number; last: boolean }[] = [];
  for (const [i, file] of parts.entries()) {
    progress?.('正在校验分包 ' + (i + 1) + ' / ' + parts.length);
    const { manifest, hash } = await indexPart(file, all);
    hashes.push(hash);
    if (manifest) manifests.push(manifest);
  }
  if (manifests.length) {
    manifests.sort((a, b) => a.index - b.index);
    if (
      manifests.length !== parts.length ||
      manifests.some((v, i) => v.batch !== manifests[0]!.batch || v.index !== i || v.last !== (i === parts.length - 1))
    )
      throw Error('备份分包缺失、重复或来自不同批次');
  }
  return { all, identity: await digest(new TextEncoder().encode(hashes.sort().join('')).slice().buffer) };
}

function parseTrack(item: { track?: unknown }) {
  if (!Array.isArray(item.track) || item.track.length > 18000) throw Error('无效录制');
  let previous = -1;
  for (const frame of item.track) {
    if (
      !Number.isFinite(frame?.t) ||
      (frame.hit!=null && !['point','normal','uv'].every(k=>Array.isArray(frame.hit[k]) &&
        frame.hit[k].length===(k==='uv'?2:3) && frame.hit[k].every(Number.isFinite))) ||
      frame.t < 0 ||
      frame.t < previous ||
      (frame.gesture !== undefined &&
        (!Array.isArray(frame.gesture) || frame.gesture.length !== 3 || !frame.gesture.every(Number.isFinite))) ||
      !Array.isArray(frame.keyboard) ||
      frame.keyboard.length !== 96 ||
      !frame.keyboard.every((v: number) => Number.isInteger(v) && v >= 0 && v <= 255) ||
      !Array.isArray(frame.keys) ||
      frame.keys.length > 256 ||
      !frame.keys.every((v: number) => Number.isInteger(v) && v >= 0 && v <= 255) ||
      !['mouse', 'gyro', 'acc', 'rotation'].every(
        (k) =>
          Array.isArray(frame[k]) && frame[k].length === (k === 'mouse' ? 4 : 3) && frame[k].every(Number.isFinite),
      )
    )
      throw Error('无效输入帧');
    previous = frame.t;
    frame.keyboard = Uint8Array.from(frame.keyboard);
  }

  return item.track;
}
type ProjectInfo = { name: string; passes: string[] };
type ProjectFile = { file: Blob; name: string; group: string; order: number; id: string };
async function projectStep(entry: ProjectFile, all: Files): Promise<RestoreStep> {
  const { file, name, order, group } = entry;
  const history = group === 'history';
  const sidecar = all.get((history ? 'versions/' : 'draft-meta/') + order + '.json');
  const meta = sidecar && group !== 'projects' ? await json(sidecar) : undefined;
  if (
    history &&
    sidecar &&
    (!meta || typeof meta.createdAt !== 'string' || !Number.isFinite(Date.parse(meta.createdAt)))
  )
    throw Error('无效历史记录');
  return {
    label: name,
    async prepare(ids) {
      const p = parseProject(await readText(file));
      p.id = ids.get(entry.id)!;
      const pass = codeTabs(p).find((id) => id === meta?.pass) ?? 'image';
      if (group === 'projects') return (archive) => archive.save(p);
      if (group === 'drafts') return (archive) => archive.draft(p, pass, undefined, undefined, true);
      const reason = ['before-conversion', 'before-restore', 'draft-checkpoint', 'saved'].includes(meta?.reason)
        ? meta.reason
        : 'before-restore';
      const path = 'versions/' + order + '/',
        raw = all.get(path + 'scene.json'),
        capture = all.get(path + 'input.json');
      const scene = raw
        ? await sceneData(
            all,
            path,
            await json(raw),
            { name: p.name, passes: p.passes.filter((v) => v.enabled).map((v) => v.id) },
            true,
          )
        : undefined;
      const files = { ...scene, ...(capture ? { track: parseTrack(await json(capture)) } : {}) };
      return (archive) => archive.checkpoint(p, reason, pass, meta, raw || capture ? files : undefined);
    },
  };
}
async function sceneData(
  all: Files,
  path: string,
  item: { settings?: unknown; sky?: unknown },
  info: ProjectInfo,
  validate: boolean,
) {
  const glb = all.get(path + 'model.glb'),
    hdr = all.get(path + 'environment.hdr');
  if ((glb?.size ?? 0) > 32 * 1024 ** 2 || (hdr?.size ?? 0) > 96 * 1024 ** 2) throw Error('场景附件过大');
  if (hdr && item.sky !== undefined) throw Error('环境贴图引用冲突');
  return parseScene(
    { saved: item.settings, model: await glb?.arrayBuffer(), sky: hdr ? await hdr.arrayBuffer() : item.sky },
    info.passes,
    validate,
  );
}
function attachmentStep(
  all: Files,
  name: string,
  path: string,
  kind: string,
  id: string,
  info: ProjectInfo,
  write: typeof restoreStudioExtra,
): RestoreStep {
  return {
    label: name,
    async prepare(ids) {
      const item = await json(all.get(name)!);
      const value = kind !== 'input' ? await sceneData(all, path, item, info, false) : parseTrack(item);
      await write(kind + ':' + ids.get(id), value);
    },
  };
}
export async function restoreBackup(
  store: Pick<GalleryStore, 'restoreTransaction'>,
  parts: File[],
  options: Options = {},
) {
  const { all, identity } = await indexBackup(parts, options.progress);
  if (options.digest && identity !== options.digest) throw Error('所选文件与恢复任务不一致');
  const projects: ProjectFile[] = [],
    info = new Map<string, ProjectInfo>(),
    trash = new Set<string>();
  const drafts = new Map<string, ProjectInfo>();
  const names = [...all.keys()].sort(),
    steps: RestoreStep[] = [],
    warnings: string[] = [];
  for (const name of names) {
    const m = /^(trash\/)?(projects|drafts|history)\/(\d+)-.*\.hyshader$/.exec(name);
    if (!m) continue;
    const file = all.get(name)!,
      p = parseProject(await readText(file)),
      group = m[2]!;
    projects.push({ file, name, group, order: +m[3]!, id: p.id });
    if (m[1]) trash.add(p.id);
    if (group === 'drafts')
      drafts.set(p.id, { name: p.name, passes: p.passes.filter((x) => x.enabled).map((x) => x.id) });
    if (!info.has(p.id) || group === 'projects')
      info.set(p.id, { name: p.name, passes: p.passes.filter((x) => x.enabled).map((x) => x.id) });
  }
  const rank = (p: ProjectFile) => ['projects', 'drafts', 'history'].indexOf(p.group);
  for (const entry of projects.sort((a, b) => rank(a) - rank(b) || a.order - b.order))
    steps.push(await projectStep(entry, all));
  for (const id of trash)
    steps.push({
      label: '回收站/' + info.get(id)!.name,
      prepare: async (ids) => (archive) => archive.remove(ids.get(id)!),
    });
  const library = all.get('library.hylib');
  if (library) {
    parseCreationBundle(await readText(library));
    steps.push({
      label: '素材库',
      async prepare() {
        const value = await readText(library);
        return (_, lib) => lib.import(value);
      },
    });
  }
  for (const name of names) {
    const m = /^(studio\/\d+\/(?:draft\/)?)(input|scene)\.json$/.exec(name);
    if (!m) continue;
    const file = all.get(name)!;
    let item;
    try {
      item = await json(file);
    } catch (e) {
      if (m[2] !== 'scene' || !(e instanceof SyntaxError || e instanceof TypeError)) throw e;
      warnings.push(name + ' 已跳过场景 · ' + String(e));
      continue;
    }
    const draft = m[1]!.endsWith('draft/');
    const project = (draft ? drafts : info).get(item?.id);
    if (!project) {
      if (m[2] !== 'scene') throw Error('缺少关联工程，请选择所有分包');
      warnings.push(name + ' 已跳过场景 · 缺少关联工程');
      continue;
    }
    if (m[2] === 'scene') {
      try {
        await sceneData(all, m[1]!, item, project, true);
      } catch (e) {
        if (e instanceof DOMException) throw e;
        warnings.push(project.name + ' 已跳过场景 · ' + String(e));
        continue;
      }
    } else parseTrack(item);
    steps.push(
      attachmentStep(
        all,
        name,
        m[1]!,
        draft ? 'scene-draft' : m[2]!,
        item.id,
        project,
        options.writeExtra ?? restoreStudioExtra,
      ),
    );
  }
  const learning = all.get('learning.json');
  if (learning) {
    const notes = Object.entries(await json(learning)).filter(
      ([k, v]) => (k === LEARNING_STORAGE || k.startsWith('shaderlab.tutorial.')) && typeof v === 'string',
    );
    if (notes.length)
      steps.push({
        label: '学习记录',
        async prepare() {
          for (const [k, v] of notes) if (localStorage.getItem(k) === null) localStorage.setItem(k, v as string);
        },
      });
  }
  if (!steps.length) throw Error('没有可恢复的内容');
  for (const msg of warnings) options.warn?.(msg);
  const size = parts.reduce((sum, f) => sum + f.size, 0);
  return runRestore(
    store,
    identity,
    [...info.keys()],
    steps,
    [
      parts.length +
        ' 包，共 ' +
        (size / 1024 ** 2).toFixed(1) +
        ' MiB，' +
        info.size +
        ' 个作品，' +
        steps.length +
        ' 项。',
      '作品创建独立副本，已有学习记录保留。',
      ...warnings,
    ].join('\n'),
    options.progress,
    parts.map((p) => p.name),
    options.restored,
  );
}
