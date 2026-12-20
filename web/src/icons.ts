import type { HYIcon, HYIconName } from '@haiyue/ui/icon';

/** The surrounding button or label owns the accessible name. */
export function icon(name: HYIconName, size = 16): HYIcon {
  const glyph = document.createElement('hy-icon') as HYIcon;
  glyph.name = name;
  glyph.size = size;
  glyph.setAttribute('aria-hidden', 'true');
  return glyph;
}

export function withIcon<T extends Element>(element: T, name: HYIconName, end = false): T {
  const glyph = icon(name);
  if (end) element.append(glyph);
  else element.prepend(glyph);
  return element;
}
