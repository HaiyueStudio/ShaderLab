import type { Render3DSystem } from '@haiyue/engine/systems';
import type { DirectionalLight } from '@haiyue/engine';
import { FxaaPass, SsaoPass, GtaoPass, MotionBlurPass, OutlinePass } from '@haiyue/engine/postprocess';
import type { Options } from './sceneStyle.js';

// Passes are owned by this preview scene. Never install them in an embedding
// host's render pipeline or on a shader-only offscreen pass.
const active = new WeakMap<Render3DSystem, number>();
export function engineScene(
  scene: { readonly render3DSystem: Render3DSystem | null },
  light: DirectionalLight | undefined,
  style: Options,
) {
  if (light) light.castShadow = style.lightShadow === 1;
  const system = scene.render3DSystem;
  if (!system || active.get(system) === style.post) return;
  const passes = system.passes.splice(0);
  for (const pass of passes) pass.destroy();
  switch (style.post) {
    case 1:
      system.passes.push(new FxaaPass());
      break;
    case 2:
      system.passes.push(new SsaoPass(), new FxaaPass());
      break;
    case 3:
      system.passes.push(new GtaoPass(), new FxaaPass());
      break;
    case 4:
      system.passes.push(new OutlinePass());
      break;
    case 5:
      system.passes.push(new MotionBlurPass());
      break;
  }
  active.set(system, style.post);
}
