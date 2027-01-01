import { hasDetail, rememberDetail } from './meshDetail.js';
import { rememberModel, type PreparedModel } from './preparedModel.js';
let workerURL: URL;
export function configureModelLoader(url: URL) {
  workerURL = url;
}
export function loadDetail(model: ArrayBuffer, level: number, current: () => boolean) {
  if (hasDetail(model, level)) return Promise.resolve(model);
  return loadModelFiles(model, current, level);
}
export function loadModelFiles(files: File[] | ArrayBuffer, current: () => boolean, level = 0) {
  return new Promise<ArrayBuffer | undefined>((resolve, reject) => {
    const worker = new Worker(workerURL, { type: 'module' });
    const progress = level || Array.isArray(files) ? document.createElement('dialog') : undefined;
    let pending = 0,
      finished = false;
    if (progress) {
      progress.className = 'model-progress';
      progress.innerHTML =
        '<strong>正在导入模型</strong><progress></progress><span></span><button type="button">取消</button>';
      if (level) progress.querySelector('strong')!.textContent = '正在简化网格…';
      progress.querySelector('button')!.onclick = () => finish();
      progress.oncancel = () => finish();
      pending = window.setTimeout(() => {
        if (finished || !current()) return finish();
        document.body.append(progress);
        progress.showModal();
      }, 150);
    }
    const timer = setInterval(() => {
      if (!current()) finish();
    }, 100);
    function finish(result?: PreparedModel, error?: string, buffers?: ArrayBuffer[]) {
      if (finished) return;
      finished = true;
      clearInterval(timer);
      clearTimeout(pending);
      progress?.remove();
      worker.terminate();
      if (!current()) return resolve(undefined);
      if (error) reject(Error(error));
      else if (level && files instanceof ArrayBuffer && buffers) {
        try {
          rememberDetail(files, level, buffers);
          resolve(files);
        } catch (e) {
          reject(e);
        }
      } else resolve(result ? rememberModel(result) : undefined);
    }
    worker.onmessage = ({ data }) => {
      if (data.progress) {
        if (progress) progress.querySelector('span')!.textContent = data.progress;
        return;
      }
      finish(data.result, data.error, data.buffers);
    };
    worker.onerror = (e) => finish(undefined, e.message || '无法启动模型导入');
    worker.onmessageerror = () => finish(undefined, '无法读取模型数据');
    try {
      worker.postMessage(level ? { level, model: files } : files);
    } catch (e) {
      finish(undefined, String(e));
    }
  });
}
