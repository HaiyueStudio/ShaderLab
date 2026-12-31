import { rememberModel, type PreparedModel } from './preparedModel.js';
let workerURL: URL;
export function configureModelLoader(url: URL) {
  workerURL = url;
}
export function loadModelFiles(files: File[] | ArrayBuffer, current: () => boolean) {
  return new Promise<ArrayBuffer | undefined>((resolve, reject) => {
    const worker = new Worker(workerURL, { type: 'module' });
    const timer = setInterval(() => {
      if (!current()) finish();
    }, 100);
    function finish(result?: PreparedModel, error?: string) {
      clearInterval(timer);
      worker.terminate();
      if (!current()) return resolve(undefined);
      if (error) reject(Error(error));
      else resolve(result ? rememberModel(result) : undefined);
    }
    worker.onmessage = ({ data }) => finish(data.result, data.error);
    worker.onerror = (e) => finish(undefined, e.message || '无法启动模型导入');
    worker.onmessageerror = () => finish(undefined, '无法读取模型数据');
    try {
      worker.postMessage(files);
    } catch (e) {
      finish(undefined, String(e));
    }
  });
}
