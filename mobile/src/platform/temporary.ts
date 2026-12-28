import { File, knownFolders, path, Utils, isAndroid, Folder } from '@nativescript/core';

const active = new Set<string>();
const directory = () => knownFolders.temp().getFolder('shaderlab-transfers');
export function transferPath(name: string) {
  const basename = name.replace(/^.*[\\/]/, '');
  const file = path.join(directory().path, crypto.randomUUID() + '-' + basename);
  active.add(file);
  return file;
}
export function releaseTransfer(file: string) {
  if (!active.delete(file)) return;
  try {
    if (File.exists(file)) File.fromPath(file).removeSync();
  } catch {
    /* Retry old files at startup. */
  }
}
export async function withTransfer<T>(file: string, consume: (file: string) => Promise<T>) {
  try {
    return await consume(file);
  } finally {
    releaseTransfer(file);
  }
}
export async function sweepTransfers() {
  // Android recipients read their FileProvider copy after the chooser returns.
  const cutoff = Date.now() - 24 * 60 * 60 * 1000;
  async function prune(folder: Folder, shared = false) {
    for (const file of await folder.getEntities()) {
      if (!(file instanceof File) || active.has(file.path)) continue;
      if (shared && !/^[a-f0-9-]+-ShaderLab-\d+\.hybackup$/i.test(file.name)) continue;
      if (file.lastModified.getTime() < cutoff) await file.remove().catch(() => {});
    }
  }
  await prune(directory());
  if (isAndroid) {
    const cache = Utils.android.getApplicationContext().getCacheDir().getAbsolutePath();
    await prune(Folder.fromPath(path.join(cache, 'haiyue-share')), true);
  }
}
