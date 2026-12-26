import type { HYRadio } from '@haiyue/ui/radio';
import type { HYTooltip } from '@haiyue/ui/tooltip';
import type { HYIconName } from '@haiyue/ui/icon';
import { icon } from './icons.js';
import { ShaderGalleryCard } from './galleryCard.js';
import { CodeEditor, highlightWgsl } from './codeEditor.js';
import { CompileError } from './runtime.js';
import { PASS_LABELS, passOf, type ShaderProject, type PassId } from './model.js';
import { lessonExperiment } from './tutorialExperiments.js';
import { lessonStep, stepSource } from './tutorialSteps.js';
import { lessonSession, type LessonState } from './tutorialSession.js';
import { TutorialPlayer } from './tutorialPlayer.js';
import type { TutorialChapter } from './tutorialContent.js';

export function element<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = '') {
  const item = document.createElement(tag);
  item.className = className;
  item.textContent = text;
  return item;
}
function button(label: string, click: () => void, classes = 'secondary compact') {
  const b = element('button', classes, label);
  b.type = 'button';
  b.onclick = click;
  return b;
}
function previewAction(toolbar: HTMLElement, id: string, name: HYIconName, label: string, click: () => void) {
  const tooltip = document.createElement('hy-tooltip') as HYTooltip;
  tooltip.delay = 1000;
  tooltip.placement = 'top';
  const control = button('', click, 'secondary icon-button');
  control.id = id;
  const glyph = icon(name, 17);
  control.append(glyph);
  tooltip.append(control);
  toolbar.append(tooltip);
  function update(nextName: HYIconName, nextLabel: string) {
    glyph.name = nextName;
    control.setAttribute('aria-label', nextLabel);
    tooltip.label = nextLabel;
  }
  update(name, label);
  return { control, update };
}

function experimentControl(title: string, rule: ReturnType<typeof lessonExperiment>['rule'], change: () => void) {
  const label = element('label', 'lesson-label', title);
  const params = element('div', 'lesson-params');
  params.append(label);
  if (rule.choices) {
    const group = element('div', 'lesson-choices');
    group.setAttribute('role', 'radiogroup');
    label.id = 'lesson-choice-label';
    group.setAttribute('aria-labelledby', label.id);
    const radios = rule.choices.map((text, index) => {
      const radio = document.createElement('hy-radio') as HYRadio;
      radio.name = 'lesson-choice';
      radio.value = String(index);
      radio.label = text;
      radio.checked = index === rule.start;
      radio.addEventListener('checked-change', change);
      group.append(radio);
      return radio;
    });
    // Each component owns a separate shadow root, so native arrow navigation cannot cross between them.
    group.onkeydown = (event) => {
      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
      const next = radios.find((radio) => !radio.checked && !radio.disabled);
      if (!next) return;
      event.preventDefault();
      next.checked = true;
      next.focus();
      change();
    };
    params.append(group);
    return {
      params,
      label,
      controls: radios,
      set(value: number) {
        if (radios[value])
          radios.forEach((radio, i) => {
            radio.checked = i === value;
          });
      },
      value: () => radios.findIndex((radio) => radio.checked),
      reset: () => {
        radios[rule.start]!.checked = true;
      },
    };
  }
  const output = element('output');
  const slider = element('input');
  slider.type = 'range';
  slider.id = 'lesson-slider';
  label.htmlFor = slider.id;
  Object.assign(slider, { min: String(rule.min), max: String(rule.max), step: String(rule.step) });
  const set = (value: number) => {
    slider.value = String(value);
    output.value = slider.value;
  };
  const reset = () => set(rule.start);
  reset();
  slider.oninput = () => {
    output.value = slider.value;
    change();
  };
  label.append(output);
  params.append(slider);
  const target = button('试试建议值', () => {
    set(rule.target);
    change();
  });
  target.id = 'lesson-target';
  return { params, label, controls: [slider, target], target, set, value: () => Number(slider.value), reset };
}

