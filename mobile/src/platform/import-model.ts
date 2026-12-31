import { getFileAccess, File, Dialogs } from '@nativescript/core';
import { pickFile } from '../files';
import { importModel, modelLimit } from '../../../web/src/modelImport.js';
async function bytes(file: string) {
  if (File.fromPath(file).size > modelLimit) throw Error('模型最大 32 MiB');
  return getFileAccess().readBufferAsync(file);
}
export async function loadModel(file: string, current: () => boolean) {
  return importModel(await bytes(file), async (name) => {
    if (!current() || !(await Dialogs.confirm('请选择模型附件 ' + name))) throw Error('已取消导入');
    const path = await pickFile('project');
    if (!current() || !path) throw Error('已取消导入');
    return bytes(path);
  });
}
