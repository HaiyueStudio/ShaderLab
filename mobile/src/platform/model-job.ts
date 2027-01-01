import { getFileAccess, Dialogs } from '@nativescript/core';
import { hasDetail, rememberDetail } from '../../../web/src/meshDetail.js';
import { rememberModel } from '../../../web/src/preparedModel.js';
import { transferPath, releaseTransfer } from './temporary';

// NativeScript worker messages are JSON. Exchange large typed arrays through
// private transfer files so neither thread needs to serialize vertex arrays.
type Job = { copy: string; target: string } | { source: string; outputs: string[]; level?: number };
export async function modelJob(
  job: Job,
  current: () => boolean,
  attachment?: (name: string) => Promise<string>,
  progress?: (label: string) => void,
) {
  const worker = new Worker(new URL('./model-worker.ts', import.meta.url));
  try {
    return await new Promise<number>((resolve, reject) => {
      const timer = setInterval(() => {
        if (!current()) end(Error('已取消导入'));
      }, 100);
      let done = false;
      function end(error?: unknown, count = 0) {
        if (done) return;
        done = true;
        clearInterval(timer);
        if (error) reject(error);
        else resolve(count);
      }
      worker.onerror = (e) => end(Error(e.message || '模型后台处理失败'));
      worker.onmessage = async ({ data }) => {
        if (done) return;
        try {
          if (data.progress) {
            progress?.(data.progress);
            return;
          }
          if (data.error) throw Error(data.error);
          if (data.need && attachment) {
            const file = await attachment(data.need);
            if (!done) worker.postMessage({ attachment: file });
          } else end(undefined, data.count);
        } catch (e) {
          end(e);
        }
      };
      try {
        worker.postMessage(job);
      } catch (e) {
        end(e);
      }
    });
  } finally {
    worker.terminate();
  }
}
export async function warmDetail(model: ArrayBuffer, level: number, current: () => boolean) {
  if (!current()) throw Error('已取消简化');
  if (hasDetail(model, level)) return;
  const source = transferPath('detail-source'),
    outputs = Array.from({ length: 5 }, (_, i) => transferPath('detail-' + i));
  try {
    const files = getFileAccess();
    await files.writeBufferAsync(source, new Uint8Array(model));
    if (!current()) throw Error('已取消简化');
    const n = await modelJob({ source, level, outputs }, current);
    if (n !== outputs.length) throw Error('简化结果不完整');
    const data: ArrayBuffer[] = [];
    for (const name of outputs) {
      data.push(await files.readBufferAsync(name));
      if (!current()) throw Error('已取消简化');
    }
    rememberDetail(model, level, data);
  } finally {
    for (const path of [source, ...outputs]) releaseTransfer(path);
  }
}
export async function copyModel(source: string, name = 'model', current = () => true) {
  const target = transferPath(name);
  try {
    await modelJob({ copy: source, target }, current);
    return target;
  } catch (e) {
    releaseTransfer(target);
    throw e;
  }
}
export async function decodeModel(
  source: string,
  current: () => boolean,
  pick: () => Promise<string | null>,
  progress?: (label: string) => void,
) {
  const files: string[] = [];
  let closed = false;
  try {
    if (!current()) throw Error('已取消导入');
    const outputs = Array.from({ length: 8 }, (_, i) => transferPath('mesh-' + i));
    files.push(...outputs);
    const count = await modelJob(
      { source, outputs },
      current,
      async (name) => {
        if (!current() || !(await Dialogs.confirm('请选择模型附件 ' + name)) || !current() || closed)
          throw Error('已取消导入');
        const file = await pick();
        if (!file) throw Error('已取消导入');
        if (closed) {
          releaseTransfer(file);
          throw Error('已取消导入');
        }
        files.push(file);
        return file;
      },
      progress,
    );
    if (!current() || ![6, 8].includes(count)) throw Error('模型处理未完成');
    progress?.('准备顶点与索引数据');
    const data: ArrayBuffer[] = [];
    for (const path of outputs.slice(0, count)) {
      data.push(await getFileAccess().readBufferAsync(path));
      if (!current()) throw Error('已取消导入');
    }
    const [bytes, positions, indices, normals, uv, extra, nodes, order] = data;
    return rememberModel({
      bytes,
      mesh: {
        extra: new Float32Array(extra),
        positions: new Float32Array(positions),
        indices: new Uint32Array(indices),
        normals: new Float32Array(normals),
        textureCoordinates: [{ set: 0, data: new Float32Array(uv) }],
      },
      tree: nodes ? { nodes: new Float32Array(nodes), order: new Uint32Array(order) } : undefined,
    });
  } finally {
    closed = true;
    files.forEach(releaseTransfer);
  }
}
