import { StackLayout, ImageSource, Slider, Switch, Label, TextField } from '@nativescript/core';
import { NativeCanvasTextures } from '@haiyue/native/engine';
import type { NativeStudio } from '../studio';
import type { NativeShaderRuntime } from '../gpu-runtime';
import type { MobileProjects } from '../storage';
import type { NativeCreationPorts } from './creation-tools';
import { type ShaderProject, type CodeId } from '../project';
import { body, action, text, field, panel } from './product-tools';
import { pickNative } from './presentation';
export interface StudioPorts extends NativeCreationPorts {
  renderer: NativeShaderRuntime;
  studio: NativeStudio;
  projects: MobileProjects;
  refresh(): void;
  jump(id: CodeId, line: number): void;
  history(): Promise<unknown>;
  imageDataUrl(file: string): string;
}
export type Pixels = { width: number; height: number; pixels: Uint8Array; raw?: Float32Array };
export function previewSource(r: NativeShaderRuntime, p: Pixels) {
  const raster = new NativeCanvasTextures(r.engine.device);
  try {
    const cv = raster.createCanvas2D(p.width, p.height),
      ctx = cv.getContext('2d')!,
      data = ctx.createImageData(p.width, p.height);
    data.data.set(p.pixels);
    ctx.putImageData(data, 0, 0);
    return ImageSource.fromBase64Sync(cv.toDataURL('image/png').split(',')[1]!);
  } finally {
    raster.dispose();
  }
}
export function number(value: TextField, min = -1e6, max = 1e6) {
  const n = Number(value.text);
  if (!value.text?.trim() || !Number.isFinite(n) || n < min || n > max)
    throw Error('请输入 ' + min + ' 到 ' + max + ' 之间的数值');
  return n;
}
export type Screen = (u: StudioUI) => void;
export class StudioUI {
  private owner: string;
  private content = body();
  private error = text('');
  private modal: ReturnType<typeof panel>;
  private cleanup?: () => void;
  private epoch = 0;
  private busy = false;
  closed = false;
  get app() {
    return this.p.app;
  }
  get r() {
    return this.p.renderer;
  }
  get s() {
    return this.p.studio;
  }
  constructor(
    readonly p: StudioPorts,
    private home: Screen,
  ) {
    this.owner = p.app.state.session;
    this.modal = panel(p.page, '创作工作台', this.content, () => {
      this.closed = true;
      this.cleanup?.();
    });
    this.modal.page.accessibilityIdentifier = 'studio-panel';
    this.show(home);
  }
  show(screen: Screen) {
    if (this.closed) return;
    this.cleanup?.();
    this.cleanup = undefined;
    this.epoch++;
    this.content.removeChildren();
    this.error = text('', 'muted');
    if (screen !== this.home) this.button('‹ 返回工作台', () => this.show(this.home));
    this.content.addChild(this.error);
    screen(this);
  }
  leave(fn: () => void) {
    this.cleanup = fn;
  }
  async close() {
    this.modal.close();
    await this.modal.closed;
  }
  assert() {
    if (this.closed || this.app.disposed || this.app.state.session !== this.owner || this.r.studio !== this.s)
      throw Error('编辑会话已关闭');
  }
  note(msg: string) {
    this.error.text = msg;
  }
  label(value: string, style = 'muted') {
    const v = text(value, style);
    this.content.addChild(v);
    return v;
  }
  add(v: Parameters<StackLayout['addChild']>[0]) {
    this.content.addChild(v);
  }
  input(name: string, value: unknown = '') {
    return field(this.content, name, String(value));
  }
  toggle(name: string, value = false) {
    this.label(name);
    const v = new Switch();
    v.checked = value;
    this.add(v);
    return v;
  }
  slider(min: number, max: number, value: number, change: (v: number) => void) {
    const v = new Slider();
    v.minValue = min;
    v.maxValue = max;
    v.value = value;
    v.on('valueChange', () => change(v.value));
    this.add(v);
    return v;
  }
  button(name: string, fn: () => unknown, interrupt = false) {
    const epoch = this.epoch;
    return action(
      this.content,
      name,
      async () => {
        if (epoch !== this.epoch || (this.busy && !interrupt)) return;
        this.assert();
        if (!interrupt) this.busy = true;
        try {
          await fn();
        } finally {
          if (!interrupt) this.busy = false;
        }
      },
      this.error,
    );
  }
  select<T extends string>(name: string, items: readonly T[], value: T, change?: (v: T) => void) {
    const b = this.button(name + ' · ' + value, async () => {
      const selected = await pickNative(
        b,
        name,
        items.map((v) => ({ value: v, label: v })),
        value,
      );
      if (selected) {
        value = selected as T;
        b.text = name + ' · ' + value;
        change?.(value);
      }
    });
    return () => value;
  }
  async change(edit: (doc: ShaderProject) => void) {
    this.assert();
    this.app.change(edit);
    this.p.refresh();
    await this.p.compile();
  }
}
