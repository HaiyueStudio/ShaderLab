import { withIcon } from './icons.js';
import { localizeText as L } from '../../shared/dist/views/i18n.js';
import type { ShaderApplication } from '../../shared/dist/application/application.js';
import type { ShaderRuntime } from './runtime.js';
import type { ShaderProject } from './model.js';
export function productElement<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', cls = '') {
  const n = document.createElement(tag);
  n.textContent = text;
  n.className = cls;
  return n;
}
export function productDialog(title: string) {
  const root = productElement('dialog', '', 'product-drawer'),
    head = productElement('header'),
    body = productElement('div', '', 'product-body'),
    error = productElement('p', '', 'recovery-error'),
    close = withIcon(productElement('button', '', 'icon-button'), 'close');
  close.ariaLabel = L('关闭', 'Close');
  close.onclick = () => root.close();
  head.append(productElement('h2', title), close);
  root.append(head, body, error);
  root.addEventListener('click', (e) => {
    if (e.target === root) {
      const r = root.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) root.close();
    }
  });
  root.addEventListener('close', () => root.remove(), { once: true });
  document.body.append(root);
  root.showModal();
  return { root, body, error };
}
export function action(text: string, fn: () => unknown) {
  const b = productElement('button', text, 'secondary');
  b.type = 'button';
  b.onclick = () => {
    if (b.disabled) return;
    b.disabled = true;
    void Promise.resolve()
      .then(fn)
      .catch((error) => {
        const target = b.closest('dialog')?.querySelector('.recovery-error');
        if (target) target.textContent = String(error);
        else window.dispatchEvent(new CustomEvent('shaderlab-recovery-error', { detail: String(error) }));
      })
      .finally(() => {
        b.disabled = false;
      });
  };
  return b;
}
export function input(label: string, value: string, type = 'text') {
  const row = productElement('label', '', 'product-field'),
    name = productElement('span', label),
    field = productElement('input');
  field.type = type;
  field.value = value;
  field.ariaLabel = label;
  row.append(name, field);
  return { row, field };
}
export function select<T extends string>(label: string, items: readonly T[], value: T) {
  const row = productElement('label', '', 'product-field'),
    field = productElement('select');
  field.ariaLabel = label;
  for (const value of items) {
    const o = productElement('option', value);
    o.value = value;
    field.append(o);
  }
  field.value = value;
  row.append(productElement('span', label), field);
  return { row, field };
}
export interface ProductPorts {
  store?:import('./storage.js').GalleryStore
  app: ShaderApplication;
  runtime(): ShaderRuntime | undefined;
  compile(): Promise<unknown>;
  changed(): void;
  flush(): void;
  download(bytes: BlobPart, name: string, type: string): void;
  open(project: ShaderProject): Promise<void>;
  selectedCode?():{text:string;line:number;at:number};
  find?(): void;
  selectPass?(id: import('./model.js').CodeId,offset?:number): void;
  creations?(): unknown;
  engineExport?(): unknown;
}
