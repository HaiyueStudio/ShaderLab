import { readModelFiles } from './modelImport.js';
import { modelBuffers, prepareModel } from './preparedModel.js';
self.onmessage = async (event: MessageEvent<File[] | ArrayBuffer>) => {
  try {
    const result = prepareModel(event.data instanceof ArrayBuffer ? event.data : await readModelFiles(event.data));
    self.postMessage({ result }, { transfer: modelBuffers(result) });
  } catch (e) {
    self.postMessage({ error: String(e) });
  }
};
