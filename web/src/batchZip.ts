import { FrameArchive } from '../../shared/dist/domain/sharing.js';
import { action, productElement as el, type ProductPorts } from './toolDialog.js';
export class BatchZip {
  private archive = new FrameArchive();
  private count = 0;
  private bytes = 0;
  private parts: Blob[] = [];
  constructor(private limit = 120 * 1024 ** 2) {}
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
  save(host: HTMLElement, download: ProductPorts['download'], name: string) {
    const parts = this.finish();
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
