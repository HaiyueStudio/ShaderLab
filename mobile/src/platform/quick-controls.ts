import {
  Application,
  GridLayout,
  Slider,
  StackLayout,
  Label,
  ScrollView,
  Color,
  Dialogs,
  ApplicationSettings,
  isAndroid,
} from '@nativescript/core';
import { nativeAction } from './presentation';
import type { NativeProductPorts } from './product-tools';
import { nativeParameters } from './product-tools';
import { palettes } from '../creative';
import { hasFeedback } from '../../../web/src/exportPlan.js';
import type { ShaderParameter } from '../../../shared/dist/domain/parameters.js';

export function feedback() {
  if (!ApplicationSettings.getBoolean('shaderlab.haptics', true)) return;
  if (!isAndroid) UISelectionFeedbackGenerator.new().selectionChanged();
  else
    Application.android.foregroundActivity
      ?.getWindow()
      .getDecorView()
      .performHapticFeedback(android.view.HapticFeedbackConstants.KEYBOARD_TAP);
}
export class QuickControls {
  readonly button = nativeAction('调节');
  readonly panel = new GridLayout();
  private timer?: ReturnType<typeof setTimeout>;
  constructor(
    private ports: NativeProductPorts,
    private texture: () => Promise<void>,
    private output: () => void,
    private play: (playing: boolean) => void,
  ) {
    this.button.accessibilityLabel = '调节参数与时间';
    this.button.horizontalAlignment = 'left';
    this.button.verticalAlignment = 'bottom';
    this.button.margin = 8;
    this.panel.backgroundColor = new Color('#EE121A28');
    this.panel.verticalAlignment = 'bottom';
    this.panel.visibility = 'collapse';
    this.panel.margin = 6;
    this.panel.padding = 8;
    this.panel.rows = 'auto,auto,auto';
    this.button.on('tap', () => this.show());
  }
  hide() {
    clearTimeout(this.timer);
    this.panel.visibility = 'collapse';
  }
  private keep() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.hide(), 8500);
  }
  show() {
    const p = this.ports,
      r = p.runtime();
    if (!r?.status().ready) return;
    const project = p.app.state.project,
      fields = (project.parameters ?? []).filter((v) => v.kind === 'float' && !v.keys?.length && !v.driver);
    this.panel.removeChildren();
    this.panel.visibility = 'visible';
    this.keep();
    const top = new StackLayout(),
      row = new StackLayout(),
      scroll = new ScrollView(),
      actions = new ScrollView(),
      slider = new Slider(),
      display = new Label();
    top.orientation = row.orientation = scroll.orientation = actions.orientation = 'horizontal';
    scroll.content = top;
    actions.content = row;
    this.panel.addChild(scroll);
    const middle = new GridLayout();
    middle.columns = '*,80';
    middle.addChild(slider);
    GridLayout.setColumn(display, 1);
    display.verticalAlignment = 'middle';
    display.textAlignment = 'right';
    middle.addChild(display);
    GridLayout.setRow(middle, 1);
    GridLayout.setRow(actions, 2);
    this.panel.addChild(middle);
    this.panel.addChild(actions);
    let target: ShaderParameter | undefined,
      setting = false;
    const update = (values: ShaderParameter[]) => {
      const { recompile } = p.app.configureParameters(values);
      if (recompile) void p.compile();
      else r.setParameters(values);
      p.changed();
    };
    const choose = (field?: ShaderParameter) => {
      setting = true;
      target = field;
      slider.minValue = field?.min ?? 0;
      slider.maxValue = field?.max ?? Math.max(10, Math.ceil(r.status().time));
      slider.value = field ? Number(field.value) : r.status().time;
      display.text = slider.value.toFixed(2) + (field ? '' : ' s');
      setting = false;
    };
    const add = (host: StackLayout, name: string, fn: () => unknown) => {
      const b = nativeAction(name);
      b.height = 44;
      b.accessibilityLabel = name;
      b.on('tap', () => {
        this.keep();
        feedback();
        void Promise.resolve()
          .then(fn)
          .catch((e) => Dialogs.alert(String(e)));
      });
      host.addChild(b);
      return b;
    };
    for (const f of fields)
      add(top, f.name, () => choose(p.app.state.project.parameters?.find((v) => v.slot === f.slot)));
    add(top, '时间', () => choose());
    add(top, '收起', () => this.hide());
    choose(fields[0]);
    slider.on('valueChange', () => {
      if (setting || this.panel.visibility !== 'visible') return;
      this.keep();
      if (target) {
        const step = target.step!,
          value = Math.min(
            target.max!,
            Math.max(target.min!, target.min! + Math.round((slider.value - target.min!) / step) * step),
          );
        display.text = value.toFixed(2);
        update((p.app.state.project.parameters ?? []).map((v) => (v.slot === target!.slot ? { ...v, value } : v)));
      } else {
        const seconds = slider.value;
        display.text = seconds.toFixed(2) + ' s';
        if (p.app.state.playing) this.play(false);
        if (hasFeedback(project.passes)) {
          display.text = '反馈重置';
        }
        r.seek(seconds);
      }
    });
    add(row, '播放 / 冻结', () => this.play(!p.app.state.playing));
    if (project.parameters?.some((v) => v.kind === 'color')) {
      for (const [i, pair] of palettes.entries()) {
        const b = add(row, ['薄荷', '日落', '深海', '霓虹'][i], () => {
          let n = 0;
          update(
            (p.app.state.project.parameters ?? []).map((v) =>
              v.kind === 'color' ? { ...v, value: pair[n++ % 2] } : v,
            ),
          );
        });
        b.backgroundColor = new Color(pair[0]);
        b.color = new Color(pair[1]);
      }
    }
    add(row, '换图', () => {
      this.hide();
      return this.texture();
    });
    add(row, '全部参数与预设', () => {
      this.hide();
      nativeParameters(p);
    });
    add(row, '导出', () => {
      this.hide();
      this.output();
    });
  }
}
