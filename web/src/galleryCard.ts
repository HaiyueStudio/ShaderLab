import { t } from '../../shared/dist/views/i18n.js';
import type { createGalleryPreview, PreviewSource } from './examplePreview.js';

const tiltEnabled = matchMedia('(hover: hover) and (prefers-reduced-motion: no-preference)');

interface GalleryCardOptions {
  project: { id: string; name: string };
  category: string;
  description?: string | undefined;
  open(): void;
  preview?: { player: ReturnType<typeof createGalleryPreview>; source: PreviewSource };
}

/** Light DOM lets the library append its own actions alongside the open button. */
export class ShaderGalleryCard extends HTMLElement {
  private readonly face = document.createElement('div');
  private readonly art = document.createElement('div');
  private readonly image = new Image();
  private readonly placeholder = document.createElement('span');
  private stopPreview: (() => void) | undefined;
  private tiltFrame = 0;
  projectId = '';
  private name = '';

  localize() {
    this.querySelector('.card-open')?.setAttribute('aria-label', t('打开 {name}', {name:this.name}));
  }

  configure({project, category, description, open, preview}: GalleryCardOptions) {
    this.resetTilt();
    this.stopPreview?.();
    this.projectId = project.id;
    this.classList.add('shader-card');
    this.setAttribute('role', 'article');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'card-open';
    button.dataset.project = project.id;
    this.name = project.name;
    if (description) button.setAttribute('aria-description', description);
    button.onclick = () => { this.resetTilt(); open(); };
    button.onpointermove = button.onpointerenter = this.tilt;
    button.onpointerleave = button.onpointercancel = button.onblur = this.resetTilt;

    const tag = document.createElement('span');
    tag.className = 'card-tag';
    tag.textContent = category;
    this.art.className = 'card-art';
    this.image.alt = '';
    this.placeholder.className = 'thumbnail-placeholder';
    this.art.replaceChildren(tag);
    const info = document.createElement('div');
    info.className = 'card-info';
    const title = document.createElement('h3');
    title.textContent = project.name;
    info.append(title);
    this.face.className = 'card-face';
    this.face.replaceChildren(this.art, info);
    button.append(this.face);
    this.replaceChildren(button);
    this.localize();
    this.stopPreview = preview?.player.attach(button, this.art, preview.source);
    return this;
  }

  // Only rotate the visual layer. The button stays flat for pointer tracking and clicks.
  private tilt = (event: PointerEvent) => {
    if (event.pointerType !== 'mouse' || !tiltEnabled.matches) return;
    const {clientX, clientY} = event;
    cancelAnimationFrame(this.tiltFrame);
    this.tiltFrame = requestAnimationFrame(() => {
      const rect = this.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const x = (clientX - rect.left) / rect.width * 2 - 1;
      const y = (clientY - rect.top) / rect.height * 2 - 1;
      this.face.style.setProperty('--card-tilt', `rotateX(${-4 * y}deg) rotateY(${5 * x}deg)`);
    });
  };

  private resetTilt = () => {
    cancelAnimationFrame(this.tiltFrame);
    this.face.style.removeProperty('--card-tilt');
  };

  /** Update just the poster, preserving the running canvas and button focus. */
  setPoster(url?: string, placeholder = '暂无预览') {
    if (url) {
      if (this.image.getAttribute('src') !== url) this.image.src = url;
      this.placeholder.remove();
      if (!this.image.parentNode) this.art.prepend(this.image);
    } else {
      this.image.remove();
      this.placeholder.textContent = t(placeholder);
      if (!this.placeholder.parentNode) this.art.prepend(this.placeholder);
    }
  }

  disconnectedCallback() {
    this.resetTilt();
    this.stopPreview?.();
  }
}

customElements.define('shader-gallery-card', ShaderGalleryCard);
