type Book = {note:string;star:boolean;clips?:{time:string;code:string;pass:string}[]};
type Progress = {
  id: string;
  title: string;
  learned: boolean;
  passed: boolean;
  failed: boolean;
  attempts: number;
  solved: boolean;
};
export function recommendChapter(all: Progress[], current: string) {
  const at = all.findIndex((x) => x.id === current);
  const order = [...all.slice(at + 1), ...all.slice(0, at + 1)];
  const review = order.find((x) => x.failed) || order.find((x) => !x.passed && !x.solved && x.attempts >= 2);
  if (review)
    return {
      chapter: review,
      reason: review.failed ? '上次自测尚未通过，建议结合热图复习。' : '相关练习多次未通过，先回顾这个知识点。',
    };
  const next = order.find((x) => !x.learned && !x.passed && !x.solved) ?? order.find((x) => !x.learned && !x.passed);
  if (next)
    return {
      chapter: next,
      reason: next.solved ? '相关练习已通过，可补充学习原理。' : '已跳过掌握或练习通过的知识点，继续下一章。',
    };
}
export function markdown(items: { chapter: { title: string }; book: Book }[]) {
  const rows = ['# ShaderLab 学习笔记'];
  for (const { chapter, book } of items) {
    if (!book.note && !book.star && !book.clips?.length) continue;
    rows.push('## ' + chapter.title + (book.star ? ' ★' : ''), book.note);
    for (const clip of book.clips ?? []) {
      const fence = '`'.repeat(Math.max(3, ...(clip.code.match(/`+/g) ?? []).map((s) => s.length + 1)));
      rows.push('### ' + clip.pass + ' · ' + clip.time, fence + 'wgsl\n' + clip.code + '\n' + fence);
    }
  }
  return rows.join('\n\n') + '\n';
}
