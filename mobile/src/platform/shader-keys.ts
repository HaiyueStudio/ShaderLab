import { StackLayout, type TouchGestureEventData, type View } from '@nativescript/core';
import { HYNativeCardGrid } from '@haiyue/native/ui';
import { HYNativeButton, paintNativeIcon } from './presentation';
import { shaderTheme } from '../../../shared/dist/views/presentation.js';
import type { NativeShaderRuntime } from '../gpu-runtime';
export function keyCode(key: string) {
  const special: Record<string, number> = {
    ArrowLeft: 37,
    ArrowUp: 38,
    ArrowRight: 39,
    ArrowDown: 40,
    ' ': 32,
    Space: 32,
  };
  return special[key] ?? key.toUpperCase().charCodeAt(0);
}
export function keyboardRows(body: StackLayout, runtime: () => NativeShaderRuntime | undefined, compact = false) {
  const arrows: Record<string, string> = {
    ArrowUp: 'up',
    ArrowLeft: 'previous',
    ArrowDown: 'down',
    ArrowRight: 'next',
  };
  const rows = [
    Object.keys(arrows),
    ['W', 'A', 'S', 'D', 'R', 'F'],
    ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'.match(/.{1,6}/g)!.map((s) => s.split('')),
    ['Space'],
  ];
  for (const keys of compact ? [Object.keys(arrows), ['Space', 'A', 'R', '0']] : rows) {
    const line = new HYNativeCardGrid({ minCardWidth: 44, maxColumns: 6, gap: 4 }),
      keysViews: View[] = [];
    for (const key of keys) {
      const code = keyCode(key),
        b = new HYNativeButton(
          { text: arrows[key] ? '' : key, variant: 'secondary', size: 'compact', a11y: { label: key } },
          shaderTheme,
        );
      if (arrows[key]) paintNativeIcon(b, arrows[key]);
      b.minWidth = 44;
      b.minHeight = 44;
      b.margin = 0;
      b.padding = 0;
      b.on('touch', (event) => {
        const action = (event as TouchGestureEventData).action;
        const r = runtime();
        if (!r) return;
        if (action === 'down') r.keyboard.down(code);
        else if (action === 'up' || action === 'cancel') r.keyboard.up(code);
        r.invalidateInput();
      });
      keysViews.push(b);
    }
    line.setItems(keysViews);
    body.addChild(line);
  }
}
