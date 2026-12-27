import {markdown,recommendChapter} from './learningTools.js';
import { TUTORIAL_CHAPTERS, type TutorialChapter } from './tutorialContent.js';
import { element as el, type createTutorialLab } from './tutorialLab.js';
import type { LessonState } from './tutorialSession.js';
import { concepts, lessonChallenge } from './lessonChallenge.js';
import { passOf } from './model.js';
import { practiceForChapter } from '../../shared/dist/domain/learning.js';
import { parsePracticeRecords, PRACTICE_STORAGE } from '../../shared/dist/domain/practice.js';
export type Book = {
  failed?: boolean;
  clips?: { time: string; code: string; pass: string }[];
  note: string;
  star: boolean;
  checks?: boolean;
  snaps: { time: string; state: LessonState }[];
};
const key = (id: string) => 'shaderlab.tutorial.notes.' + id;
function read(id: string): Book {
  try {
    const data = JSON.parse(localStorage.getItem(key(id)) ?? 'null');
    if (
      typeof data?.note === 'string' &&
      (!data.clips ||
        (Array.isArray(data.clips) &&
          data.clips.every((c: any) => typeof c?.code === 'string' && typeof c.pass === 'string'))) &&
      Array.isArray(data.snaps) &&
      data.snaps.every((s: any) => s?.state && typeof s.time === 'string')
    )
      return data;
  } catch {}
  return { note: '', star: false, snaps: [] };
}
export function notebook(
  chapter: TutorialChapter,
  lesson: ReturnType<typeof createTutorialLab>,
  link: (id: string, title: string) => HTMLAnchorElement,
  learned: Set<string>,
) {
  const root = el('section', 'lesson-notebook'),
    book = read(chapter.id),
    status = el('p', 'muted'),
    error = el('small', 'recovery-error');
  status.setAttribute('role', 'status');
  const persist = () => {
    try {
      localStorage.setItem(key(chapter.id), JSON.stringify(book));
      error.textContent = '';
    } catch {
      error.textContent = '存储空间不足或不可用，本次修改仅在当前页面有效。';
    }
  };
  const btn = (text: string, fn: () => void) => {
    const b = el('button', 'secondary', text);
    b.onclick = fn;
    return b;
  };
  const challenge = lessonChallenge(chapter.id),
    blank = el('input');
  blank.ariaLabel = '补全空缺代码';
  blank.placeholder = '填入 ____ 的内容';
  blank.autocomplete = 'off';
  const diff = el('div', 'lesson-diff');
  let checking = false;
  const check = async () => {
    if (checking) return;
    checking = true;
    try {
      diff.replaceChildren();
      const current = lesson.project();
      const before = JSON.stringify(current);
      const cancelled = () => !root.isConnected;
      status.textContent = challenge.verify(passOf(current, challenge.pass).code)
        ? '目标代码已匹配，正在实际编译…'
        : '正在实际编译…';
      const result = await (
        await import('./lessonCheck.js')
      ).assessLesson(chapter.id, current, cancelled, (s) => (status.textContent = s));
      if (cancelled()) return;
      if (JSON.stringify(lesson.project()) !== before) {
        status.textContent = '实验已变化，请重新检查';
        return;
      }
      status.textContent = (result.ok ? '目标已匹配 · ' : '请继续调整 · ') + result.message;
      if (!result.ok) (await import('./lessonCheck.js')).displayGrade(diff, result);
      book.failed = !result.ok;
      if (result.ok) {
        book.checks = true;
      }
      persist();
      recommend();
    } catch (e) {
      if (root.isConnected) status.textContent = '检查未完成 · ' + String(e);
    } finally {
      checking = false;
    }
  };
  if (book.checks) status.textContent = '本章已通过目标代码检查。';
  root.append(
    el('h3', '', '实验自测 · 填空 / 逻辑 / 画面'),
    el('p', '', '将「' + chapter.experiment.parameter + '」调整为 ' + chapter.experiment.after + '，或补全代码。'),
    el('pre', '', challenge.prompt),
    blank,
    btn('检查填空', () => {
      if (blank.value.trim() !== challenge.answer) {
        status.textContent = '再试一次，注意分量名和小数写法。';
        return;
      }
      status.textContent = lesson.useTarget() ? '正确，已应用到实验。' : '正确。保留当前编辑代码，请手动应用。';
    }),
    btn('检查当前代码', check),
    status,
    diff,
  );
  const links = el('nav', 'product-row');
  const source = chapter.formula + ' ' + chapter.detail + ' ' + challenge.prompt;
  for (const [name, id] of Object.entries(concepts))
    if (id !== chapter.id && new RegExp('\\b' + name + '\\b').test(source)) links.append(link(id, name + '()'));
  root.append(links);
  const star = btn('', () => {
      book.star = !book.star;
      persist();
      draw();
    }),
    note = el('textarea'),
    snaps = el('div'),
    gallery = el('details'),
    grid = el('div', 'lesson-gallery');
  note.placeholder = '记录本章思路、调参结果或疑问…';
  note.ariaLabel = '本章笔记';
  note.value = book.note;
  note.maxLength = 8000;
  note.oninput = () => {
    book.note = note.value;
    persist();
  };
  gallery.append(el('summary', '', '本阶段作品与跨章节收藏'), grid);
  const draw = () => {
    star.textContent = book.star ? '取消收藏' : '收藏本章';
    star.setAttribute('aria-pressed', String(book.star));
    snaps.replaceChildren();
    book.snaps.forEach((snap, i) => {
      const row = el('div', 'product-row');
      row.append(
        btn('恢复 · ' + snap.time, () => {
          if (confirm('用快照替换当前实验？'))
            try {
              lesson.loadSnapshot(snap.state);
            } catch {
              error.textContent = '快照无法恢复';
            }
        }),
        btn('删除', () => {
          if (confirm('删除此快照？')) {
            book.snaps.splice(i, 1);
            persist();
            draw();
          }
        }),
      );
      snaps.append(row);
    });
    grid.replaceChildren();
    for (const item of TUTORIAL_CHAPTERS) {
      const data = item === chapter ? book : read(item.id);
      if (item.stage !== chapter.stage && !data.star) continue;
      const a = link(item.id, ''),
        img = el('img');
      img.alt = '';
      img.loading = 'lazy';
      img.src = './assets/tutorial/' + item.id + '.webp';
      a.append(img, el('span', '', (data.star ? '★ ' : '') + (learned.has(item.id) ? '✓ ' : '') + item.title));
      grid.append(a);
    }
  };
  const library = el('details'),
    results = el('div'),
    query = el('input');
  query.type = 'search';
  query.placeholder = '搜索所有章节、笔记与收藏代码';
  query.ariaLabel = query.placeholder;
  const entries = () => TUTORIAL_CHAPTERS.map((c) => ({ chapter: c, book: c.id === chapter.id ? book : read(c.id) }));
  const search = () => {
    const q = query.value.trim().toLowerCase();
    results.replaceChildren();
    for (const item of entries()) {
      const data = item.book,
        clips = data.clips ?? [];
      if (!data.note && !data.star && !clips.length) continue;
      if (![item.chapter.title, data.note, ...clips.map((x) => x.code)].join('\n').toLowerCase().includes(q)) continue;
      const panel = el('details'),
        title = el('summary', '', item.chapter.title + ' · ' + clips.length + ' 段代码');
      panel.append(title, link(item.chapter.id, '进入本章'), el('pre', '', data.note));
      clips.forEach((clip, i) => {
        panel.append(
          el('small', '', clip.pass + ' · ' + clip.time),
          el('pre', '', clip.code),
          btn('复制代码', () => {
            void navigator.clipboard.writeText(clip.code).catch(() => (error.textContent = '请手动复制代码'));
          }),
        );
        if (data === book)
          panel.append(
            btn('移除收藏', () => {
              book.clips!.splice(i, 1);
              persist();
              search();
            }),
          );
      });
      results.append(panel);
    }
    if (!results.childElementCount) results.textContent = '没有匹配的笔记或收藏。';
  };
  query.oninput = search;
  library.ontoggle = () => {
    if (library.open) search();
  };
  library.append(
    el('summary', '', '跨章节笔记和代码收藏'),
    query,
    btn('导出 Markdown', () => {
      const text = markdown(entries());
      const a = el('a');
      a.href = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }));
      a.download = 'ShaderLab-notes.md';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    }),
    results,
  );
  const collect = btn('收藏当前实验代码', () => {
    const code = passOf(lesson.project(), challenge.pass).code;
    const clips = (book.clips ??= []);
    if (clips.some((v) => v.code === code)) {
      error.textContent = '这段代码已收藏';
      return;
    }
    if (clips.length >= 10) {
      error.textContent = '每章最多收藏 10 段代码';
      return;
    }
    clips.unshift({ code, time: new Date().toLocaleString(), pass: challenge.pass });
    persist();
    library.open = true;
    query.value = '';
    search();
  });
  const route = el('aside', 'tutorial-change');
  function recommend() {
    let records: ReturnType<typeof parsePracticeRecords> = {};
    try {
      records = parsePracticeRecords(localStorage.getItem(PRACTICE_STORAGE));
    } catch {}
    const suggestion = recommendChapter(
      entries().map(({ chapter: c, book: b }) => {
        const record = records[practiceForChapter(c.id) ?? ''];
        return {
          id: c.id,
          title: c.title,
          learned: learned.has(c.id),
          passed: !!b.checks,
          failed: !!b.failed,
          attempts: record?.attempts ?? 0,
          solved: !!record?.passed,
        };
      }),
      chapter.id,
    );
    route.replaceChildren(el('strong', '', '推荐下一步'));
    if (suggestion) route.append(el('p', '', suggestion.reason), link(suggestion.chapter.id, suggestion.chapter.title));
    else route.append(' 所有章节已完成，试试项目实战。');
  }
  recommend();
  root.addEventListener('progress', recommend);
  root.append(
    route,
    el('h3', '', '我的实验记录'),
    collect,
    library,
    star,
    btn('保存实验快照', () => {
      if (book.snaps.length >= 6) {
        error.textContent = '本章最多保存 6 份快照，请先删除旧快照。';
        return;
      }
      book.snaps.unshift({ state: lesson.snapshot(), time: new Date().toLocaleString() });
      persist();
      draw();
    }),
    error,
    note,
    snaps,
    gallery,
  );
  root.addEventListener('progress', draw);
  draw();
  return root;
}
