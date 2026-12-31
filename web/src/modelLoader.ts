import { rememberModel, type PreparedModel } from './preparedModel.js';
let workerURL: URL;
export function configureModelLoader(url: URL) {
  workerURL = url;
}
export function loadModelFiles(files: File[] | ArrayBuffer, current: () => boolean) {
  return new Promise<ArrayBuffer | undefined>((resolve, reject) => {
    const worker = new Worker(workerURL, { type: 'module' });
    const progress = Array.isArray(files) ? document.createElement('dialog') : undefined;
    let pending = 0,
      finished = false;
    if (progress) {
      progress.className = 'model-progress';
      progress.innerHTML =
        '<strong>正在导入模型</strong><progress></progress><span></span><button type="button">取消</button>';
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
    function finish(result?: PreparedModel, error?: string) {
      if (finished) return;
      finished = true;
      clearInterval(timer);
      clearTimeout(pending);
      progress?.remove();
      worker.terminate();
      if (!current()) return resolve(undefined);
      if (error) reject(Error(error));
      else resolve(result ? rememberModel(result) : undefined);
    }
    worker.onmessage = ({ data }) => {
      if (data.progress) {
        if (progress) progress.querySelector('span')!.textContent = data.progress;
        return;
      }
      finish(data.result, data.error);
    };
    worker.onerror = (e) => finish(undefined, e.message || '无法启动模型导入');
    worker.onmessageerror = () => finish(undefined, '无法读取模型数据');
    try {
      worker.postMessage(files);
    } catch (e) {
      finish(undefined, String(e));
    }
  });
}
