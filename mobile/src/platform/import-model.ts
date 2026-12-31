import { pickFile } from '../files';
import { decodeModel } from './model-job';
let sequence = 0;
export function loadModel(file: string, current: () => boolean, progress?: (label: string) => void) {
  const request = ++sequence;
  return decodeModel(
    file,
    () => request === sequence && current(),
    () => pickFile('model'),
    progress,
  );
}

import { getFileAccess } from '@nativescript/core';
import { transferPath, releaseTransfer } from './temporary';
import { modelReady } from '../../../web/src/preparedModel.js';
export async function warmModel(bytes: ArrayBuffer | undefined, current: () => boolean) {
  if (!bytes || modelReady(bytes)) return bytes;
  const source = transferPath('saved.glb');
  try {
    await getFileAccess().writeBufferAsync(source, bytes);
    return await decodeModel(source, current, async () => null);
  } finally {
    releaseTransfer(source);
  }
}
