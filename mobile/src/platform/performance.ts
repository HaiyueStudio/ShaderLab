import { appearance, setAppearance } from './appearance';
import {
  ApplicationSettings as prefs,
  Application,
  Device,
  Dialogs,
  isAndroid,
  knownFolders,
  type Page,
} from '@nativescript/core';
import { quality, modes, PreviewPolicy } from '../preview-policy';
import { shareFile } from '../files';
import type { NativeShaderRuntime } from '../gpu-runtime';
import { action, body, panel, text } from './product-tools';
import { pickNative } from './presentation';

const key = 'shaderlab.preview.quality.v1',
  safe = 'shaderlab.preview.safe',
  journal = 'shaderlab.preview.events';
export const manual = (id: string) =>
  prefs.getBoolean(safe, false) ||
  prefs.getBoolean('shaderlab.running.' + id, false) ||
  prefs.getBoolean('shaderlab.thumbnail.' + id, false);
export function markRun(id: string, active: boolean) {
  const k = 'shaderlab.running.' + id;
  if (active) prefs.setBoolean(k, true);
  else prefs.remove(k);
  prefs.remove('shaderlab.thumbnail.' + id);
}
type EventKind = '设备丢失' | '内存警告' | '编译失败' | '预览重建' | '草稿保存失败' | '异常恢复' | '预览初始化失败';
export function eventLog(kind: EventKind) {
  try {
    const events = JSON.parse(prefs.getString(journal, '[]')!);
    prefs.setString(journal, JSON.stringify([...events.slice(-39), { date: new Date().toISOString(), kind }]));
  } catch {}
}
function power() {
  if (isAndroid) {
    const pm = Application.android.context.getSystemService(
      android.content.Context.POWER_SERVICE,
    ) as android.os.PowerManager;
    return {
      low: pm.isPowerSaveMode(),
      heat: android.os.Build.VERSION.SDK_INT >= 29 ? Math.max(0, pm.getCurrentThermalStatus() - 1) : 0,
    };
  }
  const state = NSProcessInfo.processInfo;
  return { low: state.lowPowerModeEnabled, heat: Number(state.thermalState) };
}
export function manage(r: NativeShaderRuntime) {
  const policy = (r.policy = new PreviewPolicy());
  let last = -Infinity;
  return (now: number) => {
    if (now - last < 1000) return;
    last = now;
    const { low, heat } = power();
    policy.update(quality(prefs.getString(key, '')!), r.status().fps, heat, low, now);
  };
}
export function performancePanel(page: Page, r?: NativeShaderRuntime, reset?: () => void) {
  const ui = body(),
    err = text(''),
    desc = text(''),
    q = quality(prefs.getString(key, '')!);
  const modal = panel(page, '预览与诊断', ui);
  ui.addChild(desc);
  const show = () => {
    desc.text =
      '预览质量 · ' +
      q.mode +
      '\n' +
      (q.mode === '自定义' ? q.fps + ' FPS · ' + q.scale * 100 + '%\n' : '') +
      '预览上限会与工程比例取较低值。低电量、内存压力或高温时自动降低负载。导出尺寸独立。' +
      (r?.policy ? '\n当前上限 ' + r.policy.fps + ' FPS · ' + r.policy.scale * 100 + '% ' + r.policy.reason : '');
  };
  const apply = () => {
    prefs.setString(key, JSON.stringify(q));
    show();
    r?.requestFrame();
  };
  const mode = action(
    ui,
    '选择质量模式',
    async () => {
      const v = await pickNative(
        mode,
        '预览质量',
        modes.map((value) => ({ value, label: value })),
        q.mode,
      );
      if (v) {
        q.mode = v as typeof q.mode;
        apply();
      }
    },
    err,
  );
  const fps = action(
    ui,
    '自定义帧率',
    async () => {
      const v = await pickNative(
        fps,
        '帧率上限',
        [15, 24, 30, 60, 90, 120].map((n) => ({ value: String(n), label: n + ' FPS' })),
        String(q.fps),
      );
      if (v) {
        q.mode = '自定义';
        q.fps = Number(v);
        apply();
      }
    },
    err,
  );
  const scale = action(
    ui,
    '自定义比例',
    async () => {
      const v = await pickNative(
        scale,
        '预览上限',
        [25, 50, 75, 100].map((n) => ({ value: String(n), label: n + '%' })),
        String(q.scale * 100),
      );
      if (v) {
        q.mode = '自定义';
        q.scale = Number(v) / 100;
        apply();
      }
    },
    err,
  );
  show();
  const title = () =>
    prefs.getBoolean(safe, false) ? '安全模式已开启 · 点击关闭' : '开启安全模式 · 打开工程时只看源码';
  const toggle = action(
    ui,
    title(),
    () => {
      prefs.setBoolean(safe, !prefs.getBoolean(safe, false));
      toggle.text = title();
      err.text = '下次打开工程生效';
    },
    err,
  );
  if (reset)
    action(
      ui,
      '重建预览设备',
      async () => {
        modal.close();
        await modal.closed;
        reset();
      },
      err,
    );
  ui.addChild(
    text(
      '诊断只保留最近 40 条本地事件类型与时间。导出包含系统、设备型号和渲染统计，不包含源码、工程名或素材。',
      'muted',
    ),
  );
  action(
    ui,
    '分享诊断报告',
    async () => {
      const file = knownFolders.temp().getFile('ShaderLab-diagnostics.json');
      const status = r?.status();
      await file.writeText(
        JSON.stringify(
          {
            os: Device.os,
            version: Device.osVersion,
            model: Device.model,
            quality: q,
            metrics: status && {
              fps: status.fps,
              width: status.width,
              height: status.height,
              format: status.bufferFormat,
            },
            events: JSON.parse(prefs.getString(journal, '[]')!),
          },
          null,
          2,
        ),
      );
      await shareFile(file.path);
    },
    err,
  );
  action(
    ui,
    '清除诊断记录',
    () => {
      prefs.remove(journal);
      err.text = '已清除';
    },
    err,
  );
  for (const [key, title] of [
    ['shaderlab.large', '放大界面文字'],
    ['shaderlab.reduceMotion', '减少动态预览'],
  ] as const) {
    const caption = () => title + ' · ' + (prefs.getBoolean(key, false) ? '开' : '关');
    const btn = action(
      ui,
      caption(),
      () => {
        prefs.setBoolean(key, !prefs.getBoolean(key, false));
        btn.text = caption();
        setAppearance(appearance());
      },
      err,
    );
  }
  const scheme = action(
    ui,
    '界面外观 · ' + appearance(),
    async () => {
      const value = await pickNative(
        scheme,
        '界面外观',
        ['深色', '浅色', '跟随系统'].map((value) => ({ label: value, value })),
        appearance(),
      );
      if (value) {
        setAppearance(value);
        scheme.text = '界面外观 · ' + value;
      }
    },
    err,
  );
  const haptics = action(
    ui,
    '切换触觉反馈',
    () => {
      const on = !prefs.getBoolean('shaderlab.haptics', true);
      prefs.setBoolean('shaderlab.haptics', on);
      err.text = on ? '已开启触觉反馈' : '已关闭触觉反馈';
    },
    err,
  );
  ui.addChild(err);
}
