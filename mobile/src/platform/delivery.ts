import {warmDetail} from './model-job';
import {warmModel} from './import-model';
import { ApplicationSettings, Application, Image, path, knownFolders, File } from '@nativescript/core';
import { NativeCanvasTextures } from '@haiyue/native/engine';
import {
  parseAnimation,
  createAnimationShaderParseOptions,
  type AnimationShaderEffectComponent,
} from '@haiyue/animation-spec';
import { AnimationShaderEffect } from '../../../web/src/vendorHyaEffect.js';
import { createHyaAsset } from '../../../web/src/hyaPackage.js';
import { sceneModelBytes } from '../../../web/src/preparedModel.js';
import { exportPlan } from '../../../web/src/exportPlan.js';
import { hyaExportOptions } from '../../../shared/dist/domain/hyaExport.js';
import { utf8Bytes } from '../../../shared/dist/domain/engineExport.js';
import { FrameArchive } from '../../../shared/dist/domain/sharing.js';
import type { ShaderProject } from '../project';
import { NativeStudio } from '../studio';
import { atlas, compareFrames, sizes, movieSpec, sampleFrames } from '../delivery-plan';
import { number, previewSource, type StudioUI, type Pixels } from './studio-ui';
import { base64 } from './product-tools';
import { shareFile, writeBytes } from '../files';
import { encodeWave } from '../../../web/src/sound.js';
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
  const last = (k: string, v: string) => ApplicationSettings.getString('delivery.' + k, v)!;
  const width = u.input('宽', last('w', '512')),
    height = u.input('高', last('h', '512')),
    seconds = u.input('时长 · 秒', 60),
    loop = u.toggle('循环', true),
    unlimited = u.toggle('持续播放'),
    include = u.toggle('附带源工程', false);
  const author = u.input('作者'),
    version = u.input('作品版本', '1.0'),
    license = u.input('许可说明');
  const frames = u.input('验证帧号 · 60 FPS', last('frames', '0,1,2'));
  const batch = u.input('附加尺寸 · 逗号分隔，如 720x1280,1024x1024');
  const presets = u.toggle('同时生成工程内的全部参数预设');
  const output = new Image();
  output.height = 180;
  u.add(output);
  const report = u.label('仅校验本次生成的 HYA。按顺序渲染至最后一个采样帧，标出通道误差大于 2 的像素。');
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
    const samples = sampleFrames(frames.text ?? '');
    const variants = (batch.text ?? '')
      .split(/[,，]/)
      .filter((t) => t.trim())
      .map((t) => {
        const match = /^\s*(\d+)\s*[x×X]\s*(\d+)\s*$/.exec(t);
        if (!match) throw Error('附加尺寸格式错误');
        return hyaExportOptions({ ...options, width: +match[1]!, height: +match[2]! });
      });
    const alternatives = presets.checked ? (snapshot.parameterPresets ?? []) : [];
    if ((variants.length + 1) * (1 + alternatives.length) > 24) throw Error('单次最多生成 24 份素材');
    for (const [k, v] of Object.entries({ w: options.width, h: options.height, frames: samples.join(',') }))
      ApplicationSettings.setString('delivery.' + k, String(v));
    const asset = createHyaAsset(snapshot, manifest, options, include.checked, metadata);
    const doc = parseAnimation(asset.bytes.slice().buffer, createAnimationShaderParseOptions());
    const checks: ReturnType<typeof compareFrames>[] = [];
    const archive = new FrameArchive();
    const source = JSON.stringify(snapshot.passes.map((p) => p.code).concat(snapshot.common));
    const unsupported: string[] =
      source.match(
        /\bi(?:Gesture|Orientation|Accelerometer|AudioBands|Beat|BeatPhase|AudioLevel|Pencil|PencilAzimuth|Touches|Gravity|Audio)\b/g,
      ) ?? [];
    if (/\baudio(FFT|Wave)\b/.test(source)) unsupported.push('audioFFT/audioWave');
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
        for (let i = 0; i <= samples[samples.length - 1]!; i++) {
          u.assert();
          r.renderExportFrame(i, 60);
          player.apply(i / 60);
          if (!samples.includes(i)) {
            if (i % 8 === 0) {
              await r.engine.device.queue.onSubmittedWorkDone();
              await new Promise((resolve) => setTimeout(resolve, 0));
            }
            continue;
          }
          const frame = await r.readTexture(player.texture!),
            ref = await r.readImage();
          checks.push(compareFrames(ref.pixels, frame.pixels));
          if (i === samples[0]) {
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
    u.assert();
    report.text = ['主素材 ' + (asset.bytes.length / 1024).toFixed(1) + ' KiB']
      .concat(warnings)
      .concat(
        checks.map((c, i) => '帧 ' + samples[i] + ' · 差异 ' + c.changedPercent.toFixed(3) + '% · 最大误差 ' + c.max),
      )
      .join('\n');
    if (share) {
      archive.add(asset.filename, asset.bytes);
      const outputs = [];
      for (const [index, preset] of [undefined, ...alternatives].entries()) {
        const project = preset
          ? {
              ...snapshot,
              parameters: snapshot.parameters?.map((p) => ({ ...p, value: preset.values[String(p.slot)] ?? p.value })),
            }
          : snapshot;
        const config = preset ? await u.p.manifest(project) : manifest;
        for (const [j, size] of [options, ...variants].entries()) {
          if (!index && !j) continue;
          u.assert();
          const item = createHyaAsset(project, config, size, include.checked, metadata);
          const name = 'variant-' + index + '-' + j + '-' + item.filename;
          archive.add(name, item.bytes);
          outputs.push({ name, preset: preset?.name, options: size, bytes: item.bytes.length });
        }
      }
      archive.add(
        'report.json',
        json({
          metadata,
          options,
          samples,
          outputs,
          checks,
          warnings,
          bytes: asset.bytes.length,
          sourceIncluded: include.checked,
        }),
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
  scene?:boolean;
  transparent?:boolean;
  orbit?:boolean;
  name: string;
  kind: 'MP4' | 'PNG' | '图集';
  spec: ReturnType<typeof movieSpec>;
  start: number;
  sound?: boolean;
  state: string;
  file?: string;
};
const key = 'jobs';
let active: { id: string; cancel: boolean; progress: string } | undefined;
export function exportProgress() {
  return active?.progress;
}
export function queue(u: StudioUI) {
  const db = u.p.projects.exports,
    session = u.app.state.session;
  let closed = false;
  const stop = () => {
    if (active) active.cancel = true;
  };
  const kind = u.select('导出格式', ['图集', 'PNG', 'MP4'] as const, 'MP4'),
    shape = u.select('尺寸', sizes, '1280×720');
  const w = u.input('自定义宽', 1280),
    h = u.input('自定义高', 720);
  const start = u.input('起点 · 秒', 0),
    seconds = u.input('长度 · 1–60 秒', 1),
    fps = u.select('FPS', ['15', '24', '25', '30', '60'], '30');
  const audio = u.toggle('MP4 合成 Sound 音轨', !!u.app.state.project.sound.enabled);
  const replay = u.toggle('包含当前交互回放', u.s.replay);
  const sceneOutput=u.r.mode==='scene'&&!u.r.spatialOutput?u.toggle('队列导出 · 完整 3D 场景',true):undefined;
  const transparent=sceneOutput?u.toggle('透明背景 · PNG / 图集',false):undefined;
  const orbit=sceneOutput?u.toggle('导出相机环绕一周（覆盖镜头路径）',false):undefined;
  if(sceneOutput)u.label('队列按指定尺寸离屏渲染，支持起点和最长 60 秒。关闭完整场景只输出 Image。');
  const spec = () => {
    const [x, y] = shape() === '自定义' ? [number(w), number(h)] : shape().split('×').map(Number);
    return movieSpec(x!, y!, number(seconds, 1, 60), Number(fps()), kind());
  };
  u.label('PNG / 图集最多 300 帧、128 MiB。关闭面板后可继续，退出编辑器或进入后台会中止，返回后可重试。');
  const plan=()=>{
    const size=spec();
    const modelBytes=sceneModelBytes(u.s.useModel?u.s.model:undefined,u.s.view.options,u.app.state.project.passes,!!sceneOutput?.checked);
    const p=exportPlan(u.app.state.project.passes,size,number(start,0,3600),u.r.bufferFormat,true,true,u.s.view.options,modelBytes);
    const extra=sceneOutput?.checked?Math.ceil(size.width*size.height*(u.s.view.options.post?48:8)/1048576):0;
    return {...p,targetMiB:p.targetMiB+extra,warn:p.warn||p.targetMiB+extra>=512};
  };
  u.button('估算资源', () => {
    const p = plan();
    u.note(
      '渲染目标与模型约 ' +
        p.targetMiB +
        ' MiB · 起点需渲染 ' +
        p.replay +
        ' 帧' +
        (p.warn ? ' · 建议减小尺寸或缩短预热' : ''),
    );
  });
  if (u.r.mode === 'scene') {
    const rotate = u.toggle('场景录制 · 相机环绕一周', true);
    u.label('按当前预览画布尺寸录制场景，支持最长 10 秒。录制会重置反馈缓冲。');
    let abort = false;
    u.button('录制并分享 3D 场景 MP4', async () => {
      if (active || u.s.recording) throw Error('请先停止其他录制和导出');
      if(number(start,0,3600)!==0)throw Error('场景录制从第 0 秒开始，请将起点设为 0');
      if(audio.checked&&!u.app.state.project.sound.enabled)throw Error('请先启用 Sound，或取消音轨合成');
      const r = u.r,
        prev = r.status(),
        rate = Number(fps()),
        count = Math.round(number(seconds, 1, 10) * rate);
      const file = path.join(knownFolders.temp().path, crypto.randomUUID() + '.mp4');
      const cancelled = () => abort || closed || u.app.disposed || session !== u.app.state.session||u.r.studio!==u.s;
      const interrupt = () => {
        abort = true;
      };
      abort = false;
      Application.on(Application.suspendEvent, interrupt);
      r.syncView();
      const camera = { ...u.s.camera };
      r.setPlaying(false);
      try {
        const first = await r.capture();
        const width = first.width & ~1,
          height = first.height & ~1;
        if (width < 2 || height < 2 || Math.max(width, height) > 2048) throw Error('请将预览画布调整至 2048 以内');
        const pcm = audio.checked ? encodeWave(await r.sound(0, Math.round((count * 44100) / rate))) : undefined;
        await encodeVideo(
          file,
          { width, height, fps: rate, frames: count },
          async (i) => {
            if (cancelled()) throw Error('录制中止');
            r.orbitFrame(camera, rotate.checked ? i / count : 0);
            r.renderExportFrame(i, rate);
            const frame = await r.capture();
            if (frame.width !== first.width || frame.height !== first.height) throw Error('录制期间画布尺寸已改变');
            u.note('场景 ' + (i + 1) + ' / ' + count);
            if (frame.width === width && frame.height === height) return frame.pixels;
            const cropped = new Uint8Array(width * height * 4);
            for (let y = 0; y < height; y++)
              cropped.set(frame.pixels.subarray(y * frame.width * 4, (y * frame.width + width) * 4), y * width * 4);
            return cropped;
          },
          cancelled,
          pcm,
        );
        if (!cancelled()) await shareFile(file);
      } finally {
        Application.off(Application.suspendEvent, interrupt);
        if (!u.app.disposed && u.r.studio === u.s && session === u.app.state.session) {
          r.orbitFrame(camera, 0);
          r.seek(prev.time);
          r.setPlaying(prev.playing);
        }
        if (File.exists(file))
          await File.fromPath(file)
            .remove()
            .catch(() => {});
      }
    });
    u.button(
      '中止场景录制',
      () => {
        abort = true;
      },
      true,
    );
  }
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
    if (kind()==='MP4'&&audio.checked&&!doc.sound.enabled) throw Error('请先启用 Sound，或取消音轨合成');
    if (p.replay > 3600) throw Error('反馈预热超过 3600 帧，请提前起点');
    if (p.targetMiB > 512) throw Error('内存估算超过 512 MiB，请减小尺寸或简化模型');
    const job: Job = {
      id,
      sound: kind() === 'MP4' && audio.checked,
      name: doc.name,
      scene:!!sceneOutput?.checked,
      transparent:!!transparent?.checked&&kind()!=='MP4',
      orbit:!!orbit?.checked,
      kind: kind(),
      spec: spec(),
      start: p.timing.startFrame,
      state: '等待',
    };
    u.r.syncView();
    if(replay.checked)await u.s.flushHits();
    const input = u.s.snapshot();
    const recordInput=replay.checked, includeModel=u.s.useModel;
    await db.run(async (tx) => {
      const jobs = ((await tx.get(key)) as Job[] | undefined) ?? [];
      if (jobs.length >= 16) throw Error('请先清理已完成任务');
      await tx.set(key, [...jobs, job]);
      await tx.set('snapshot:' + id, { doc, saved: input.saved, recordInput });
      if(input.model&&includeModel)await tx.set('binary:model:'+id,input.model);
      if(input.sky)await tx.set('binary:sky:'+id,input.sky);
      if (recordInput&&input.track) await tx.set('binary:' + id, input.track);
    });
    u.show(queue);
  });
  const run = async (job: Job) => {
    if (active) throw Error('已有任务执行中');
    const task = (active = { id: job.id, cancel: false as boolean, progress: '准备 ' + job.name });
    const cancelTask = () => {
      task.cancel = true;
    };
    Application.on(Application.suspendEvent, cancelTask);
    const progress = (msg: string) => {
      task.progress = msg;
      if (!closed) u.note(msg);
    };
    const cancelled = () => task.cancel || u.app.disposed || session !== u.app.state.session || u.r.studio !== u.s;
    const { id, spec, kind } = job;
    const file = path.join(knownFolders.documents().path, 'ShaderLab-' + id + (kind === 'MP4' ? '.mp4' : '.zip'));
    const check = () => {
      if (cancelled()) throw Error('已中止，可重试');
    };
    try {
      const { doc, saved, track, model, sky, recordInput } = await db.run(async (tx) => ({
        ...((await tx.get('snapshot:' + id)) as { doc: ShaderProject; saved?: unknown;recordInput?:boolean }),
        track: await tx.get('binary:' + id),
        model: await tx.get('binary:model:' + id),
        sky:await tx.get('binary:sky:'+id),
      }));
      if (!doc) throw Error('工程快照缺失');
      check();
      await u.r.isolated(doc, async (r) => {
        const s = (r.studio = new NativeStudio(doc.id, () => {}));
        if (saved) {
          s.restore({saved,sky,model:await warmModel(model as ArrayBuffer|undefined,()=>!task.cancel)},'scene');
          s.restore({saved},'material');
          if(recordInput!==false){
            s.restore({saved,track},'input');
            s.replay=true;
          }
          if(job.scene&&job.orbit){s.view.path=undefined;s.view.spin=0}
          if(s.model&&s.view?.options.detail)await warmDetail(s.model,s.view.options.detail,()=>!task.cancel);
          r.applyStudio();
        }
        r.setExportSize(spec);
        const feedback = exportPlan(doc.passes, spec, job.start / spec.fps, r.bufferFormat,true).replay > 1;
        if (feedback)
          for (let i = 0; i < job.start; i++) {
            check();
            r.renderExportFrame(i, spec.fps);
            if (i % 10 === 0) {
              progress('预热 ' + i + ' / ' + job.start);
              await new Promise((ok) => setTimeout(ok, 0));
            }
          }
        const read = async (i: number) => {
          check();
          if(job.scene&&job.orbit)r.orbitFrame(s.camera,i/spec.frames);
          r.renderExportFrame(job.start + i, spec.fps);
          const pixels = job.scene?await r.readExportFrame(spec.fps,job.transparent):await r.readImage();
          progress(job.name + ' · ' + (i + 1) + ' / ' + spec.frames);
          await new Promise((ok) => setTimeout(ok, 0));
          check();
          return pixels;
        };
        if (kind === 'MP4') {
          const sound = job.sound
            ? await r.sound(Math.round((job.start * 44100) / spec.fps), Math.round((spec.frames * 44100) / spec.fps))
            : undefined;
          check();
          return encodeVideo(
            file,
            spec,
            async (i) => (await read(i)).pixels,
            cancelled,
            sound ? encodeWave(sound) : undefined,
          );
        }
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
      Application.off(Application.suspendEvent, cancelTask);
      try {
        await update(job);
      } finally {
        if (active === task) active = undefined;
      }
    }
    return !cancelled();
  };
  u.button('依次执行等待任务', async () => {
    if (active) throw Error('已有任务执行中');
    for (const j of await list()) {
      if (j.state === '等待' && !(await run(j))) break;
    }
    if (!closed) u.show(queue);
  });
  const live = u.label(exportProgress() ?? '当前空闲');
  const poll = setInterval(() => {
    live.text = exportProgress() ?? '当前空闲';
  }, 500);
  u.leave(() => {
    closed = true;
    clearInterval(poll);
  });
  u.button('刷新列表', () => u.show(queue));
  u.button('取消执行', stop, true);
  void list()
    .then((jobs) => {
      if (closed) return;
      for (const j of jobs) {
        u.label(
          j.name +
            ' · ' +
            j.kind +
            ' · ' +
            j.spec.width +
            '×' +
            j.spec.height +
            ' · ' +
            j.spec.fps +
            ' FPS · ' +
            j.spec.frames +
            ' 帧 · ' +
            j.state,
          'section',
        );
        if (j.file && File.exists(j.file)) u.button('分享结果', () => shareFile(j.file!));
        else
          u.button('执行 / 重试', async () => {
            if (!active) await run(j);
            if (!closed) u.show(queue);
          });
        u.button('移除任务和结果', async () => {
          if (active?.id === j.id) return;
          await db.run(async (tx) => {
            await tx.set(
              key,
              (((await tx.get(key)) as Job[] | undefined) ?? []).filter((v) => v.id !== j.id),
            );
            await tx.remove('snapshot:' + j.id);
            await tx.remove('binary:' + j.id);
            await tx.remove('binary:model:' + j.id);
            await tx.remove('binary:sky:'+j.id);
          });
          if (j.file && File.exists(j.file)) await File.fromPath(j.file).remove();
          u.show(queue);
        });
      }
    })
    .catch((e) => u.note(String(e)));
}
