import { refreshProjectSources } from './sourceProject.js';
import { translateHlsl } from './hlsl.js';
import { translateWgsl } from './wgsl.js';
import type { ShaderProject } from './model.js';

// Source translation is independent of GPU devices and binary asset contents.
self.onmessage = async ({ data }: { data: { id: number; snapshot: ShaderProject } }) => {
  const { id, snapshot } = data;
  try {
    const linked = await refreshProjectSources(snapshot, translateHlsl, translateWgsl);
    self.postMessage({ id, snapshot, linked });
  } catch (error) {
    self.postMessage({ id, error: String(error) });
  }
};
