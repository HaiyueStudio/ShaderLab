import {ShaderRuntime} from './runtime.js';
import type {ShaderProject} from './model.js';

// Gallery playback must not request camera access or play a sound track.
export function previewProject(project: ShaderProject): ShaderProject {
  return {
    ...project,
    sound: {...project.sound, enabled: false},
    preview: {...project.preview, mode: 'canvas', scale: 1},
    passes: project.passes.map(pass => ({
      ...pass, channels: pass.channels.map(c => c.kind === 'camera' ? {kind: 'none'} : c),
    })),
  };
}

/** One lazy GPU surface for the entire gallery. Always keep the poster under it. */
type PreviewWork={project:ShaderProject;scene?:ReturnType<ShaderRuntime['sceneSnapshot']>};
export type PreviewSource = ShaderProject | ((current:()=>boolean) => Promise<PreviewWork|undefined>);
export function createGalleryPreview() {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const canvas = document.createElement('canvas');
  canvas.className = 'example-playback';
  canvas.setAttribute('aria-hidden', 'true');
  let owner: HTMLElement | undefined, runtime: ShaderRuntime | undefined;
  let startTimer: number | undefined, idleTimer: number | undefined;
  let sequence = 0, pending = Promise.resolve();

  function release() {
    clearTimeout(idleTimer);
    pending = pending.then(async () => {
      const current = runtime;
      runtime = undefined;
      await current?.dispose().catch(() => {});
    });
  }

  function stop() {
    sequence++;
    clearTimeout(startTimer);
    owner = undefined;
    if (runtime) {
      runtime.onFrame = undefined;
      runtime.setVisible(false);
      runtime.invalidate();
      clearTimeout(idleTimer);
      idleTimer = window.setTimeout(release, 1200);
    }
    canvas.remove();
    canvas.classList.remove('ready');
  }

  function play(art: HTMLElement, source: PreviewSource) {
    if (owner === art || reduced.matches || document.hidden || !navigator.gpu || document.querySelector('.card-menu:popover-open')) return;
    stop();
    owner = art;
    const request = sequence;
    const current = () => request === sequence && art.isConnected;
    startTimer = window.setTimeout(() => {
      pending = pending.then(async () => {
        if (!current()) return;
        // Saved projects may contain large assets. Load only after the hover delay.
        const work = typeof source === 'function' ? await source(current) : {project:source};
        if (!current()||!work) return;
        const {project,scene}=work;
        clearTimeout(idleTimer);
        art.append(canvas);
        // Measure once per card. Measuring the animated bounding rect every frame
        // would recreate the GPU targets and reset shader time as the card tilts.
        if (runtime) {
          runtime.engine.resizeToDisplaySize();
        } else {
          const player = runtime = new ShaderRuntime(canvas, 'manual');
          try { await player.initialize(); }
          catch (error) {
            runtime = undefined;
            await player.dispose().catch(() => {});
            throw error;
          }
          player.setVisible(false);
          canvas.tabIndex = -1;
          player.onError = () => { stop(); release(); };
        }
        if (!current()) return;
        const player = runtime;
        const prepared = await player.prepare(previewProject(project));
        if (!current()) { player.releasePrepared(prepared); return; }
        player.commit(prepared,scene);
        player.onFrame = () => {
          canvas.classList.add('ready');
          player.onFrame = undefined;
        };
        player.setPlaying(true);
        player.setVisible(true);
      }).catch(() => {
        // A cancelled or unsupported shader leaves its still preview in place.
        if (current()) { stop(); release(); }
      });
    }, 140);
  }

  function attach(button: HTMLButtonElement, art: HTMLElement, project: PreviewSource) {
    const leave = () => { if (owner === art) stop(); };
    button.addEventListener('pointerenter', event => {
      if (event.pointerType === 'mouse' || event.pointerType === 'pen') play(art, project);
    });
    button.addEventListener('pointerleave', leave);
    button.addEventListener('pointercancel', leave);
    button.addEventListener('focus', () => { if (button.matches(':focus-visible')) play(art, project); });
    button.addEventListener('blur', leave);
    button.addEventListener('click', leave);
    return leave;
  }

  const suspend = () => { stop(); release(); };
  const visibility = () => { if (document.hidden) suspend(); };
  const motionChange = () => { if (reduced.matches) suspend(); };
  document.addEventListener('visibilitychange', visibility);
  reduced.addEventListener('change', motionChange);
  window.addEventListener('blur', suspend);
  return {attach, suspend, dispose() {
    document.removeEventListener('visibilitychange', visibility);
    reduced.removeEventListener('change', motionChange);
    window.removeEventListener('blur', suspend);
    suspend();
  }};
}
