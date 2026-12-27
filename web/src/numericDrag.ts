import { Annotation, Transaction } from '@codemirror/state';
import { isolateHistory } from '@codemirror/commands';
import { EditorView, ViewPlugin } from '@codemirror/view';
import { mask } from './assist.js';

export const gesture = Annotation.define<number>();
let serial = 0;
export function literalAt(doc: string, pos: number) {
  const source = mask(doc);
  for (const hit of source.matchAll(/(?<![\w.])(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?[fhiu]?(?![\w.])/g)) {
    if (hit.index > pos) break;
    if (pos > hit.index + hit[0].length) continue;
    let from = hit.index;
    const before = source.slice(0, from);
    const signed = /(?:^|[=(:,;*+\-/<>{!]|\breturn)\s*-$/.test(before);
    if (signed) from--;
    const text = source.slice(from, hit.index + hit[0].length);
    const suffix = text.match(/[fhiu]$/)?.[0] ?? '';
    const n = parseFloat(text),
      float = /[.eEfh]/.test(text);
    if (!Number.isFinite(n)) return;
    const step = float ? 10 ** Math.max(-6, Math.floor(Math.log10(Math.abs(n) || 1)) - 2) : 1;
    return {
      from,
      text,
      at: (pixels: number, fine: boolean) => {
        const dx = Math.round(pixels / (fine && !float ? 32 : 4));
        if (!dx) return text;
        const raw = n + dx * step * (fine && float ? 0.1 : 1);
        const next = +Math.max(suffix === 'u' ? 0 : -Infinity, raw).toFixed(8);
        if (!Number.isFinite(next)) return text;
        const number =
          String(next) + (float && Number.isInteger(next) && !String(next).includes('e') ? '.0' : '') + suffix;
        return next < 0 && /[-+]$/.test(before) && !signed ? ' ' + number : number;
      },
    };
  }
}
export const numericDrag = ViewPlugin.fromClass(
  class {
    constructor(readonly view: EditorView) {}
    stop: (() => void) | undefined;
    destroy() {
      this.stop?.();
    }
    start(e: PointerEvent) {
      const view = this.view;
      if (!e.altKey || e.button !== 0 || view.state.readOnly || (e.target as Element).closest('input,button'))
        return false;
      const at = view.posAtCoords({ x: e.clientX, y: e.clientY });
      if (at == null) return false;
      const literal = literalAt(view.state.doc.toString(), at);
      if (!literal) return false;
      e.preventDefault();
      e.stopPropagation();
      this.stop?.();
      const node = view.contentDOM,
        token = ++serial,
        when = Date.now(),
        abort = new AbortController(),
        options = { signal: abort.signal };
      let last = literal.text,
        doc = view.state.doc,
        first = true;
      node.setPointerCapture(e.pointerId);
      node.classList.add('scrubbing');
      const stop = () => {
        abort.abort();
        node.classList.remove('scrubbing');
        if (node.hasPointerCapture(e.pointerId)) node.releasePointerCapture(e.pointerId);
        this.stop = undefined;
      };
      this.stop = stop;
      node.addEventListener(
        'pointermove',
        (event) => {
          if (event.pointerId !== e.pointerId) return;
          if (view.state.doc !== doc) return stop();
          const insert = literal.at(event.clientX - e.clientX, event.shiftKey);
          if (last === insert) return;
          const annotations: Annotation<unknown>[] = [gesture.of(token), Transaction.time.of(when)];
          if (first) annotations.push(isolateHistory.of('before'));
          view.dispatch({
            changes: { from: literal.from, to: literal.from + last.length, insert },
            annotations,
            userEvent: 'input.type.drag',
          });
          doc = view.state.doc;
          first = false;
          last = insert;
        },
        options,
      );
      for (const event of ['pointerup', 'pointercancel', 'lostpointercapture'])
        node.addEventListener(event, stop, options);
      window.addEventListener('blur', stop, options);
      return true;
    }
  },
  {
    eventHandlers: {
      pointerdown(e) {
        return this.start(e);
      },
    },
  },
);
