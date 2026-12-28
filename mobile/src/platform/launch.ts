import type { View } from '@nativescript/core';
export type Launch = { file: string } | { id: string } | { action: 'new' | 'learn' };
export function installLaunch(_open: (value: Launch) => void) {}
export async function indexProjects(_items: readonly { id: string; name: string }[]) {
  return true;
}
export function dropFiles(_view: View, _receive: (file: string) => void) {
  return () => {};
}

export const widgetAvailable = () => false;
export function widgetSnapshot(_url?: string) {}
