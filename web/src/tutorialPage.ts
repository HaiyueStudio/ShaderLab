import { courses, courseProject } from './guidedProjects.js';
import { notebook } from './lessonNotebook.js';
import { icon, withIcon } from './icons.js';
import { practiceForChapter, parseLearning, LEARNING_STORAGE } from '../../shared/dist/domain/learning.js';
import { getLocale } from '../../shared/dist/views/i18n.js';
import {
  TUTORIAL_CHAPTERS,
  TUTORIAL_STAGES,
  TUTORIAL_REFERENCES,
  findTutorial,
  searchTutorials,
} from './tutorialContent.js';
import { TUTORIAL_LABS, tutorialProject, type LessonPass } from './tutorialLabs.js';
import { tutorialDiff } from './tutorialDiff.js';
import { WgslPreview } from './codeEditor.js';
import { PASS_LABELS, type ShaderProject, type Channel } from './model.js';
import { builtinTexture } from './builtinTextures.js';

import { createTutorialLab, element } from './tutorialLab.js';
import { formulaDiagram, diagramSearchText } from './tutorialFormula.js';

const groupedChapters = TUTORIAL_STAGES.map((_, stage) => TUTORIAL_CHAPTERS.filter((c) => c.stage === stage));
const chapterNumbers = new Map(TUTORIAL_CHAPTERS.map((c, index) => [c.id, index + 1]));
const bookmarkKey = 'shaderlab.tutorial.bookmark.v1';
function readBookmark() {
  try {
    const data = JSON.parse(localStorage.getItem(bookmarkKey) ?? 'null');
    if (typeof data?.id === 'string' && Number.isFinite(data.y) && data.y >= 0)
      return { id: data.id as string, y: data.y as number };
  } catch {
    /* Reading is also available without persistent storage. */
  }
  return { id: 'pixels', y: 0 };
}
function channelName(channel: Channel) {
  if (channel.kind === 'builtin') return builtinTexture(channel.texture).name;
  if (channel.kind === 'buffer') return PASS_LABELS[channel.pass];
  if (channel.kind === 'keyboard') return '键盘';
  return channel.kind === 'none' ? '未绑定' : channel.kind;
}
function learnedChapters() {
  try {
    return parseLearning(localStorage.getItem(LEARNING_STORAGE));
  } catch {
    return parseLearning(null);
  }
}
export class TutorialPage {
  private bookmark = readBookmark();
  private current = findTutorial(this.bookmark.id);
  private lab: ReturnType<typeof createTutorialLab> | undefined;
  private learned = new Set<string>();
  private sidebar = document.querySelector<HTMLElement>('.tutorial-sidebar')!;
  private drawer = document.getElementById('tutorial-drawer') as HTMLDialogElement;
  private intro = document.getElementById('tutorial-intro') as HTMLDetailsElement;
  private narrow = matchMedia('(max-width: 760px)');
  private timer = 0;
  scrollPosition = 0;
  private layout = () => {
    this.drawer.close();
    if (this.narrow.matches) this.drawer.append(this.sidebar);
    else this.article.before(this.sidebar);
  };
  private savePosition = () => {
    if (!this.lab) return;
    this.bookmark = { id: this.current.id, y: window.scrollY };
    try {
      localStorage.setItem(bookmarkKey, JSON.stringify(this.bookmark));
    } catch {
      /* optional */
    }
  };
  private scroll = () => {
    clearTimeout(this.timer);
    this.timer = window.setTimeout(this.savePosition, 250);
  };
  private preview: WgslPreview | undefined;
  private article = document.getElementById('tutorial-article')!;
  private outline = document.getElementById('tutorial-outline')!;
  private search = document.getElementById('tutorial-search') as HTMLInputElement;
  private counter = document.getElementById('tutorial-results')!;
  constructor(
    private navigate: (id: string) => void,
    private open: (project: ShaderProject) => void,
    private practice: (id: string) => void = () => {},
  ) {
    this.layout();
    this.narrow.addEventListener('change', this.layout);
    document.getElementById('tutorial-menu')!.onclick = () => {
      this.drawer.showModal();
      this.search.focus();
    };
    document.getElementById('tutorial-close')!.onclick = () => this.drawer.close();
    this.drawer.onclick = (e) => {
      if (e.target === this.drawer && e.clientX > this.drawer.getBoundingClientRect().right) this.drawer.close();
    };
    const facts = document.querySelectorAll('.tutorial-facts strong');
    [TUTORIAL_CHAPTERS.length, TUTORIAL_STAGES.length, TUTORIAL_LABS.length].forEach((count, i) => {
      if (facts[i]) facts[i]!.textContent = String(count);
    });
    const stages = document.getElementById('tutorial-stages')!;
    TUTORIAL_STAGES.forEach((stage, i) => {
      const chapters = groupedChapters[i]!;
      const link = this.link(chapters[0]!.id, '');
      link.className = 'tutorial-stage';
      link.append(
        element('small', '', '阶段 ' + String(i + 1).padStart(2, '0')),
        element('strong', '', stage.title),
        element('span', '', stage.description),
      );
      stages.append(link);
    });
    this.search.addEventListener('input', () => this.renderOutline());
    document.getElementById('tutorial-continue')!.onclick = () => {
      const next =
        TUTORIAL_CHAPTERS.slice(TUTORIAL_CHAPTERS.indexOf(this.current) + 1).find((c) => !this.learned.has(c.id)) ??
        TUTORIAL_CHAPTERS.find((c) => !this.learned.has(c.id));
      if (this.learned.has(this.current.id) && next) this.navigate(next.id);
      else {
        this.intro.open = false;
        window.scrollTo(0, this.scrollPosition || this.article.offsetTop);
      }
    };
  }
  revisit() {
    this.drawer.close();
    this.article.querySelector<HTMLElement>('#tutorial-title')?.focus({ preventScroll: true });
  }
  get currentId() {
    return this.current.id;
  }
  private link(id: string, text: string) {
    const link = element('a', '', text);
    link.href = '#tutorial/' + id;
    link.onclick = (event) => {
      if (!event.ctrlKey && !event.metaKey && !event.shiftKey && event.button === 0) {
        event.preventDefault();
        this.navigate(id);
      }
    };
    return link;
  }
  private renderOutline() {
    const total = TUTORIAL_CHAPTERS.length,
      count = TUTORIAL_CHAPTERS.filter((c) => this.learned.has(c.id)).length;
    document.getElementById('tutorial-percent')!.textContent =
      '已完成 ' + count + ' / ' + total + ' · ' + Math.round((100 * count) / total) + '%';
    const bar = document.getElementById('tutorial-progress-bar') as HTMLProgressElement;
    bar.max = total;
    bar.value = count;
    document.getElementById('tutorial-continue')!.textContent =
      count === total ? '复习本章' : this.learned.has(this.current.id) ? '下一未学章节' : '继续学习';
    const found = searchTutorials(this.search.value, diagramSearchText);
    this.counter.textContent = found.length + ' / ' + TUTORIAL_CHAPTERS.length + ' 章';
    const matches = new Set(found);
    const stageLinks = document.querySelectorAll('#tutorial-stages a');
    const contents = document.createDocumentFragment();
    TUTORIAL_STAGES.forEach((stage, stageIndex) => {
      const all = groupedChapters[stageIndex]!;
      const progress = all.filter((c) => this.learned.has(c.id)).length + ' / ' + all.length;
      const link = stageLinks[stageIndex]!;
      link.querySelector('small')!.textContent =
        '阶段 ' + String(stageIndex + 1).padStart(2, '0') + ' · 已完成 ' + progress;
      if (stageIndex === this.current.stage) link.setAttribute('aria-current', 'step');
      else link.removeAttribute('aria-current');
      const chapters = all.filter((chapter) => matches.has(chapter));
      if (!chapters.length) return;
      const section = element('section');
      section.append(
        element('h3', '', String(stageIndex + 1).padStart(2, '0') + ' · ' + stage.title + '　' + progress),
      );
      for (const chapter of chapters) {
        const number = chapterNumbers.get(chapter.id)!;
        const learned = this.learned.has(chapter.id);
        const link = this.link(chapter.id, String(number).padStart(2, '0') + '  ' + chapter.title);
        if (learned) link.prepend(icon('check', 14));
        if (chapter.id === this.current.id) link.setAttribute('aria-current', 'page');
        section.append(link);
      }
      contents.append(section);
    });
    this.outline.replaceChildren(contents);
    if (!found.length) this.outline.append(element('p', 'muted', '没有匹配章节，试试“圆”“距离”“IQ”或“Ray”。'));
  }
  show(id: string) {
    this.layout();
    this.intro.open = false;
    this.learned = new Set(learnedChapters().chapters);
    this.scrollPosition = id === this.bookmark.id ? this.bookmark.y : 0;
    this.current = findTutorial(id);
    this.renderOutline();
    const chapter = this.current,
      index = TUTORIAL_CHAPTERS.indexOf(chapter),
      stage = TUTORIAL_STAGES[chapter.stage]!;
    const lab = TUTORIAL_LABS.find((item) => item.id === chapter.id)!;
    this.article.replaceChildren();
    const heading = element('h2', '', chapter.title);
    heading.id = 'tutorial-title';
    heading.tabIndex = -1;
    this.article.append(
      element(
        'p',
        'eyebrow',
        'CHAPTER ' + String(index + 1).padStart(2, '0') + ' / ' + TUTORIAL_CHAPTERS.length + ' · ' + stage.title,
      ),
      heading,
      element('p', 'tutorial-goal', chapter.goal),
    );
    const lesson = (this.lab = createTutorialLab(chapter, () => tutorialProject(lab.id), this.open));
    this.article.append(lesson.root);
    const guides = element('details', 'lesson-projects'),
      labButton = element('button', 'secondary', '函数实验室');
    labButton.onclick = () => void import('./functionLab.js').then((m) => m.functionLab());
    guides.append(element('summary', '', '项目实战 · 9 个项目'), labButton);
    courses.forEach(([title, ids, steps], i) => {
      const guide = element('details'),
        tasks = element('ol'),
        open = element('button', 'secondary', '在工作台打开项目');
      open.onclick = () => this.open(courseProject(i));
      guide.append(element('summary', '', title), tasks);
      steps.split('|').forEach((step, j) => {
        const row = element('li'),
          box = element('input'),
          key = 'shaderlab.tutorial.guide.' + i + '.' + j;
        box.type = 'checkbox';
        box.ariaLabel = step;
        try {
          box.checked = localStorage.getItem(key) === '1';
        } catch {}
        box.onchange = () => {
          try {
            localStorage.setItem(key, box.checked ? '1' : '0');
          } catch {}
        };
        row.append(box, step);
        tasks.append(row);
      });
      for (const id of ids.split(' ')) guide.append(this.link(id, findTutorial(id).title), ' · ');
      guide.append(open);
      guides.append(guide);
    });
    this.article.append(guides);
    lesson.mounted();
    window.addEventListener('scroll', this.scroll, { passive: true });
    this.scroll();
    const prerequisite = lab.baseId
      ? this.link(lab.baseId, '基于练习：' + findTutorial(lab.baseId).title)
      : element('p', 'muted', '起点：会打开编辑器即可，无需三维建模经验。');
    prerequisite.classList.add('tutorial-prerequisite');
    this.article.append(prerequisite);
    const change = element('aside', 'tutorial-change');
    change.append(element('strong', '', '本章新增'), element('p', '', chapter.change));
    this.article.append(
      change,
      element('h3', '', '理解原理'),
      element('p', '', chapter.intro),
      element('p', '', chapter.detail),
    );
    const steps = element('ol', 'tutorial-steps');
    for (const [i, step] of chapter.steps.entries()) {
      const item = element('li');
      item.append(element('h4', '', step.title), element('p', '', step.body), lesson.stepLink(i));
      steps.append(item);
    }
    this.article.append(element('h3', '', '一步步实现'), steps);
    const formula = element('pre', 'tutorial-formula');
    formula.append(element('code', '', chapter.formula));
    this.article.append(element('h3', '', '核心公式'), formula);
    const diagram = formulaDiagram(chapter.id, lesson);
    if (diagram) this.article.append(diagram);
    const pitfall = element('aside', 'tutorial-pitfall');
    pitfall.append(element('strong', '', '容易混淆'), element('p', '', chapter.pitfall));
    this.article.append(pitfall, element('h3', '', '只改一个参数'));
    const experiment = element('div', 'tutorial-experiment');
    const values = [
      ['参数', chapter.experiment.parameter],
      ['当前值', chapter.experiment.before],
      ['尝试改为', chapter.experiment.after],
      ['预期变化', chapter.experiment.expected],
    ];
    const dl = element('dl');
    for (const [label, value] of values) dl.append(element('dt', '', label), element('dd', '', value));
    experiment.append(dl);
    const task = element('section', 'tutorial-exercise');
    task.append(element('h3', '', '继续挑战'), element('p', '', chapter.exercise));
    this.article.append(
      experiment,
      notebook(chapter, lesson, (id, title) => this.link(id, title), this.learned),
      task,
    );
    const learning = element('div', 'product-row'),
      mark = element('button', 'secondary');
    const refreshMark = () => {
      const learned = this.learned.has(chapter.id);
      mark.textContent = learned ? '已学完 · 撤销' : '标记为已学完';
      mark.setAttribute('aria-pressed', String(learned));
    };
    const setLearned = (complete: boolean) => {
      const progress = learnedChapters(),
        ids = new Set(progress.chapters);
      if (complete) ids.add(chapter.id);
      else ids.delete(chapter.id);
      if (complete) this.learned.add(chapter.id);
      else this.learned.delete(chapter.id);
      this.article.querySelector('.lesson-notebook')?.dispatchEvent(new Event('progress'));
      progress.chapters = Array.from(ids);
      try {
        localStorage.setItem(LEARNING_STORAGE, JSON.stringify(progress));
      } catch {
        window.dispatchEvent(
          new CustomEvent('shaderlab-recovery-error', {
            detail: getLocale() === 'en' ? 'Could not save learning progress.' : '无法保存学习进度。',
          }),
        );
      }
      this.renderOutline();
      refreshMark();
    };
    mark.id = 'tutorial-learned';
    mark.onclick = () => setLearned(!this.learned.has(chapter.id));
    refreshMark();
    const challenge = practiceForChapter(chapter.id);
    const practice = element('button', 'secondary', challenge ? '学完本章，进入练习' : '动手练习本章代码');
    practice.id = 'tutorial-practice';
    practice.onclick = () => {
      if (challenge) {
        setLearned(true);
        this.practice(challenge);
      } else lesson.openEditor(true);
    };
    learning.append(mark, practice);
    this.article.append(learning);
    const labHeader = element('div', 'tutorial-lab-header'),
      label = element('div');
    label.append(
      element('h3', '', '本章完整工程'),
      element('p', 'muted', '下方为原始代码。打开新草稿会带上当前实验或编辑的内容，保存后才加入我的作品。'),
    );
    const launch = element('button', 'primary compact', '打开练习 · 新草稿');
    launch.append(icon('arrow-up-right', 15));
    launch.id = 'tutorial-open-lab';
    launch.onclick = () => this.open(lesson.project());
    labHeader.append(label, launch);
    this.article.append(labHeader, element('p', 'tutorial-expected', '运行后应该看到：' + chapter.expected));
    const tabs = element('div', 'tutorial-pass-tabs');
    tabs.setAttribute('role', 'group');
    tabs.setAttribute('aria-label', '示例渲染通道');
    const bindings = element('p', 'tutorial-bindings muted');
    const diff = element('details', 'tutorial-diff'),
      summary = element(
        'summary',
        '',
        lab.baseId ? '查看相对「' + findTutorial(lab.baseId).title + '」的代码变化' : '查看本章新增代码',
      );
    const diffCode = element('pre');
    diffCode.tabIndex = 0;
    diff.append(summary, element('p', 'muted', '＋ 新增　− 删除　未标记的行是保留内容'), diffCode);
    const code = element('div', 'tutorial-code');
    code.id = 'tutorial-code';
    this.article.append(tabs, bindings, diff, code);
    this.preview = new WgslPreview(code, '本章完整 WGSL 代码');
    const buttons: { pass: LessonPass; button: HTMLButtonElement }[] = [];
    let selectedPass: LessonPass, compared: LessonPass | undefined;
    const renderDiff = () => {
      if (!diff.open || compared === selectedPass) return;
      const base = TUTORIAL_LABS.find((item) => item.id === lab.baseId);
      const previous = base?.passes.find((p) => p.id === selectedPass.id)?.code ?? '';
      diffCode.replaceChildren(
        ...tutorialDiff(previous, selectedPass.code).map((line) =>
          element(
            'span',
            'tutorial-diff-' + line.kind,
            (line.kind === 'added' ? '+ ' : line.kind === 'removed' ? '- ' : '  ') + line.text + '\n',
          ),
        ),
      );
      compared = selectedPass;
    };
    diff.ontoggle = renderDiff;
    const showPass = (pass: LessonPass) => {
      for (const item of buttons) {
        const selected = item.pass.id === pass.id;
        item.button.classList.toggle('active', selected);
        item.button.setAttribute('aria-pressed', String(selected));
      }
      const connected = pass.channels
        .map((channel, i) => (channel.kind === 'none' ? '' : 'iChannel' + i + ' → ' + channelName(channel)))
        .filter(Boolean);
      bindings.textContent = connected.length ? connected.join('　·　') : '本 Pass 无需纹理输入。';
      selectedPass = pass;
      renderDiff();
      this.preview!.show(pass.code);
      this.preview!.view.requestMeasure();
    };
    for (const pass of lab.passes) {
      const button = element('button', 'compact', PASS_LABELS[pass.id]);
      button.onclick = () => showPass(pass);
      tabs.append(button);
      buttons.push({ pass, button });
    }
    showPass(lab.passes.find((pass) => pass.id === 'image')!);
    if (chapter.references.length) {
      const references = element('ul', 'tutorial-references');
      for (const id of chapter.references) {
        const source = TUTORIAL_REFERENCES[id]!,
          item = element('li'),
          link = element('a', '', source.title);
        link.append(icon('external-link', 14));
        link.href = source.url;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        item.append(link, element('small', '', source.author));
        references.append(item);
      }
      this.article.append(element('h3', '', '延伸阅读 · 作者原文'), references);
    }
    const nav = element('nav', 'tutorial-pagination');
    nav.setAttribute('aria-label', '章节导航');
    if (index > 0)
      nav.append(
        withIcon(this.link(TUTORIAL_CHAPTERS[index - 1]!.id, TUTORIAL_CHAPTERS[index - 1]!.title), 'arrow-left'),
      );
    if (index + 1 < TUTORIAL_CHAPTERS.length)
      nav.append(
        withIcon(this.link(TUTORIAL_CHAPTERS[index + 1]!.id, TUTORIAL_CHAPTERS[index + 1]!.title), 'arrow-right', true),
      );
    this.article.append(nav);
  }
  hide() {
    window.removeEventListener('scroll', this.scroll);
    clearTimeout(this.timer);
    this.savePosition();
    this.drawer.close();
    this.lab?.dispose();
    this.lab = undefined;
    this.preview?.destroy();
    this.preview = undefined;
  }
  dispose() {
    this.hide();
    this.narrow.removeEventListener('change', this.layout);
  }
}
