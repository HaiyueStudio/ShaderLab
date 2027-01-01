import { buildDetail } from '../../../web/src/meshDetail.js';
import { getFileAccess, File, Utils, isAndroid } from '@nativescript/core';
import { TextDecoder as NativeDecoder } from '@nativescript/canvas';
import { modelLimit, importModel } from '../../../web/src/modelImport.js';
import { modelBuffers, prepareModel } from '../../../web/src/preparedModel.js';
import { writeBytes } from './byte-writer';
if (!globalThis.TextDecoder) Object.defineProperty(globalThis, 'TextDecoder', { value: NativeDecoder });

function copy(source: string, target: string) {
  if (!isAndroid) {
    const manager = NSFileManager.defaultManager;
    if (Number(manager.attributesOfItemAtPathError(source).fileSize()) > modelLimit) throw Error('文件最大 32 MiB');
    if (!manager.copyItemAtPathToPathError(source, target)) throw Error('文件复制失败');
    return;
  }
  const resolver = Utils.android.getApplicationContext().getContentResolver();
  const uri = android.net.Uri.parse(source);
  const key = android.provider.OpenableColumns.SIZE;
  const rows = resolver.query(uri, [key], null!, null!, null!);
  try {
    const column = rows?.getColumnIndex(key) ?? -1;
    if (column >= 0 && rows.moveToFirst() && !rows.isNull(column) && rows.getLong(column) > modelLimit)
      throw Error('文件最大 32 MiB');
  } finally {
    rows?.close();
  }
  const input = resolver.openInputStream(uri);
  if (!input) throw Error('无法读取文件');
  try {
    const output = new java.io.FileOutputStream(target);
    try {
      const buffer = Array.create('byte', 65536);
      let n = 0,
        total = 0;
      while ((n = input.read(buffer)) !== -1) {
        if ((total += n) > modelLimit) throw Error('文件最大 32 MiB');
        output.write(buffer, 0, n);
      }
    } finally {
      output.close();
    }
  } finally {
    input.close();
  }
}
async function read(path: string) {
  if (File.fromPath(path).size > modelLimit) throw Error('模型最大 32 MiB');
  return getFileAccess().readBufferAsync(path);
}
let provide: ((file: string) => void) | undefined;
globalThis.onmessage = async ({ data }: MessageEvent) => {
  try {
    if (data.attachment) {
      provide?.(data.attachment);
      return;
    }
    if (data.level) {
      const result = buildDetail(await read(data.source), data.level);
      result.forEach((buffer, i) => writeBytes(data.outputs[i], new Uint8Array(buffer)));
      postMessage({ count: result.length });
      return;
    }
    if (data.copy) {
      copy(data.copy, data.target);
      postMessage({ count: 0 });
      return;
    }
    postMessage({ progress: '读取模型、材质与附件' });
    const bytes = await importModel(await read(data.source), async (name) => {
      const path = await new Promise<string>((resolve) => {
        provide = resolve;
        postMessage({ need: name });
      });
      return read(path);
    });
    postMessage({ progress: '合并网格并构建拾取索引' });
    const buffers = modelBuffers(prepareModel(bytes));
    buffers.forEach((buffer, i) => writeBytes(data.outputs[i], new Uint8Array(buffer)));
    postMessage({ count: buffers.length });
  } catch (e) {
    postMessage({ error: String(e) });
  }
};
