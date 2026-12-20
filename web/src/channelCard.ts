import { t } from '../../shared/dist/views/i18n.js';
import { channelName } from '../../shared/dist/views/channel-catalog.js';
import type { BufferPreview } from './bufferPreviews.js';
import { builtinTexture } from './builtinTextures.js';
import { icon } from './icons.js';
import { CUBE_FACES, CUBE_FACE_LABELS, PASS_LABELS, type Channel, type RenderPassId, type ShaderProject } from './model.js';

interface ChannelCardOptions {
  project: Readonly<ShaderProject>;
  pass: RenderPassId;
  index: number;
  channel: Channel;
  choose(): void;
  clear(): void;
}

/** Keep the GPU canvas and focus target in light DOM for the preview renderer and drawer. */
export class ShaderChannelCard extends HTMLElement {
  bufferPreview: BufferPreview | undefined;

  configure({ project, pass, index, channel, choose, clear }: ChannelCardOptions) {
    this.className = 'channel-card';
    this.dataset.channel = String(index);
    this.dataset.pass = pass;
    this.dataset.kind = channel.kind;
    this.bufferPreview = undefined;

    const preview = document.createElement('div');
    preview.className = 'channel-body';
    this.renderPreview(preview, project, channel);
    const label = document.createElement('span');
    label.className = 'channel-number';
    label.textContent = `iChannel${index}`;

    const target = document.createElement('button');
    target.type = 'button';
    target.className = 'choose-channel';
    target.title = channelName(project, channel);
    const action = t('选择 iChannel{index} 素材', { index });
    target.setAttribute('aria-label', channel.kind === 'none' ? action : action + ' · ' + target.title);
    target.setAttribute('aria-haspopup', 'dialog');
    target.onclick = choose;
    this.replaceChildren(preview, label, target);

    if (channel.kind !== 'none') {
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'clear-channel';
      remove.title = t('清空 iChannel{index}', { index });
      remove.setAttribute('aria-label', remove.title);
      remove.append(icon('close', 14));
      remove.onclick = clear;
      this.append(remove);
    }
  }

  private renderPreview(body: HTMLElement, p: Readonly<ShaderProject>, channel: Channel) {
    if (channel.kind === 'image' || channel.kind === 'cubemap') {
      const asset = p.assets.find(a => a.id === channel.assetId);
      if (!asset) { body.append(icon('image', 22)); return; }
      if (asset.kind === 'cubemap') {
        body.classList.add('cubemap-preview');
        for (const face of CUBE_FACES) {
          const tile = document.createElement('span'), img = new Image(), label = document.createElement('small');
          img.src = asset.faces[face]; img.alt = asset.name + ' ' + CUBE_FACE_LABELS[face]; label.textContent = CUBE_FACE_LABELS[face].split(' ')[0]!;
          tile.append(img, label); body.append(tile);
        }
      } else { const img = new Image(); img.src = asset.dataUrl; img.alt = asset.name; body.append(img); }
    }
    else if (channel.kind === 'builtin') {
      const asset = builtinTexture(channel.texture), img = new Image(); img.src = asset.url; img.alt = asset.name; body.append(img);
    }
    else if (channel.kind === 'keyboard') { body.append(icon('gamepad',22)); }
    else if (channel.kind === 'video') { body.append(icon('play',22)); }
    else if (channel.kind === 'camera') { body.append(icon('camera',22)); }
    else if (channel.kind === 'buffer') {
      const canvas = document.createElement('canvas'); canvas.className = 'buffer-preview'; canvas.width = 160; canvas.height = 90;
      canvas.dataset.buffer = channel.pass; canvas.dataset.previewState = 'waiting';
      canvas.setAttribute('role', 'img'); canvas.setAttribute('aria-label', `${PASS_LABELS[channel.pass]} 渲染预览`);
      const state = document.createElement('span'); state.className = 'buffer-preview-state'; state.textContent = t('等待渲染');
      const badge = document.createElement('span'); badge.className = 'buffer-preview-badge'; badge.textContent = channel.pass.at(-1)!.toUpperCase();
      body.append(canvas, state, badge); this.bufferPreview = { canvas, pass: channel.pass };
    }
    else body.append(icon('plus',22));
  }
}

customElements.define('shader-channel-card', ShaderChannelCard);
