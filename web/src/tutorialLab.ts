import { ShaderGalleryCard } from './galleryCard.js';
import { CodeEditor } from './codeEditor.js';
import { CompileError } from './runtime.js';
import { PASS_LABELS, passOf, type ShaderProject, type PassId } from './model.js';
import { lessonExperiment } from './tutorialExperiments.js';
import { lessonStep, stepSource } from './tutorialSteps.js';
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
  const compare = button('对比', () => {
    divider.hidden = before.hidden = !before.hidden;
    compare.setAttribute('aria-pressed', String(!before.hidden));
    split.dispatchEvent(new Event('input'));
    if (!before.hidden) {
      start();
      split.focus({ preventScroll: true });
    }
  });
  compare.id = 'lesson-compare';
  const play = button('播放', togglePlay);
  play.id = 'lesson-play';
  const toolbar = element('div', 'lesson-tools');
  const edit = button('编辑代码', () => openEditor());
  edit.id = 'lesson-edit';
  const reset = button('还原', restore);
  reset.id = 'lesson-reset';
  toolbar.append(play, compare, edit, reset);
  frame.append(card, canvas, before, divider);
  stage.append(frame, toolbar);
  const experiment = lessonExperiment(chapter.id),
    { rule } = experiment;
  const label = element('label', 'lesson-label', chapter.experiment.parameter);
  const output = element('output'),
    slider = element('input');
  slider.type = 'range';
  slider.id = 'lesson-slider';
  label.htmlFor = slider.id;
  Object.assign(slider, {
    min: String(rule.min),
    max: String(rule.max),
    step: String(rule.step),
    value: String(rule.start),
  });
  label.append(output);
  const keyCode = button('', () => openEditor(true), 'lesson-key');
  keyCode.title = '在编辑器中定位这行代码';
  const hint = element('small', '', chapter.experiment.expected);
  const target = button('试试建议值', () => {
    slider.value = String(rule.target);
    adjust();
  });
  target.id = 'lesson-target';
  const params = element('div', 'lesson-params');
  params.append(label, slider, keyCode, hint, target);
  const stepBar = element('div', 'lesson-tabs');
  const stepText = element('div', 'lesson-step');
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
  editing.hidden = true;
  root.append(grid, message, editing);

  let selected = -1,
    playing = false,
    pinned = false,
    hover = 0,
    delay = 0;
  function setPlaying(value: boolean) {
    playing = value;
    player.play(value);
    play.textContent = value ? '暂停' : '播放';
    play.setAttribute('aria-pressed', String(value));
  }
  function render() {
    window.clearTimeout(delay);
    if (draft) {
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
    if (Number(slider.value) === rule.start && (!rule.uniform || !started)) {
      player.render(original(), 'original');
      return;
    }
    player.render(experiment.apply(original(), Number(slider.value), true).project, rule.uniform ? 'uniform' : '');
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
    const v = Number(slider.value);
    output.value = rule.choices ? (v === 0 ? '原值' : '建议值') : String(v);
    slider.setAttribute(
      'aria-valuetext',
      rule.choices ? (v === 0 ? chapter.experiment.before : chapter.experiment.after) : output.value,
    );
    keyCode.textContent = experiment.line(v);
    params.hidden = selected >= 0;
    stepText.hidden = selected < 0;
    [complete, ...tabs].forEach((tab, i) => tab.setAttribute('aria-pressed', String(i === selected + 1)));
  }
  function adjust() {
    selected = -1;
    update();
    if (!rule.uniform) {
      window.clearTimeout(delay);
      delay = window.setTimeout(() => start(true), 85);
    } else start(true);
  }
  slider.oninput = adjust;
  function selectStep(index: number) {
    if (draft) return;
    selected = index;
    update();
    const step = chapter.steps[index]!,
      result = stepSource(chapter.id, index);
    stepText.replaceChildren(
      element('strong', '', step.title),
      element('code', '', result.line),
      element('small', '', step.body),
    );
    start(true);
  }
  function project() {
    if (draft) return structuredClone(draft);
    if (selected >= 0) return lessonStep(original(), chapter.id, selected).project;
    if (Number(slider.value) === rule.start) return structuredClone(original());
    return experiment.apply(original(), Number(slider.value)).project;
  }
  function openEditor(locate = false) {
    if (editor) {
      editor.view.focus();
      root.scrollIntoView({ block: 'start' });
      return;
    }
    draft = project();
    editing.hidden = false;
    edit.disabled = true;
    for (const b of [slider, target, keyCode, complete, ...tabs]) b.disabled = true;
    const actions = element('div', 'lesson-tools');
    const code = element('div', 'tutorial-code');
    code.id = 'lesson-editor';
    const run = button('运行', () => start(true), 'primary compact');
    run.id = 'lesson-run';
    const controls = element('div', 'lesson-tools');
    const transfer = button('转入新草稿', () => open(project()));
    transfer.id = 'lesson-draft';
    controls.append(run, transfer, element('small', '', 'Ctrl / ⌘ + Enter · 仅本章临时修改，切换章节前请转入新草稿'));
    editing.append(actions, code, controls);
    editor = new CodeEditor(
      code,
      (pass, source) => {
        if (draft && pass !== 'common' && pass !== 'sound') passOf(draft, pass as PassId).code = source;
      },
      () => start(true),
    );
    editor.autoDetect = false;
    const passTabs = draft.passes
      .filter((p) => p.enabled)
      .map((p) => {
        const tab = button(PASS_LABELS[p.id], () => {
          editor!.show(p.id, p.code);
          passTabs.forEach((b) => b.setAttribute('aria-pressed', String(tab === b)));
        });
        actions.append(tab);
        return tab;
      });
    const active = selected >= 0 && chapter.id !== 'feedback' ? 'image' : experiment.pass;
    passTabs[draft.passes.filter((p) => p.enabled).findIndex((p) => p.id === active)]!.click();
    const needle = selected >= 0 ? stepSource(chapter.id, selected).line : keyCode.textContent!;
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
    editor?.destroy();
    editor = undefined;
    draft = undefined;
    editing.hidden = true;
    editing.replaceChildren();
    edit.disabled = false;
    label.classList.remove('linked');
    for (const b of [slider, target, keyCode, complete, ...tabs]) b.disabled = false;
    slider.value = String(rule.start);
    selected = -1;
    divider.hidden = before.hidden = true;
    compare.setAttribute('aria-pressed', 'false');
    update();
    start(true);
  }
  update();
  return {
    root,
    project,
    openEditor,
    stepLink(index: number) {
      const result = stepSource(chapter.id, index);
      const link = button(
        result.line,
        () => {
          if (draft) {
            message.textContent = '请先还原临时代码，再切换步骤。';
          } else selectStep(index);
          root.scrollIntoView({ block: 'start' });
        },
        'lesson-key',
      );
      link.title = '演示这一步';
      return link;
    },
    dispose() {
      clearTimeout(hover);
      clearTimeout(delay);
      editor?.destroy();
      player.dispose();
    },
  };
}
