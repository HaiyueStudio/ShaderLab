import {
  ApplicationSettings,
  Dialogs,
  Image,
  ScrollView,
  StackLayout,
  TextView,
  Slider,
  File,
  knownFolders,
  type Page,
} from '@nativescript/core';
import { NativeRenderHost, NativeTouchInput } from '@haiyue/native/engine';
import { Canvas } from '@nativescript/canvas';
import { makeTutorialProject } from '../../../shared/dist/domain/tutorials/tutorialLabs.js';
import { TUTORIAL_CHAPTERS } from '../../../shared/dist/domain/tutorials/tutorialContent.js';
import {utf8Bytes} from '../../../shared/dist/domain/engineExport.js';
import { LEARNING_STORAGE, parseLearning, practiceForChapter } from '../../../shared/dist/domain/learning.js';
import { parsePracticeRecords, PRACTICE_STORAGE } from '../../../shared/dist/domain/practice.js';
import { lessonExperiment } from '../../../web/src/tutorialExperiments.js';
import { lessonStep } from '../../../web/src/tutorialSteps.js';
import { lessonChallenge, diagnosticLesson } from '../../../web/src/lessonChallenge.js';
import { parseSteps, defaultSteps, uv, type LessonStep } from '../../../web/src/lessonFormat.js';
import { recommendChapter, markdown } from '../../../web/src/learningTools.js';
import { stage, steps } from '../../../web/src/lessonStages.js';
import { courses } from '../../../web/src/guidedProjects.js';
import { errorRatio, heatmap, cases } from '../../../web/src/lessonMetrics.js';
import { mask } from '../../../web/src/projectAnalysis.js';
import { createProject, passOf, type ShaderProject, type PassId } from '../project';
import { NativeShaderRuntime } from '../gpu-runtime';
import { NativeStudio } from '../studio';
import { bindShaderHighlight } from '../highlight';
import { pickFile, shareFile } from '../files';
import type { TutorialPorts } from '../tutorial';
import { body, action, text, field } from './product-tools';
import { keyboardRows } from './shader-keys';
import { previewKeys } from '../lesson-input';
import { previewSource } from './studio-ui';
type Open = (create: () => Page) => void;
type Book = {
  star: boolean;
  note: string;
  failed?: boolean;
  checks?: boolean;
  clips: { pass: string; time: string; code: string }[];
  snaps: [];
};
const bookKey = (id: string) => 'shaderlab.tutorial.notes.' + id;
function read<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(ApplicationSettings.getString(key, '')!) ?? fallback;
  } catch {
    return fallback;
  }
}
const book = (id: string) => read<Book>(bookKey(id), { note: '', star: false, clips: [], snaps: [] });
const put = (key: string, value: unknown) => ApplicationSettings.setString(key, JSON.stringify(value));
const lessonKey = 'shaderlab.lessons.v1';
function sheet(ports: TutorialPorts, title: string) {
  const page = ports.page(title),
    content = body(),
    status = text('', 'muted'),
    scroll = new ScrollView();
  content.addChild(status);
  scroll.content = content;
  page.content = scroll;
  const add = (name: string, fn: () => unknown) => action(content, name, fn, status);
  return { page, content, status, add };
}
export function studyIndex(ports: TutorialPorts, content: StackLayout, open: Open) {
  const status = text('', 'muted');
  action(
    content,
    '函数速查',
    () =>
      open(() => {
        const { page, content, add } = sheet(ports, '函数速查');
        const search = field(content, '函数名或用途', ''),
          list = new StackLayout();
        content.addChild(list);
        const draw = () => {
          list.removeChildren();
          for (const [fn, note] of [
            ['mix(a, b, t)', '插值 · 用 t 控制两种颜色或数值的权重'],
            ['smoothstep(a, b, x)', '平滑过渡 · 在边界之间生成柔和遮罩'],
            ['step(edge, x)', '阶跃 · x 小于边界时返回零，其他情况返回一'],
            ['clamp(x, a, b)', '限制范围 · 避免颜色或参数越界'],
            ['fract(x)', '重复与平铺 · 取 x 减去 floor(x) 的结果'],
            ['length(p)', '距离 · 向量到原点的长度'],
            ['normalize(v)', '方向 · 将非零向量缩放到单位长度'],
            ['dot(a, b)', '点积 · 计算光照或方向相似度'],
            ['fwidth(x)', '抗锯齿 · 计算相邻片元沿两轴的变化量绝对值之和'],
            ['channel0(uv)', '纹理 · 读取第一个通道的颜色'],
            ['iMouse.xy / iResolution.xy', '交互 · 将像素坐标换算到归一化坐标'],
            ['iTimeDelta', '动画 · 相邻帧的时间间隔，单位秒'],
          ]) {
            if (!(fn + note).toLowerCase().includes((search.text ?? '').trim().toLowerCase())) continue;
            list.addChild(text(fn, 'section'));
            list.addChild(text(note));
          }
        };
        search.on('textChange', draw);
        draw();
        return page;
      }),
    status,
  );
  action(
    content,
    '复习建议、项目课与自编教程',
    () =>
      open(() => {
        const { page, content, add, status } = sheet(ports, '学习工作台');
        const learned = parseLearning(ApplicationSettings.getString(LEARNING_STORAGE, '{}')).chapters,
          records = parsePracticeRecords(ApplicationSettings.getString(PRACTICE_STORAGE, '{}'));
        const items = TUTORIAL_CHAPTERS.map((chapter) => ({ chapter, book: book(chapter.id) }));
        const next = recommendChapter(
          items.map(({ chapter: { id, title }, book: b }) => {
            const practice = records[practiceForChapter(id) ?? ''];
            return {
              id,
              title,
              learned: learned.includes(id),
              failed: !!b.failed,
              passed: !!b.checks,
              attempts: practice?.attempts ?? 0,
              solved: !!practice?.passed,
            };
          }),
          '',
        );
        if (next) {
          status.text = next.reason;
          add(next.chapter.title, () => page.frame.navigate({ create: () => ports.chapter(next.chapter.id) }));
        }
        const total = TUTORIAL_CHAPTERS.length;
        const done = items.filter((i) => learned.includes(i.chapter.id)).length;
        content.addChild(
          text(
            '已完成 ' +
              done +
              ' / ' +
              total +
              ' 章 · 练习通过 ' +
              Object.values(records).filter((r) => r.passed).length +
              ' 项',
            'section',
          ),
        );
        const today = items.filter(({ chapter, book: b }) => !learned.includes(chapter.id) || b.failed);
        if (today.length) {
          const item = today[Math.floor(Date.now() / 86400000) % today.length]!;
          add('今日挑战 · ' + item.chapter.title, () =>
            page.frame.navigate({ create: () => lessonLab(ports, item.chapter.id) }),
          );
        }
        add('导出学习进度与笔记', async () => {
          const f = knownFolders.temp().getFile('ShaderLab-study.json');
          const json = JSON.stringify({
            format: 'ShaderLab-study-1',
            learning: { chapters: learned },
            practice: records,
            notes: Object.fromEntries(items.map(({ chapter, book: b }) => [chapter.id, b])),
          });
          if (utf8Bytes(json).length > 8 * 1024 * 1024)
            throw Error('进度包超过 8 MiB，请清理部分代码片段');
          await f.writeText(json);
          await shareFile(f.path);
        });
        add('合并学习进度与笔记', async () => {
          const path = await pickFile('project');
          if (!path) return;
          const file = File.fromPath(path);
          if (file.size > 8 * 1024 * 1024) throw Error('进度包超过 8 MiB');
          const data = JSON.parse(await file.readText());
          if (data?.format !== 'ShaderLab-study-1' || !Array.isArray(data.learning?.chapters))
            throw Error('请选择 ShaderLab 学习进度 JSON');
          const incoming = parseLearning(JSON.stringify(data.learning)).chapters;
          const progress = parsePracticeRecords(JSON.stringify(data.practice ?? {}));
          if (
            !(await Dialogs.confirm(
              '合并 ' +
                incoming.length +
                ' 章学习记录和 ' +
                Object.keys(progress).length +
                ' 项练习？保留本机笔记与练习源码。',
            ))
          )
            return;
          const local = parsePracticeRecords(ApplicationSettings.getString(PRACTICE_STORAGE, '{}'));
          for (const [key, v] of Object.entries(progress)) {
            const before = local[key];
            local[key] = before
              ? {
                  ...before,
                  best: Math.max(before.best, v.best),
                  passed: v.passed || before.passed,
                  attempts: Math.max(before.attempts ?? 0, v.attempts ?? 0),
                }
              : v;
          }
          for (const {
            chapter: { id },
          } of items) {
            const prev = book(id),
              next = data.notes?.[id] as Book | undefined;
            if (!next || typeof next.note !== 'string' || !Array.isArray(next.clips)) continue;
            const clips = next.clips.filter(
              (c) =>
                c &&
                typeof c.code === 'string' &&
                c.code.length <= 100000 &&
                typeof c.pass === 'string' &&
                typeof c.time === 'string',
            );
            put(bookKey(id), {
              ...prev,
              note: prev.note || next.note.slice(0, 50000),
              star: prev.star || next.star === true,
              checks: prev.checks || next.checks === true,
              failed: prev.failed ?? next.failed === true,
              clips: [...prev.clips, ...clips.filter((c) => !prev.clips.some((v) => v.code === c.code))].slice(0, 12),
            });
          }
          const known = new Set(items.map((i) => i.chapter.id));
          put(LEARNING_STORAGE, { chapters: [...new Set([...learned, ...incoming.filter((id) => known.has(id))])] });
          put(PRACTICE_STORAGE, local);
          status.text = '学习记录已合并，重新进入学习工作台可查看最新进度';
        });
        add('分享 Markdown 笔记', async () => {
          const f = knownFolders.temp().getFile('ShaderLab-notes.md');
          await f.writeText(markdown(TUTORIAL_CHAPTERS.map((chapter) => ({ chapter, book: book(chapter.id) }))));
          await shareFile(f.path);
        });
        for (const { chapter, book: b } of items)
          if (b.star || b.failed)
            add((b.failed ? '复习 · ' : '★ ') + chapter.title, () =>
              page.frame.navigate({ create: () => lessonLab(ports, chapter.id) }),
            );
        content.addChild(text('项目课', 'section'));
        courses.forEach(([title], i) =>
          add(title, () =>
            page.frame.navigate({
              create: () => {
                const course = sheet(ports, title);
                steps[i]!.forEach((_, j) => {
                  const item = stage(i, j),
                    key = 'studio.stage.' + i + '.' + j;
                  course.add((read(key, { checks: false }).checks ? '✓ ' : '') + item.title, () =>
                    course.page.frame.navigate({
                      create: () => {
                        const starter = structuredClone(item.project);
                        passOf(starter, item.pass).code = item.starter;
                        return runner(
                          ports,
                          item.title,
                          starter,
                          item.project,
                          item.pass,
                          key,
                          courses[i]![2].split('|')[j],
                        );
                      },
                    }),
                  );
                });
                return course.page;
              },
            }),
          ),
        );
        add('自编教程与综合挑战', () => page.frame.navigate({ create: () => classroom(ports) }));
        return page;
      }),
    status,
  );
  content.addChild(status);
}
function classroom(ports: TutorialPorts) {
  const { page, content, add, status } = sheet(ports, '自编教程');
  const steps = read<LessonStep[]>(lessonKey, structuredClone(defaultSteps));
  let current = 0;
  const title = field(content, '步骤标题', ''),
    area = (label: string) => {
      content.addChild(text(label));
      const v = new TextView();
      v.height = 130;
      v.autocorrect = false;
      content.addChild(v);
      return v;
    };
  const description = area('任务'),
    code = area('起始 WGSL'),
    answer = area('参考 WGSL · 留空自由创作');
  const list = new StackLayout();
  content.addChild(list);
  function load(i: number) {
    current = i;
    const item = steps[i]!;
    title.text = item.title;
    description.text = item.body;
    code.text = item.code;
    answer.text = item.answer;
    list.removeChildren();
    steps.forEach((s, n) =>
      action(
        list,
        (i === n ? '● ' : '') + s.title,
        () => {
          if (current !== n) {
            save();
            load(n);
          }
        },
        status,
      ),
    );
  }
  const save = () => {
    const item = {
      title: title.text ?? '',
      body: description.text ?? '',
      code: code.text ?? '',
      answer: answer.text ?? '',
    };
    const next = parseSteps(steps.map((s, n) => (n === current ? item : s)));
    put(lessonKey, next);
    steps[current] = item;
    load(current);
    status.text = '已保存';
    return item;
  };
  load(0);
  add('保存步骤', save);
  add('新增步骤', () => {
    if (steps.length >= 30) throw Error('最多 30 步');
    save();
    steps.push({ title: '新步骤', body: '', code: uv, answer: '' });
    load(steps.length - 1);
  });
  add('开始挑战', () => {
    const item = save(),
      make = (source: string) => {
        const doc = createProject(item.title);
        passOf(doc, 'image').code = source;
        return doc;
      };
    page.frame.navigate({
      create: () =>
        runner(
          ports,
          item.title,
          make(item.code),
          item.answer ? make(item.answer) : undefined,
          'image',
          'studio.custom.' + current,
          item.body,
        ),
    });
  });
  add('导出 JSON', async () => {
    save();
    const f = knownFolders.temp().getFile('ShaderLab-lessons.json');
    await f.writeText(JSON.stringify(steps, null, 2));
    await shareFile(f.path);
  });
  add('导入 JSON 为新步骤', async () => {
    save();
    const path = await pickFile('project');
    if (!path) return;
    const f = File.fromPath(path);
    if (f.size > 12 * 1024 * 1024) throw Error('教程文件过大');
    const items = parseSteps(JSON.parse(await f.readText()));
    const original = JSON.stringify(steps) === JSON.stringify(defaultSteps);
    const next = original ? items : parseSteps([...steps, ...items]);
    put(lessonKey, next);
    const start = original ? 0 : steps.length;
    steps.splice(0, steps.length, ...next);
    load(start);
  });
  return page;
}
export function lessonLab(ports: TutorialPorts, id: string) {
  const chapter = TUTORIAL_CHAPTERS.find((v) => v.id === id)!,
    original = makeTutorialProject(id, createProject);
  const ex = lessonExperiment(id),
    rule = ex.rule,
    challenge = lessonChallenge(id);
  return runner(
    ports,
    chapter.title,
    original,
    ex.apply(original, rule.target).project,
    ex.pass,
    bookKey(id),
    chapter.goal,
    ({ content, status, add }, set) => {
      chapter.steps.slice(0, 3).forEach((step, i) =>
        add(i + 1 + ' · ' + step.title, () => {
          const v = lessonStep(original, id, i);
          status.text = v.line;
          return set(v.project);
        }),
      );
      const expression = text(ex.line(rule.start));
      content.addChild(expression);
      let current = rule.start;
      const update = (n: number) => {
        current = n;
        expression.text = ex.line(current);
      };
      if (rule.choices)
        rule.choices.forEach((label, i) =>
          add(label, () => {
            update(i ? rule.target : rule.start);
            return set(ex.apply(original, current).project);
          }),
        );
      else {
        const slider = new Slider();
        slider.minValue = rule.min;
        slider.maxValue = rule.max;
        slider.value = current;
        slider.on('valueChange', () =>
          update(
            Number(
              Math.min(rule.max, rule.min + Math.round((slider.value - rule.min) / rule.step) * rule.step).toFixed(6),
            ),
          ),
        );
        content.addChild(slider);
        add('应用实验参数', () => set(ex.apply(original, current).project));
      }
      add('还原示例', () => {
        update(rule.start);
        return set(original);
      });
      const answer = field(content, challenge.prompt, '');
      add('检查填空', () => {
        status.text =
          answer.text?.trim() === challenge.answer ? '正确，试试修改下面的代码。' : '再观察一下表达式的变化。';
      });
    },
    id,
  );
}
type Tools = ReturnType<typeof sheet>;
function runner(
  ports: TutorialPorts,
  title: string,
  original: ShaderProject,
  target: ShaderProject | undefined,
  pass: PassId,
  key: string,
  task?: string,
  extras?: (ui: Tools, set: (p: ShaderProject) => Promise<void>) => void,
  id?: string,
) {
  const ui = sheet(ports, title),
    { page, content, add, status } = ui;
  if (task) content.addChild(text(task));
  const canvas = new Canvas();
  canvas.ignoreTouchEvents = true;
  canvas.height = 210;
  content.addChild(canvas);
  const editor = new TextView();
  editor.autocorrect = false;
  editor.height = 280;
  const saved = read(key, { code: '', initial: '', checks: false, lastRun: undefined as string | undefined });
  let demo: ShaderProject | undefined,
    closed = false,
    busy = false,
    host: NativeRenderHost | undefined,
    r: NativeShaderRuntime | undefined,
    input: NativeTouchInput | undefined;
  const initial = passOf(original, pass).code;
  const restored = saved.initial === initial && typeof saved.code === 'string';
  let lastRun = restored && typeof saved.lastRun === 'string' ? saved.lastRun : undefined;
  editor.text = restored ? saved.code : initial;
  const hasKeyboard = original.passes.some((p) => p.enabled && p.channels.some((c) => c.kind === 'keyboard'));
  const demoSource = new TextView();
  demoSource.editable = false;
  demoSource.height = 145;
  demoSource.visibility = 'collapse';
  const highlighter = bindShaderHighlight(editor, () => 'wgsl');
  function save(checks?: boolean) {
    const v = read(key, book(id ?? key));
    put(key, {
      ...v,
      code: editor.text ?? '',
      initial,
      lastRun,
      ...(checks === undefined ? {} : { checks, failed: !checks }),
    });
  }
  const output = text('', 'muted'),
    image = new Image();
  image.height = 140;
  image.visibility = 'collapse';
  const snapshot = () => {
    const p = structuredClone(original);
    passOf(p, pass).code = editor.text ?? '';
    return p;
  };
  const run = async (check = false, example?: ShaderProject) => {
    if (!r || closed) {
      output.text = '正在初始化预览';
      return;
    }
    if (busy) return;
    busy = true;
    try {
      const current = example ?? snapshot(),
        runtime = r;
      await runtime.compile(current);
      if (closed) return;
      runtime.setPlaying(true);
      output.text = example ? '演示中 · 下方练习代码已保留' : '已运行';
      if (!example) {
        lastRun = passOf(current, pass).code;
        save();
        demoSource.visibility = 'collapse';
        demo = undefined;
      }
      if (!check || !target) return;
      output.text = '正在比较 4 组输入与分辨率…';
      const frames = async (p: ShaderProject) =>
        runtime.isolated(p, async (temp) => {
          const samples: Uint8Array[] = [],
            s = (temp.studio = new NativeStudio(p.id, () => {}));
          for (const c of cases) {
            temp.setExportSize(c);
            s.remote = { mouse: [...c.mouse], gyro: c.gyro };
            for (let i = 0; i <= c.n; i++) {
              if (closed) throw Error('已关闭');
              if (hasKeyboard) previewKeys(temp.keyboard, i);
              temp.renderExportFrame(i, 30);
              if (i % 12 === 11) await new Promise((ok) => setTimeout(ok, 0));
            }
            samples.push((await temp.readImage(pass)).pixels);
          }
          return samples;
        });
      const actual = await frames(current);
      let expected: Uint8Array[],
        distance = Infinity;
      try {
        expected = await frames(target);
      } catch (e) {
        throw Error('参考答案渲染失败，未评分 · ' + String(e));
      }
      if (!key.startsWith('studio.custom.')) {
        try {
          distance = errorRatio(await frames(original), expected);
        } catch (e) {
          throw Error('起始示例渲染失败，未评分 · ' + String(e));
        }
      }
      if (hasKeyboard && distance <= 0.001) throw Error('当前键盘输入未能区分起始和目标画面，未评分。');
      const errors = actual.map((v, i) => errorRatio([v], [expected[i]!])),
        peak = errors.indexOf(Math.max(...errors)),
        error = errorRatio(actual, expected);
      const ok =
        error <= Math.min(2, distance * 0.2) &&
        errors[peak]! <= 3 &&
        (distance > 0.001 ||
          mask(passOf(current, pass).code).replace(/\s/g, '') === mask(passOf(target, pass).code).replace(/\s/g, ''));
      if (closed || editor.text !== passOf(current, pass).code) return;
      save(ok);
      const c = cases[peak]!;
      image.imageSource = previewSource(runtime, {
        width: c.width,
        height: c.height,
        pixels: new Uint8Array(heatmap(actual[peak]!, expected[peak]!)),
      });
      image.visibility = 'visible';
      output.text =
        (ok ? '通过' : '再试一次') +
        ' · 平均误差 ' +
        error.toFixed(3) +
        ' · 最大偏差画面 ' +
        c.width +
        ' × ' +
        c.height;
    } catch (e) {
      if (!closed) {
        output.text = String(e);
        // Only a complete comparison counts as an attempt.
        const suggestion = diagnosticLesson(String(e));
        if (suggestion)
          status.text = '建议复习 ' + (TUTORIAL_CHAPTERS.find((c) => c.id === suggestion)?.title ?? suggestion);
      }
    } finally {
      busy = false;
    }
  };
  if (hasKeyboard) keyboardRows(content, () => r, true);
  extras?.(ui, async (project) => {
    if (busy) return;
    demo = project;
    demoSource.text = passOf(project, pass).code;
    demoSource.visibility = 'visible';
    await run(false, project);
  });
  if (extras) {
    content.addChild(demoSource);
    add('将演示复制到练习', async () => {
      const source = demo && passOf(demo, pass).code;
      if (!source || busy) {
        status.text = '请先选择分步演示或实验';
        return;
      }
      if (editor.text !== initial && editor.text !== source && !(await Dialogs.confirm('用演示代码替换当前练习？')))
        return;
      if (closed || busy) return;
      editor.text = source;
      save();
      await run();
    });
  }
  content.addChild(text('WGSL · ' + pass, 'section'));
  content.addChild(editor);
  content.addChild(output);
  content.addChild(image);
  add('运行', () => run());
  if (restored && lastRun !== undefined && lastRun !== editor.text) {
    add('恢复上次运行的练习', async () => {
      if (busy || lastRun === undefined || lastRun === editor.text) return;
      if (!(await Dialogs.confirm('用上次运行成功的代码替换当前练习？')) || closed || busy) return;
      editor.text = lastRun;
      save();
      output.text = '已恢复代码，点击运行查看效果';
    });
  }
  add('暂停 / 继续', () => r?.setPlaying(!r.playing));
  if (target) add('对比目标并生成热图', () => run(true));
  add('打开到编辑器', () => page.frame.navigate({ create: () => ports.project(snapshot()) }));
  if (id) {
    const b = book(id),
      note = field(content, '笔记', b.note);
    add('保存笔记', () => {
      put(key, { ...book(id), note: note.text ?? '' });
      status.text = '笔记已保存';
    });
    add('收藏 / 取消收藏本章', () => {
      const v = book(id);
      v.star = !v.star;
      put(key, v);
      status.text = v.star ? '已收藏' : '已取消收藏';
    });
    const clips = new StackLayout();
    content.addChild(clips);
    const draw = () => {
      clips.removeChildren();
      for (const c of book(id).clips)
        action(
          clips,
          '还原 ' + c.time,
          () => {
            editor.text = c.code;
            return run();
          },
          status,
        );
    };
    draw();
    add('保存代码快照', () => {
      const v = book(id);
      v.clips = [{ pass, time: new Date().toLocaleString(), code: editor.text ?? '' }, ...v.clips].slice(0, 12);
      put(key, v);
      draw();
    });
  }
  canvas.on('loaded', () => {
    if (host || closed) return;
    try {
      input = new NativeTouchInput(canvas, (event) => {
        const size = canvas.getActualSize();
        for (const v of event.points) r?.touch(event.action, v.id, v.x, v.y, size.width, size.height);
      });
      host = new NativeRenderHost(canvas, (msg) => (output.text = msg), {
        diagnosticName: 'shaderlab-lesson',
        canvasInput: input.target as unknown as HTMLCanvasElement,
        needsAnimationFrame: () => !!r?.playing || !!r?.hasPendingGpuWork,
        prepareScene: async (engine) => {
          r = new NativeShaderRuntime(
            engine,
            () => host?.requestFrame(),
            input!.target as unknown as HTMLCanvasElement,
          );
          if (!(await r.initialize()) || closed) return;
          r.studio = new NativeStudio(original.id, () => {});
          if (restored || editor.text !== initial || key.startsWith('studio.custom.')) {
            r.setPlaying(false);
            output.text = restored || editor.text !== initial ? '已恢复练习，点击运行查看效果' : '点击运行开始挑战';
          } else await run();
          return { product: 'ShaderLab lessons' };
        },
        disposeScene: () => r?.dispose(),
      });
    } catch (e) {
      input?.dispose();
      input = undefined;
      host?.dispose();
      host = undefined;
      output.text = '预览初始化失败 · ' + String(e);
    }
  });
  let resume: (() => void) | undefined;
  page.on('navigatingFrom', (e) => {
    r?.releaseInput();
    save();
    if ((e as { isBackNavigation?: boolean }).isBackNavigation) {
      closed = true;
      highlighter.dispose();
      host?.dispose();
      input?.dispose();
    } else resume = host?.pausePresentation();
  });
  page.on('navigatedTo', () => {
    resume?.();
    resume = undefined;
  });
  return page;
}
