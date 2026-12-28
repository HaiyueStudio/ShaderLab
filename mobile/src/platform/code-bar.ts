import { assistants, type AssistPorts } from './assist';
import {
  ApplicationSettings,
  Dialogs,
  ScrollView,
  StackLayout,
  isAndroid,
  type TextView,
  type PinchGestureEventData,
} from '@nativescript/core';
import { editCode, definition, snippets } from '../code-actions';
import { nativeComposing, nativeSelection, selectNativeRange, focusNativeLine } from './editor-tools';
import { nativeAction, pickNative } from './presentation';
import type { ShaderLanguage } from '../project';

export function codeBar(
  editor: TextView,
  language: () => ShaderLanguage,
  change: (s: string) => void,
  layout: () => void,
  ports: AssistPorts,
) {
  const view = new ScrollView(),
    line = new StackLayout();
  view.orientation = line.orientation = 'horizontal';
  view.content = line;
  view.height = 44;
  const run = (cmd: string) => {
    if (nativeComposing(editor)) return;
    const src = editor.text ?? '',
      sel = nativeSelection(editor),
      out = editCode(src, sel.start, sel.end, cmd, language());
    if (src !== out.source) change(out.source);
    editor.focus();
    selectNativeRange(editor, out.start, out.end);
  };
  const add = (title: string, fn: () => unknown, hint = title) => {
    const b = nativeAction(title, false);
    b.accessibilityLabel = hint;
    b.minWidth = 44;
    b.height = 44;
    b.margin = 0;
    b.paddingLeft = b.paddingRight = 9;
    b.on(
      'tap',
      () =>
        void Promise.resolve()
          .then(fn)
          .catch((e) => Dialogs.alert(String(e))),
    );
    line.addChild(b);
    return b;
  };
  const adjust = assistants(editor, ports, change, add);
  for (const [name, value, hint] of [
    ['( )', '(|)', '圆括号'],
    ['{ }', '{|}', '花括号'],
    ['[ ]', '[|]', '方括号'],
    [';', ';', '分号'],
    ['.', '.', '点'],
    [',', ',', '逗号'],
    ['←', 'left', '向左'],
    ['→', 'right', '向右'],
    ['↑', 'up', '上一行'],
    ['↓', 'down', '下一行'],
    ['//', 'comment', '切换注释'],
    ['缩进', 'indent'],
    ['退格', 'outdent'],
    ['格式化', 'format'],
  ])
    add(name, () => run(value), hint);
  const insert = add('片段', async () => {
    const choice = await pickNative(
      insert,
      '插入片段',
      snippets.map((value) => ({ value, label: value.replace('|', '') })),
    );
    if (choice) run(choice);
  });
  const lookup = async () => {
    const info = definition(editor.text ?? '', nativeSelection(editor).start);
    if (!info) return Dialogs.alert('请把光标放在当前代码中的变量或函数名上');
    if (
      await Dialogs.confirm({
        title: info.word + ' · 第 ' + info.line + ' 行',
        message: info.source,
        okButtonText: '跳到定义',
        cancelButtonText: '返回',
      })
    )
      focusNativeLine(editor, info.line);
  };
  add('定义', lookup);
  add('布局', layout);
  add('快捷键', () =>
    Dialogs.alert(
      '⌘ / Ctrl + Enter 运行\n⌘ / Ctrl + S 保存\n⌘ / Ctrl + F 查找\n⌘ / Ctrl + H 替换\n⌘ / Ctrl + Z 撤销\n⌘ / Ctrl + Shift + Z 重做',
    ),
  );
  let size = ApplicationSettings.getNumber('shaderlab.font', 13),
    start = size;
  const zoom = (value: number, save = true) => {
    size = Math.min(26, Math.max(10, Math.round(value)));
    editor.fontSize = size;
    if (!isAndroid && editor.ios)
      (editor.ios as UITextView).font = UIFont.monospacedSystemFontOfSizeWeight(size, UIFontWeightRegular);
    if (save) ApplicationSettings.setNumber('shaderlab.font', size);
  };
  add('A−', () => zoom(size - 1), '缩小字号');
  add('A+', () => zoom(size + 1), '增大字号');
  editor.on('loaded', () => zoom(size, false));
  editor.on('pinch', (e) => {
    const v = e as PinchGestureEventData;
    if (v.state === 1) start = size;
    if (v.scale > 0) zoom(start * v.scale, v.state === 3);
  });
  editor.on('longPress', () => {
    if (!nativeComposing(editor) && adjust()) return;
    if (!nativeComposing(editor) && definition(editor.text ?? '', nativeSelection(editor).start)) void lookup();
  });
  return view;
}
