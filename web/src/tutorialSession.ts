import type { PassId } from './model.js';

export interface LessonState {
  value: number;
  step: number;
  compare: boolean;
  split: number;
  playing: boolean;
  expanded: boolean;
  pass?: PassId | undefined;
  sources: Partial<Record<PassId, string>>;
}

// Avoid losing edits on a chapter change when persistent storage is unavailable.
const memory = new Map<string, string | null>();
export function lessonSession(id: string) {
  const key = 'shaderlab.tutorial.lab.v1.' + id;
  function load(): LessonState | undefined {
    try {
      const raw = memory.has(key) ? memory.get(key) : localStorage.getItem(key);
      if (!raw) return;
      const item = JSON.parse(raw) as LessonState;
      if (
        !item ||
        !Number.isFinite(item.value) ||
        !Number.isInteger(item.step) ||
        !Number.isFinite(item.split) ||
        !item.sources ||
        typeof item.sources !== 'object' ||
        Object.values(item.sources).some((v) => typeof v !== 'string' || v.length > 100000)
      )
        return;
      return item;
    } catch {
      return;
    }
  }
  function save(value?: LessonState) {
    const raw = value ? JSON.stringify(value) : null;
    try {
      if (raw) localStorage.setItem(key, raw);
      else localStorage.removeItem(key);
      memory.delete(key);
      return true;
    } catch {
      memory.set(key, raw);
      return false;
    }
  }
  return { load, save };
}