export function createTutorialLab(
  chapter: TutorialChapter,
  create: () => ShaderProject,
  open: (project: ShaderProject) => void,
) {
  let cached: ShaderProject | undefined;
  const original = () => (cached ??= create());
  const root = element('section', 'lesson');
  root.id = 'tutorial-lab';
  root.setAttribute('aria-label', '本章实时实验');
  const stage = element('div', 'lesson-stage'),
    panel = element('div', 'lesson-panel'),
    frame = element('div', 'lesson-frame');
  const message = element('div', 'lesson-status');
  message.setAttribute('role', 'status');
  let editor: CodeEditor | undefined, draft: ShaderProject | undefined;
  const session = lessonSession(chapter.id);
  let activePass: PassId | undefined,
    saveTimer = 0;
  let initialSources: string[] = [];
  let lastRunModified = false;
  const changed = () => draft?.passes.some((pass, i) => pass.code !== initialSources[i]) ?? false;
  const player = new TutorialPlayer(original, (text, error) => {
    message.textContent = text;
    message.classList.toggle('error', !!error);
    if (error && !canvas.classList.contains('ready')) {
      pinned = started = false;
      setPlaying(false);
      divider.hidden = before.hidden = true;
      compare.setAttribute('aria-pressed', 'false');
    }
    editor?.diagnostics(error instanceof CompileError ? error.diagnostics : []);
  });
  const { canvas, before } = player;
  const card = new ShaderGalleryCard().configure({
    project: { id: chapter.id, name: chapter.title },
    category: 'WGSL',
    open: () => togglePlay(),
  });
  card.setPoster('./assets/tutorial/' + chapter.id + '.webp');
  card.querySelector('img')!.onerror = () => card.setPoster(undefined, '点击播放');
  const divider = element('div', 'lesson-divider');
  divider.hidden = true;
  const split = element('input');
  split.type = 'range';
  split.min = '0';
  split.max = '100';
  split.value = '50';
  split.setAttribute('aria-label', '原始首帧与当前画面的分界线');
  const line = element('span');
  divider.append(line, split);
  split.oninput = () => {
    before.style.clipPath = 'inset(0 ' + (100 - Number(split.value)) + '% 0 0)';
    line.style.left = split.value + '%';
  };
  const toolbar = element('div', 'lesson-tools lesson-actions');
  toolbar.setAttribute('role', 'group');
  toolbar.setAttribute('aria-label', '预览操作');
  const play = previewAction(toolbar, 'lesson-play', 'play', '播放', togglePlay);
  const { control: compare } = previewAction(toolbar, 'lesson-compare', 'columns', '对比', () => {
    divider.hidden = before.hidden = !before.hidden;
    compare.setAttribute('aria-pressed', String(!before.hidden));
    split.dispatchEvent(new Event('input'));
    if (!before.hidden) {
      start();
      split.focus({ preventScroll: true });
    }
  });
  compare.setAttribute('aria-pressed', 'false');
  play.control.setAttribute('aria-pressed', 'false');
  const edit = previewAction(toolbar, 'lesson-edit', 'code', '编辑代码', () => {
    if (editing.hidden) openEditor();
    else closeEditor();
  });
  previewAction(toolbar, 'lesson-reset', 'reset', '还原', restore);
  frame.append(card, canvas, before, divider);
  stage.append(frame, toolbar);
  const experiment = lessonExperiment(chapter.id),
    { rule } = experiment;
  const control = experimentControl(chapter.experiment.parameter, rule, adjust);
  const { params, label } = control;
  const keyCode = button('', () => openEditor(true), 'lesson-key');
  keyCode.title = '在编辑器中定位这段代码';
  const hint = element('small', '', chapter.experiment.expected);
  params.append(keyCode, hint);
  if (control.target) params.append(control.target);
  const stepBar = element('div', 'lesson-tabs');
  const stepText = element('div', 'lesson-step');
  const stepKey = button('', () => openEditor(true), 'lesson-key');
  const stepCode = element('code');
  stepKey.title = keyCode.title;
  stepKey.append(stepCode);
  const tabs = chapter.steps.map((_, i) => button('0' + (i + 1), () => selectStep(i)));
  tabs.forEach((tab, i) => {
    tab.title = chapter.steps[i]!.title;
    tab.setAttribute('aria-label', '演示步骤 ' + (i + 1) + ' ' + tab.title);
  });
  const complete = button('参数', () => adjust());
  complete.title = '返回本章参数实验';
  stepBar.append(complete, ...tabs);
  panel.append(stepBar, params, stepText);
  const grid = element('div', 'lesson-grid');
  grid.append(stage, panel);
  const editing = element('section', 'lesson-editing');
  editing.id = 'lesson-editing';
  edit.control.setAttribute('aria-controls', editing.id);
  const draftHint = element('small', '', '本章代码已保留。展开可继续编辑，还原可恢复调参。');
  stage.append(draftHint);
  root.append(grid, message, editing);
  setEditorVisible(false);

  let selected = -1,
    playing = false,
    pinned = false,
    hover = 0,
    delay = 0;
  function setPlaying(value: boolean) {
    playing = value;
    player.play(value);
    play.update(value ? 'pause' : 'play', value ? '暂停' : '播放');
    play.control.setAttribute('aria-pressed', String(value));
  }
  function render() {
    window.clearTimeout(delay);
    if (draft) {
      lastRunModified = changed();
      player.render(structuredClone(draft));
      return;
    }
    if (selected >= 0) {
      player.render(
        lessonStep(original(), chapter.id, selected).project,
        selected === 2 ? 'original' : 'step' + selected,
      );
      return;
    }
    if (control.value() === rule.start && (!rule.uniform || !started)) {
      player.render(original(), 'original');
      return;
    }
    player.render(experiment.apply(original(), control.value(), true).project, rule.uniform ? 'uniform' : '');
  }
  let started = false;
  function start(force = false) {
    pinned = true;
    setPlaying(true);
    if (force || !started) {
      started = true;
      render();
    }
  }
  function togglePlay() {
    if (playing) {
      pinned = false;
      started = true;
      setPlaying(false);
    } else {
      start();
      canvas.focus({ preventScroll: true });
    }
  }
  frame.onpointerenter = (e) => {
    if (
      e.pointerType !== 'mouse' ||
      started ||
      pinned ||
      !matchMedia('(hover: hover) and (prefers-reduced-motion: no-preference)').matches
    )
      return;
    hover = window.setTimeout(() => {
      if (!started) {
        setPlaying(true);
        render();
      }
    }, 150);
  };
  frame.onpointerleave = () => {
    window.clearTimeout(hover);
    if (!pinned) setPlaying(false);
  };
  canvas.onpointerdown = () => {
    if (!pinned) start();
    canvas.focus({ preventScroll: true });
  };
  function update() {
    if (selected < 0) keyCode.replaceChildren(highlightWgsl(experiment.line(control.value())));
    params.hidden = selected >= 0;
    stepText.hidden = selected < 0;
    [complete, ...tabs].forEach((tab, i) => tab.setAttribute('aria-pressed', String(i === selected + 1)));
  }
  function adjust() {
    root.dispatchEvent(new Event('lesson-adjust'))
    scheduleSave();
    selected = -1;
    update();
    if (!rule.uniform && !rule.choices) {
      window.clearTimeout(delay);
      delay = window.setTimeout(() => start(true), 85);
    } else start(true);
  }
  function selectStep(index: number, restoring = false) {
    if (draft) return;
    if (!restoring) scheduleSave();
    selected = index;
    update();
    const step = chapter.steps[index]!,
      result = stepSource(chapter.id, index);
    stepCode.replaceChildren(highlightWgsl(result.line));
    stepText.replaceChildren(
      element('strong', '', step.title),
      stepKey,
      element('small', '', step.summary ?? step.body),
    );
    if (!restoring) start(true);
  }
  function project() {
    if (draft) return structuredClone(draft);
    if (selected >= 0) return lessonStep(original(), chapter.id, selected).project;
    if (control.value() === rule.start) return structuredClone(original());
    return experiment.apply(original(), control.value()).project;
  }
  function setEditorVisible(visible: boolean) {
    editing.hidden = !visible;
    draftHint.hidden = visible || !draft;
    edit.control.setAttribute('aria-expanded', String(visible));
    edit.update('code', visible ? '收起代码' : '编辑代码');
    for (const b of [...control.controls, keyCode, stepKey, complete, ...tabs]) b.disabled = !!draft;
  }
  function closeEditor(discard = false) {
    if (discard || !changed()) {
      editor?.destroy();
      editor = undefined;
      draft = undefined;
      initialSources = [];
      editing.replaceChildren();
      if (lastRunModified && !discard) render();
      lastRunModified = false;
    }
    label.classList.remove('linked');
    setEditorVisible(false);
  }
  function openEditor(locate = false, recovered?: LessonState) {
    if (!recovered) scheduleSave();
    if (editor) {
      setEditorVisible(true);
      editor.view.requestMeasure();
      editor.view.focus();
      root.scrollIntoView({ block: 'start' });
      return;
    }
    draft = project();
    initialSources = draft.passes.map((pass) => pass.code);
    if (recovered)
      for (const pass of draft.passes) {
        const source = recovered.sources[pass.id];
        if (typeof source === 'string') pass.code = source;
      }
    setEditorVisible(true);
    const actions = element('div', 'lesson-tools');
    const code = element('div', 'tutorial-code');
    code.id = 'lesson-editor';
    const controls = element('div', 'lesson-tools lesson-actions');
    previewAction(controls, 'lesson-run', 'play', '运行', () => start(true));
    previewAction(controls, 'lesson-draft', 'file-text', '转入新草稿', () => open(project()));
    controls.append(element('small', '', 'Ctrl / ⌘ + Enter · 本章自动保存在此浏览器，转入新草稿可继续创作'));
    editing.append(actions, code, controls);
    editor = new CodeEditor(
      code,
      (pass, source) => {
        if (draft && pass !== 'common' && pass !== 'sound') {
          passOf(draft, pass as PassId).code = source;
          scheduleSave();
        }
      },
      () => start(true),
    );
    editor.autoDetect = false;
    const passTabs = draft.passes
      .filter((p) => p.enabled)
      .map((p) => {
        const tab = button(PASS_LABELS[p.id], () => {
          activePass = p.id;
          editor!.show(p.id, p.code);
          passTabs.forEach((b) => b.setAttribute('aria-pressed', String(tab === b)));
        });
        actions.append(tab);
        return tab;
      });
    const step = selected >= 0 ? stepSource(chapter.id, selected) : undefined;
    const active =
      recovered?.pass && draft.passes.some((p) => p.enabled && p.id === recovered.pass)
        ? recovered.pass
        : (step?.focusPass ?? experiment.pass);
    passTabs[draft.passes.filter((p) => p.enabled).findIndex((p) => p.id === active)]!.click();
    if (recovered) {
      setEditorVisible(!!recovered.expanded);
      return;
    }
    const needle = step?.line ?? keyCode.textContent!;
    const source = editor.view.state.doc.toString(),
      pos = source.indexOf(needle);
    if (pos >= 0) {
      editor.focusLine(source.slice(0, pos).split('\n').length);
      editor.view.dispatch({ selection: { anchor: pos, head: pos + needle.length } });
    } else editor.view.focus();
    if (locate) {
      label.classList.add('linked');
      code.classList.add('linked');
    }
    start(true);
    root.scrollIntoView({ block: 'start' });
  }
  function restore() {
    window.clearTimeout(saveTimer);
    saveTimer = 0;
    session.save();
    savedStatus.textContent = '';
    closeEditor(true);
    split.value = '50';
    control.reset();
    selected = -1;
    divider.hidden = before.hidden = true;
    compare.setAttribute('aria-pressed', 'false');
    update();
    start(true);
  }
  const savedStatus = element('small', 'lesson-save-state');
  savedStatus.setAttribute('role', 'status');
  root.append(savedStatus);
  function scheduleSave() {
    window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(persist, 250);
  }
  function persist() {
    if (!saveTimer) return;
    window.clearTimeout(saveTimer);
    saveTimer = 0;
    const state = snapshot();
    const empty = !draft && state.value === rule.start && selected < 0 && !state.compare;
    const ok = session.save(empty ? undefined : state);
    savedStatus.textContent = ok
      ? changed()
        ? '本章代码已自动保存'
        : ''
      : '浏览器存储不可用，刷新前请转入新草稿或复制代码。';
  }
  function snapshot(): LessonState {
    const sources: LessonState['sources'] = {};
    draft?.passes.forEach((p, i) => {
      if (p.code !== initialSources[i]) sources[p.id] = p.code;
    });
    const state = {
      value: control.value(),
      step: selected,
      compare: !before.hidden,
      split: Number(split.value),
      playing: playing && pinned,
      expanded: !editing.hidden,
      pass: activePass,
      sources,
    };
    return state;
  }
  function applyState(previous: LessonState) {
    control.set(previous.value);
    if (previous.step >= 0 && previous.step < chapter.steps.length) selectStep(previous.step, true);
    split.value = String(previous.split);
    before.hidden = divider.hidden = !previous.compare;
    compare.setAttribute('aria-pressed', String(!before.hidden));
    split.dispatchEvent(new Event('input'));
  }
  const previous = session.load();
  if (previous) applyState(previous);
  update();
  // CodeMirror needs a connected document or shadow root for its selection observer.
  function mounted() {
    if (!previous) return;
    if (previous.expanded || Object.keys(previous.sources).length) openEditor(false, previous);
    pinned = started = true;
    setPlaying(false);
    // Never execute a previously unsubmitted shader just by navigating to its chapter.
    if (changed()) {
      savedStatus.textContent = '已恢复本章代码，点击运行查看效果。';
      started = false;
    } else {
      render();
      if (previous.playing) setPlaying(true);
    }
  }
  root.addEventListener('click', scheduleSave, true);
  root.addEventListener('input', scheduleSave, true);
  root.addEventListener('checked-change', scheduleSave, true);
  document.addEventListener('visibilitychange', persist);
  return {
    root,
    mounted,
    snapshot,
    loadSnapshot(state: LessonState) {
      if (
        !Number.isFinite(state.value) ||
        !Number.isInteger(state.step) ||
        !state.sources ||
        Object.values(state.sources).some((x) => typeof x !== 'string' || x.length > 100000)
      )
        throw Error('快照数据无效');
      closeEditor(true);
      selected = -1;
      clearTimeout(delay);
      applyState(state);
      update();
      if (state.expanded || Object.keys(state.sources).length) openEditor(false, state);
      setPlaying(false);
      started = false;
      if (changed()) savedStatus.textContent = '已恢复快照，点击运行查看效果。';
      else start(true);
      scheduleSave();
      root.scrollIntoView({ block: 'start' });
    },
    fraction(){return (control.value()-rule.min)/(rule.max-rule.min)},
    setFraction(x:number){
      if(draft)return false
      control.set(rule.min+Math.round(x*(rule.max-rule.min)/rule.step)*rule.step)
      adjust();return true
    },
    useTarget() {
      if (draft) return false;
      control.set(rule.target);
      adjust();
      return true;
    },
    project,
    openEditor,
    stepLink(index: number) {
      const result = stepSource(chapter.id, index);
      const link = button(
        '',
        () => {
          if (draft) {
            message.textContent = '请先还原临时代码，再切换步骤。';
          } else selectStep(index);
          root.scrollIntoView({ block: 'start' });
        },
        'lesson-key',
      );
      link.append(highlightWgsl(result.line));
      link.title = '演示这一步';
      return link;
    },
    dispose() {
      document.removeEventListener('visibilitychange', persist);
      persist();
      clearTimeout(hover);
      clearTimeout(delay);
      editor?.destroy();
      player.dispose();
    },
  };
}
