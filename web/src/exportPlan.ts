import { usesCurrentFrame, type ShaderPass } from './model.js';

export function hasFeedback(passes: readonly ShaderPass[]) {
  return passes.some(
    (pass) => pass.enabled && pass.channels.some((c) => c.kind === 'buffer' && !usesCurrentFrame(pass.id, c.pass)),
  );
}

export function exportPlan(
  passes: readonly ShaderPass[],
  spec: { width: number; height: number; fps: number },
  requestedStart: number,
  bufferFormat: 'rgba16float' | 'rgba32float',
) {
  const buffers = passes.filter((p) => p.enabled && p.id !== 'image').length;
  const bytes = 2 * spec.width * spec.height * (4 + buffers * (bufferFormat === 'rgba32float' ? 16 : 8));
  const startFrame = Math.round(requestedStart * spec.fps);
  const replay = hasFeedback(passes) ? startFrame + 1 : 1;
  return {
    timing: { requestedStart, startFrame, start: startFrame / spec.fps },
    targetMiB: Math.ceil(bytes / 1048576),
    replay,
    warn: bytes >= 512 * 1048576 || replay > 3600,
  };
}
