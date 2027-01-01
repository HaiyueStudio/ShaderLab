import { buildDetail } from './meshDetail.js';
import { readModelFiles } from './modelImport.js';
import { modelBuffers, prepareModel } from './preparedModel.js';
self.onmessage = async (event: MessageEvent<File[] | ArrayBuffer | { model: ArrayBuffer; level: number }>) => {
  try {
    if ('level' in event.data) {
      const buffers = buildDetail(event.data.model, event.data.level);
      self.postMessage({ buffers }, { transfer: buffers });
      return;
    }
    self.postMessage({ progress: '读取并转换模型和贴图' });
    const bytes = event.data instanceof ArrayBuffer ? event.data : await readModelFiles(event.data);
    self.postMessage({ progress: '合并网格并构建拾取索引' });
    const result = prepareModel(bytes);
    self.postMessage({ result }, { transfer: modelBuffers(result) });
  } catch (e) {
    self.postMessage({ error: String(e) });
  }
};
