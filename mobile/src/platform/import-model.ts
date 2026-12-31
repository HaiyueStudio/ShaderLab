import { pickFile } from '../files';
import { decodeModel } from './model-job';
let sequence = 0;
export function loadModel(file: string, current: () => boolean) {
  const request = ++sequence;
  return decodeModel(
    file,
    () => request === sequence && current(),
    () => pickFile('model'),
  );
}
