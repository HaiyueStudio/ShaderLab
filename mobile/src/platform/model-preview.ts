import { Image, ImageSource, type Page } from '@nativescript/core';
import { NativeCanvasTextures } from '@haiyue/native/engine';
import { loadModel } from './import-model';
import { body, text, action, panel } from './product-tools';
import { describeModel, preparedMesh } from '../../../web/src/preparedModel.js';
import type { NativeShaderRuntime } from '../gpu-runtime';

// Lightweight orthographic wire preview. Do not replace the artist's scene
// until the model and its settings have been accepted.
export async function reviewModel(file: string, page: Page, r: NativeShaderRuntime, current: () => boolean) {
  const content = body(),
    status = text('读取本地模型…'),
    error = text('');
  content.addChild(status);
  content.addChild(error);
  let active = true,
    accepted = false;
  const modal = panel(page, '模型预览', content, () => {
    active = false;
  });
  const valid = () => active && current();
  try {
    const bytes = await loadModel(file, valid, (value) => (status.text = value));
    if (!valid()) return;
    status.text = describeModel(bytes);
    const mesh = preparedMesh(bytes),
      image = new Image();
    image.height = 210;
    image.stretch = 'aspectFit';
    content.addChild(image);
    const frame = (angle: number) => {
      const raster = new NativeCanvasTextures(r.engine.device);
      try {
        const cv = raster.createCanvas2D(512, 320),
          ctx = cv.getContext('2d')!;
        ctx.fillStyle = '#091222';
        ctx.fillRect(0, 0, 512, 320);
        ctx.strokeStyle = '#42d7ea';
        ctx.lineWidth = 0.7;
        const stride = 3 * Math.max(1, Math.ceil(mesh.indices.length / 9000)),
          p = mesh.positions;
        ctx.beginPath();
        for (let i = 0; i < mesh.indices.length; i += stride) {
          for (let j = 0; j < 3; j++) {
            const k = 3 * mesh.indices[i + j],
              x = p[k] * Math.cos(angle) + p[k + 2] * Math.sin(angle),
              z = p[k + 2] * Math.cos(angle) - p[k] * Math.sin(angle);
            const u = 256 + x * 120,
              v = 160 - (p[k + 1] * 0.97 - z * 0.23) * 120;
            if (j === 0) ctx.moveTo(u, v);
            else ctx.lineTo(u, v);
          }
          ctx.closePath();
        }
        ctx.stroke();
        image.imageSource = ImageSource.fromBase64Sync(cv.toDataURL('image/png').split(',')[1]!);
      } finally {
        raster.dispose();
      }
    };
    let angle = 0.45;
    frame(angle);
    action(content, '旋转预览 90°', () => frame((angle += Math.PI / 2)), error);
    action(
      content,
      '应用到当前作品',
      () => {
        accepted = true;
        modal.close();
      },
      error,
    );
    action(content, '取消', () => modal.close(), error);
    await modal.closed;
    if (accepted && current()) return bytes;
  } catch (e) {
    if (valid()) throw e;
  } finally {
    if (active) modal.close();
  }
}
