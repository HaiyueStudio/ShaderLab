import { icon } from './icons.js';
import type {ShaderApplication} from '../../shared/dist/application/application.js';
import {t, onLocaleChange} from '../../shared/dist/views/i18n.js';

/** Browser-only affordances. The application, renderer, canvas and editor keep ownership. */
export function installWorkbench(options: {
  app: ShaderApplication;
  parameters(): void;
  hya(): void;
  project(): void;
  full():void;
  portable():void;
  engine(): void;
  glsl(): void;
  image(): void;
  media():void;
  audio():void;
}) {
  const labels: (() => void)[] = [];
  const button = (id: string, label: string, className = 'secondary') => {
    const el = document.createElement('button');
    el.id = id; el.type = 'button'; el.className = className;
    const text = document.createTextNode(''); el.append(text);
    labels.push(() => { text.data = t(label); });
    return el;
  };
  const actions = document.createElement('div'); actions.className = 'workbench-actions';
  const parameters = button('quick-parameters', '参数'); parameters.onclick = options.parameters;
  parameters.title = t('参数与预设');
  const exportButton = button('quick-export', '导出', 'primary');
  exportButton.append(icon('chevron-down', 14));
  actions.append(parameters, exportButton);
  document.querySelector('.project-bar')!.append(actions);

  const popovers: {trigger: HTMLButtonElement; panel: HTMLElement}[] = [];
  const popover = (trigger: HTMLButtonElement, id: string, label: string) => {
    const panel = document.createElement('div'); panel.id = id;
    panel.className = 'workbench-popover'; panel.setAttribute('popover', 'auto');
    trigger.setAttribute('popovertarget', id); trigger.setAttribute('aria-expanded', 'false');
    trigger.setAttribute('aria-controls', id);
    const heading = document.createElement('h2'); panel.append(heading);
    labels.push(() => { heading.textContent = t(label); panel.setAttribute('aria-label', t(label)); });
    panel.addEventListener('beforetoggle', event => {
      const open = (event as ToggleEvent).newState === 'open';
      trigger.setAttribute('aria-expanded', String(open));
      if (open) position(trigger, panel);
    });
    document.body.append(panel); popovers.push({trigger, panel});
    return panel;
  };
  const position = (trigger: HTMLElement, panel: HTMLElement) => {
    const rect = trigger.getBoundingClientRect();
    panel.style.left = `${Math.max(8, Math.min(rect.right - 280, innerWidth - 288))}px`;
    const above = rect.bottom > innerHeight - 180;
    panel.style.top = above ? 'auto' : `${rect.bottom + 8}px`;
    panel.style.bottom = above ? `${innerHeight - rect.top + 8}px` : 'auto';
    panel.style.maxHeight = `${Math.max(100, above ? rect.top - 16 : innerHeight - rect.bottom - 20)}px`;
  };
  const exports = popover(exportButton, 'workbench-export', '导出作品');
  for (const [id, label, detail, action] of [
    ['hya', '导出 HYA 素材', 'Shader · 参数 · 纹理', options.hya],
    ['project', '工程文件', '.hyshader', options.project],
    ['full','完整工程','ZIP · 场景 · 输入录制',options.full],
    ['mobile','App 工程包','.hybackup · 当前作品与录制',options.portable],
    ['engine', '引擎组件', 'ZIP', options.engine],
    ['glsl', '导出到 Shadertoy', 'GLSL', options.glsl],
    ['image', '保存 PNG 图像', 'PNG', options.image],
    ['media', '视频与序列帧', 'WebM · PNG ZIP', options.media],
    ['audio', '导出音频', 'WAV', options.audio],
  ] as const) {
    const entry = document.createElement('button'); entry.id = `quick-export-${id}`;
    entry.type = 'button'; entry.className = 'export-entry';
    const name = document.createElement('span'), hint = document.createElement('small');
    labels.push(() => { name.textContent = t(label); hint.textContent = t(detail); });
    entry.append(name, hint); entry.onclick = () => { exports.hidePopover(); action(); };
    exports.append(entry);
  }

  const codeActions = document.querySelector('.code-heading-actions')!;
  const settings = button('code-options', '编译选项', 'quiet');
  const compile = document.getElementById('compile') as HTMLButtonElement;
  codeActions.insertBefore(settings, compile);
  const compiler = popover(settings, 'workbench-compiler', '编译选项');
  const tips=document.createElement('small');tips.className='muted';
  tips.textContent='Alt + 拖动数字调值，按住 Shift 精调 · Alt + [ / ] 切换作品 · Alt + Shift + T 重新打开';
  compiler.append(tips);
  compiler.append(document.getElementById('detect-language')!, document.getElementById('auto-run')!);
  compile.classList.remove('editor-action-icon'); compile.classList.add('run-button');
  const runIcon = icon('play', 15);
  const runLabel = document.createElement('span'), shortcut = document.createElement('kbd'); shortcut.textContent = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ + Enter' : 'Ctrl + Enter';
  compile.replaceChildren(runIcon, runLabel, shortcut);
  const updateRun = () => {
    const busy = options.app.state.compile.status === 'compiling';
    runIcon.name = busy ? 'loading' : 'play'; runIcon.spin = busy;
    compile.disabled = busy; compile.setAttribute('aria-busy', String(busy));
    runLabel.textContent = t(busy ? '编译中' : '运行');
    compile.setAttribute('aria-label', t(busy ? '编译中' : '运行'));
    compile.title = t('运行（Ctrl / ⌘ + Enter）');
  };
  const compileOff = options.app.select(state => state.compile.status, updateRun);

  const channels = document.querySelector('.texture-section') as HTMLElement;
  const split = document.getElementById('preview-split')!;
  const toggleChannels = button('toggle-channels', '通道', 'quiet');
  toggleChannels.setAttribute('aria-controls', 'channels'); toggleChannels.setAttribute('aria-expanded', 'true');
  document.getElementById('capture')!.after(toggleChannels);
  let previous: Map<string, string | null> | undefined;
  const restoreSplit = () => {
    for (const [name, value] of previous ?? []) value === null ? split.removeAttribute(name) : split.setAttribute(name, value);
    previous = undefined;
  };
  toggleChannels.onclick = () => {
    const collapse = !previous;
    if (collapse) {
      previous = new Map(['ratio', 'min-second', 'bar-size'].map(name => [name, split.getAttribute(name)]));
      split.setAttribute('min-second', '0'); split.setAttribute('bar-size', '0'); split.setAttribute('ratio', '1');
    } else restoreSplit();
    channels.hidden = collapse;
    toggleChannels.setAttribute('aria-expanded', String(!collapse));
  };

  const filters = document.querySelector('.library-filters');
  const details = document.createElement('details'); details.className = 'library-filter-disclosure';
  if (filters) {
    const summary = document.createElement('summary');
    labels.push(() => { summary.textContent = t('筛选与排序'); });
    filters.before(details); details.append(summary, filters);
  }
  const fullscreen = document.getElementById('fullscreen')!;
  const updateFullscreen = () => {
    const expanded = document.fullscreenElement === document.getElementById('viewport');
    fullscreen.querySelector('hy-icon')!.setAttribute('name', expanded ? 'fullscreen-exit' : 'expand');
    fullscreen.setAttribute('aria-label', t(expanded ? '退出全屏' : '全屏预览'));
  };
  document.addEventListener('fullscreenchange', updateFullscreen);
  const localize = () => { updateFullscreen(); labels.forEach(update => update()); parameters.title = t('参数与预设'); updateRun(); };
  localize(); const localeOff = onLocaleChange(localize);
  const reposition = () => { for (const {trigger, panel} of popovers) if (panel.matches(':popover-open')) position(trigger, panel); };
  const closePopovers = () => { for (const {panel} of popovers) if (panel.matches(':popover-open')) panel.hidePopover(); };
  window.addEventListener('resize', reposition);
  window.addEventListener('scroll', reposition, true);
  // Switching projects or routes must not leave a detached action menu on screen.
  const routeOff = options.app.select(state => `${state.route}:${state.session}`, closePopovers);
  return {dispose() {
    document.removeEventListener('fullscreenchange', updateFullscreen);
    compileOff(); localeOff(); routeOff(); window.removeEventListener('resize', reposition); window.removeEventListener('scroll', reposition, true);
    restoreSplit(); popovers.forEach(({panel}) => panel.remove()); actions.remove();
  }};
}
