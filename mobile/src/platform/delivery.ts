import { Application, Image, path, knownFolders, File } from '@nativescript/core';
import { NativeCanvasTextures } from '@haiyue/native/engine';
import {
  parseAnimation,
  createAnimationShaderParseOptions,
  type AnimationShaderEffectComponent,
} from '@haiyue/animation-spec';
import { AnimationShaderEffect } from '../../../web/src/vendorHyaEffect.js';
import { createHyaAsset } from '../../../web/src/hyaPackage.js';
import { exportPlan } from '../../../web/src/exportPlan.js';
import { hyaExportOptions } from '../../../shared/dist/domain/hyaExport.js';
import { utf8Bytes } from '../../../shared/dist/domain/engineExport.js';
import { FrameArchive, exportSpec } from '../../../shared/dist/domain/sharing.js';
import type { ShaderProject } from '../project';
import { NativeStudio } from '../studio';
import { atlas, compareFrames } from '../delivery-plan';
import { number, previewSource, type StudioUI, type Pixels } from './studio-ui';
import { base64 } from './product-tools';
import { shareFile, writeBytes } from '../files';
import { encodeVideo } from './video-export';
const json = (v: unknown) => utf8Bytes(JSON.stringify(v, null, 2));
function rasterizer(u: StudioUI, w: number, h: number) {
  const raster = new NativeCanvasTextures(u.r.engine.device);
  try {
    const cv = raster.createCanvas2D(w, h),
      ctx = cv.getContext('2d')!;
    return {
      draw: (p: Pixels, x = 0, y = 0) => {
        const data = ctx.createImageData(p.width, p.height);
        data.data.set(p.pixels);
        ctx.putImageData(data, x, y);
      },
      png: () => base64(cv.toDataURL('image/png').split(',')[1]!),
      clear: () => ctx.clearRect(0, 0, w, h),
      dispose: () => raster.dispose(),
    };
  } catch (e) {
    raster.dispose();
    throw e;
  }
}
export function delivery(u: StudioUI) {
  const width = u.input('宽', 512),
    height = u.input('高', 512),
    seconds = u.input('时长 · 秒', 60),
    loop = u.toggle('循环', true),
    unlimited = u.toggle('持续播放'),
    include = u.toggle('附带源工程', false);
  const author = u.input('作者'),
    version = u.input('作品版本', '1.0'),
    license = u.input('许可说明');
  const output = new Image();
  output.height = 180;
  u.add(output);
  const report = u.label('仅校验本次生成的 HYA。比较第 0、1、2 帧，标出通道误差大于 2 的像素。');
  const run = async (share: boolean) => {
    const snapshot = u.app.snapshot(),
      metadata = { author: author.text ?? '', version: version.text ?? '', license: license.text ?? '' };
    const options = hyaExportOptions({
      width: number(width, 1, 2048),
      height: number(height, 1, 2048),
      duration: unlimited.checked ? 60 : number(seconds, 1, 3600),
      loop: loop.checked,
      unlimited: unlimited.checked,
    });
    const manifest = await u.p.manifest(snapshot);
    const asset = createHyaAsset(snapshot, manifest, options, include.checked, metadata);
    const doc = parseAnimation(asset.bytes.slice().buffer, createAnimationShaderParseOptions());
    const checks: ReturnType<typeof compareFrames>[] = [];
    const archive = new FrameArchive();
    const source = JSON.stringify(snapshot.passes.map((p) => p.code).concat(snapshot.common));
    const unsupported = source.match(/\bi(?:Gesture|Orientation|Accelerometer|AudioBands)\b/g) ?? [];
    const warnings = unsupported.length ? ['HYA 播放器缺少输入 ' + [...new Set(unsupported)].join(', ')] : [];
    u.assert();
    await u.r.isolated(snapshot, async (r) => {
      const player = new AnimationShaderEffect(
        doc.nodes[0]!.components![0] as AnimationShaderEffectComponent,
        doc.resources.filter((v) => v.type === 'image'),
        {
          device: r.engine.device,
          loadTexture: (_, faces) => r.uploadImages(faces.map((f) => f.uri)),
        },
      );
      try {
        await player.ready;
        player.reset();
        r.setExportSize(options);
        for (let i = 0; i < 3; i++) {
          u.assert();
          r.renderExportFrame(i, 60);
          player.apply(i / 60);
          const frame = await r.readTexture(player.texture!),
            ref = await r.readImage();
          checks.push(compareFrames(ref.pixels, frame.pixels));
          if (!i) {
            output.imageSource = previewSource(r, frame);
            if (share) {
              const cv = rasterizer(u, frame.width, frame.height);
              try {
                cv.draw(frame);
                archive.add('cover.png', cv.png());
              } finally {
                cv.dispose();
              }
            }
          }
        }
      } finally {
        player.destroy();
      }
    });
    report.text = warnings
      .concat(checks.map((c, i) => '帧 ' + i + ' · 差异 ' + c.changedPercent.toFixed(3) + '% · 最大误差 ' + c.max))
      .join('\n');
    if (share) {
      archive.add(asset.filename, asset.bytes);
      archive.add(
        'report.json',
        json({ metadata, options, checks, warnings, bytes: asset.bytes.length, sourceIncluded: include.checked }),
      );
      archive.add('controls.json', json(snapshot.parameters ?? []));
      const file = path.join(knownFolders.temp().path, 'HYA-' + Date.now() + '.zip');
      u.assert();
      writeBytes(file, archive.finish());
      await shareFile(file);
    }
  };
  u.button('运行播放器并对比', () => run(false));
  u.button('生成并分享交付包', () => run(true));
}
export type Job = {
  id: string;
  name: string;
  kind: 'MP4' | 'PNG' | '图集';
  spec: ReturnType<typeof exportSpec>;
  start: number;
  state: string;
  file?: string;
};
const key = 'jobs';
const running = new Set<string>();
export function queue(u: StudioUI) {
  const db = u.p.projects.exports;
  let cancel = false,
    closed = false;
  const stop = () => (cancel = true);
  Application.on(Application.suspendEvent, stop);
  u.leave(() => {
    closed = cancel = true;
    Application.off(Application.suspendEvent, stop);
  });
  const kind = u.select('导出格式', ['图集', 'PNG', 'MP4'] as const, '图集'),
    shape = u.select('尺寸', ['square', 'landscape', 'portrait'] as const, 'square');
  const start = u.input('起点 · 秒', 0),
    seconds = u.input('长度 · 1–10 秒', 1),
    fps = u.select('FPS', ['15', '30'], '15');
  const replay = u.toggle('包含当前交互回放', u.s.replay);
  const spec = () => exportSpec(shape(), number(seconds, 1, 10), Number(fps()));
  const plan = () => exportPlan(u.app.state.project.passes, spec(), number(start, 0, 3600), u.r.bufferFormat);
  u.button('估算资源', () => {
    const p = plan();
    u.note(
      '渲染目标约 ' +
        p.targetMiB +
        ' MiB · 起点需渲染 ' +
        p.replay +
        ' 帧' +
        (p.warn ? ' · 建议减小尺寸或缩短预热' : ''),
    );
  });
  const list = () => db.run(async (tx) => ((await tx.get(key)) as Job[] | undefined) ?? []);
  const update = async (job: Job) =>
    db.run(async (tx) => {
      const jobs = ((await tx.get(key)) as Job[] | undefined) ?? [];
      await tx.set(
        key,
        jobs.map((j) => (j.id === job.id ? job : j)),
      );
    });
  u.button('将快照加入队列', async () => {
    const doc = u.app.snapshot(),
      id = crypto.randomUUID(),
      p = plan();
    if (doc.passes.some((p) => p.enabled && p.channels.some((c) => c.kind === 'camera' || c.kind === 'video')))
      throw Error('相机和视频输入请使用系统录屏');
    if (p.replay > 3600) throw Error('反馈预热超过 3600 帧，请提前起点');
    const job: Job = { id, name: doc.name, kind: kind(), spec: spec(), start: p.timing.startFrame, state: '等待' };
    const input = replay.checked ? u.s.snapshot() : undefined;
    await db.run(async (tx) => {
      const jobs = ((await tx.get(key)) as Job[] | undefined) ?? [];
      if (jobs.length >= 16) throw Error('请先清理已完成任务');
      await tx.set(key, [...jobs, job]);
      await tx.set('snapshot:' + id, { doc, saved: input?.saved });
      if (input?.track) await tx.set('binary:' + id, input.track);
    });
    u.show(queue);
  });
  const run = async (job: Job) => {
    cancel = false;
    running.add(job.id);
    const { id, spec, kind } = job;
    const file = path.join(knownFolders.documents().path, 'ShaderLab-' + id + (kind === 'MP4' ? '.mp4' : '.zip'));
    const check = () => {
      if (cancel || closed) throw Error('已取消');
      u.assert();
    };
    try {
      const { doc, saved, track } = await db.run(async (tx) => ({
        ...((await tx.get('snapshot:' + id)) as { doc: ShaderProject; saved?: unknown }),
        track: await tx.get('binary:' + id),
      }));
      if (!doc) throw Error('工程快照缺失');
      check();
      await u.r.isolated(doc, async (r) => {
        const s = (r.studio = new NativeStudio(doc.id, () => {}));
        if (saved) {
          s.restore({ saved, track });
          s.replay = true;
        }
        r.setExportSize(spec);
        const feedback = exportPlan(doc.passes, spec, job.start / spec.fps, r.bufferFormat).replay > 1;
        if (feedback)
          for (let i = 0; i < job.start; i++) {
            check();
            r.renderExportFrame(i, spec.fps);
            if (i % 10 === 0) {
              u.note('预热 ' + i + ' / ' + job.start);
              await new Promise((ok) => setTimeout(ok, 0));
            }
          }
        const read = async (i: number) => {
          check();
          r.renderExportFrame(job.start + i, spec.fps);
          const pixels = await r.readImage();
          u.note(job.name + ' · ' + (i + 1) + ' / ' + spec.frames);
          await new Promise((ok) => setTimeout(ok, 0));
          check();
          return pixels;
        };
        if (kind === 'MP4')
          return encodeVideo(
            file,
            spec,
            async (i) => (await read(i)).pixels,
            () => cancel || closed,
          );
        const archive = new FrameArchive(),
          sheet = kind === '图集' ? atlas(spec.width, spec.height, spec.frames) : undefined;
        const cv = rasterizer(u, sheet?.width ?? spec.width, sheet?.height ?? spec.height);
        try {
          for (let i = 0; i < spec.frames; i++) {
            const frame = sheet?.frames[i];
            cv.draw(await read(i), frame?.x, frame?.y);
            if (!sheet || (i + 1) % sheet.capacity === 0 || i === spec.frames - 1) {
              archive.add((frame ? 'atlas-' + frame.sheet : 'frame-' + String(i).padStart(4, '0')) + '.png', cv.png());
              cv.clear();
            }
          }
          archive.add('manifest.json', json({ spec, startFrame: job.start, origin: 'top-left', sheet }));
          writeBytes(file, archive.finish());
        } finally {
          cv.dispose();
        }
      });
      check();
      job.state = '完成';
      job.file = file;
    } catch (e) {
      job.state = String(e);
      if (File.exists(file))
        await File.fromPath(file)
          .remove()
          .catch(() => {});
    } finally {
      running.delete(id);
      await update(job);
    }
  };
  u.button('依次执行等待任务', async () => {
    for (const j of await list()) {
      if (j.state === '等待' && !running.has(j.id)) await run(j);
      if (cancel || closed) break;
    }
    if (!closed) u.show(queue);
  });
  u.button('取消执行', stop, true);
  void list()
    .then((jobs) => {
      if (closed) return;
      for (const j of jobs) {
        u.label(j.name + ' · ' + j.kind + ' · ' + j.spec.frames + ' 帧 · ' + j.state, 'section');
        if (j.file && File.exists(j.file)) u.button('分享结果', () => shareFile(j.file!));
        else
          u.button('执行 / 重试', async () => {
            if (!running.has(j.id)) await run(j);
            if (!closed) u.show(queue);
          });
        u.button('移除任务和结果', async () => {
          if (running.has(j.id)) return;
          await db.run(async (tx) => {
            await tx.set(
              key,
              (((await tx.get(key)) as Job[] | undefined) ?? []).filter((v) => v.id !== j.id),
            );
            await tx.remove('snapshot:' + j.id);
            await tx.remove('binary:' + j.id);
          });
          if (j.file && File.exists(j.file)) await File.fromPath(j.file).remove();
          u.show(queue);
        });
      }
    })
    .catch((e) => u.note(String(e)));
}
