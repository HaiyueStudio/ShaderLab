import { FrameArchive } from '../../shared/dist/domain/sharing.js';
import { action, productElement as el, type ProductPorts } from './toolDialog.js';
type Picker = { showDirectoryPicker?: (o: { mode: 'readwrite' }) => Promise<FileSystemDirectoryHandle> };
export function diskOption() {
  const row = el('label', '', 'product-field'),
    field = el('input');
  field.type = 'checkbox';
  row.hidden = !(window as Picker).showDirectoryPicker;
  row.append(el('span', '逐包写入本地目录 · 节省内存'), field);
  return { row, field };
}
export async function zipFolder(name: string) {
  const root = await (window as Picker).showDirectoryPicker!({ mode: 'readwrite' });
  return root.getDirectoryHandle(name + '-' + crypto.randomUUID(), { create: true });
}
export async function writeZipPart(folder: FileSystemDirectoryHandle, index: number, part: Blob) {
  const handle = await folder.getFileHandle('part-' + String(index).padStart(3, '0') + '.zip', {
    create: true,
  });
  const stream = await handle.createWritable();
  try {
    await stream.write(part);
    await stream.close();
  } catch (error) {
    await stream.abort().catch(() => {});
    throw error;
  }
}
export class BatchZip {
  private archive = new FrameArchive();
  private count = 0;
  private bytes = 0;
  private parts: Blob[] = [];
  constructor(private limit = 120 * 1024 ** 2) {}
  private directory?: FileSystemDirectoryHandle;
  private written = 0;
  async openFolder(name: string) {
    this.directory = await zipFolder(name);
  }
  private async drain() {
    if (!this.directory) return;
    while (this.parts.length) {
      await writeZipPart(this.directory, this.written + 1, this.parts[0]!);
      this.written++;
      this.parts.shift();
    }
  }
  async append(name: string, data: Uint8Array) {
    this.add(name, data);
    await this.drain();
  }
  private cut() {
    if (this.count) this.parts.push(new Blob([this.archive.finish()], { type: 'application/zip' }));
    this.archive = new FrameArchive();
    this.count = this.bytes = 0;
  }
  add(name: string, data: Uint8Array) {
    if (this.count >= 290 || this.bytes + data.length > this.limit) this.cut();
    this.archive.add(name, data);
    this.count++;
    this.bytes += data.length;
  }
  finish() {
    this.cut();
    return this.parts;
  }
  async save(host: HTMLElement, download: ProductPorts['download'], name: string) {
    const parts = this.finish();
    if (this.directory) {
      await this.drain();
      host.append(el('p', this.directory.name + ' · 已写入 ' + this.written + ' 个 ZIP'));
      return;
    }
    if (parts.length === 1) return download(parts[0]!, name + '.zip', 'application/zip');
    const box = el('section', '', 'parameter-card');
    box.append(el('strong', '已拆分为 ' + parts.length + ' 个独立 ZIP，请逐个下载'));
    parts.forEach((part, i) => {
      const label = name + '-' + String(i + 1).padStart(3, '0') + '.zip';
      box.append(action(label, () => download(part, label, part.type)));
    });
    host.append(box);
    box.scrollIntoView({ block: 'nearest' });
  }
}
