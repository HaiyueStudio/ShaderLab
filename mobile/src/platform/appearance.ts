import { Application, ApplicationSettings, Color, type Page } from '@nativescript/core';
const key = 'shaderlab.appearance';
const watches = new Set<() => void>();
export function appearance() {
  return ApplicationSettings.getString(key, '深色')!;
}
export function setAppearance(value: string) {
  ApplicationSettings.setString(key, value);
  for (const update of watches) update();
}
export function bindAppearance(page: Page) {
  const refresh = () => {
    const choice = appearance();
    const light = choice === '浅色' || (choice === '跟随系统' && Application.systemAppearance() === 'light');
    const names = page.className?.split(' ').filter((v) => v && v !== 'labLight' && v !== 'largeType') ?? [];
    if (ApplicationSettings.getBoolean('shaderlab.large', false)) names.push('largeType');
    if (light) names.push('labLight');
    page.className = names.join(' ');
    page.backgroundColor = new Color(light ? '#F2F5FC' : '#080B21');
  };
  const load = () => {
    watches.add(refresh);
    Application.on(Application.systemAppearanceChangedEvent, refresh);
    refresh();
  };
  page.on('loaded', load);
  page.on('unloaded', () => {
    watches.delete(refresh);
    Application.off(Application.systemAppearanceChangedEvent, refresh);
  });
}
