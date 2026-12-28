import { usesCurrentFrame, type PassId, type ShaderPass } from './model.js';

/** Only readers of a previous frame require their source to retain two textures. */
export function historySources(passes: readonly ShaderPass[]) {
  const sources = new Set<PassId>();
  for (const pass of passes) {
    if (!pass.enabled) continue;
    for (const channel of pass.channels) {
      if (channel.kind === 'buffer' && !usesCurrentFrame(pass.id, channel.pass)) sources.add(channel.pass);
    }
  }
  return sources;
}

// Inspect the linked source before the runtime adds declarations for every builtin.
// Unknown native modules and raw frame access are always treated as dynamic.
const live =
  /\b(?:hy_uniforms|iTime\w*|iFrame\w*|iDate|iMouse|iChannelTime|iGyro|iGesture|iAccelerometer|iOrientation|iAudio\w*|audioFFT|audioWave)\b/;
export function renderPlan(passes: readonly ShaderPass[], common: string, animated: boolean) {
  const history = historySources(passes);
  const reusable = new Set<PassId>();
  let needsDate = false;
  for (const pass of passes) {
    if (!pass.enabled) continue;
    const source = common + '\n' + pass.code;
    const native = pass.code.startsWith('// @haiyue-hlsl-module');
    needsDate ||= native || /\b(?:iDate|hy_uniforms)\b/.test(source);
    if (native || history.has(pass.id) || live.test(source) || (animated && /\biParams\b/.test(source))) continue;
    // Pass order is execution order. Feedback edges and unclassified producers
    // must never become reusable through a downstream pass.
    if (
      pass.channels.every((c) =>
        c.kind === 'buffer'
          ? usesCurrentFrame(pass.id, c.pass) && reusable.has(c.pass)
          : c.kind !== 'camera' && c.kind !== 'video' && c.kind !== 'keyboard',
      )
    ) {
      reusable.add(pass.id);
    }
  }
  return { history, reusable, needsDate };
}
