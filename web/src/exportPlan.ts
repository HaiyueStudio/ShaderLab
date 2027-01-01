import { spatialTargetBytes } from './spatialShader.js';
import { targetSpec } from './bufferSpec.js';
import { historySources } from './renderPlan.js';
import { type ShaderPass } from './model.js';

export function hasFeedback(passes: readonly ShaderPass[]) {
  return historySources(passes).size > 0;
}

export function exportPlan(
  passes: readonly ShaderPass[],
  spec: { width: number; height: number; fps: number },
  requestedStart: number,
  bufferFormat: 'rgba16float' | 'rgba32float',
  doubleBuffered = false,
  rear = false,
  effects?: { ssr: number; layers: number },
  modelBytes = 0,
) {
  const feedback = historySources(passes),
    history = feedback.size;
  const bytes = passes
    .filter((p) => p.enabled)
    .reduce(
      (n, p) =>
        n + targetSpec(p, spec.width, spec.height, bufferFormat).bytes * (doubleBuffered || feedback.has(p.id) ? 2 : 1),
      modelBytes +
        spatialTargetBytes(passes, spec.width, spec.height, {
          rear,
          ssr: !!effects?.ssr,
          layers: effects?.layers ?? 0,
        }),
    );
  const startFrame = Math.round(requestedStart * spec.fps);
  const replay = history ? startFrame + 1 : 1;
  return {
    timing: { requestedStart, startFrame, start: startFrame / spec.fps },
    targetMiB: Math.ceil(bytes / 1048576),
    replay,
    warn: bytes >= 512 * 1048576 || replay > 3600,
  };
}
