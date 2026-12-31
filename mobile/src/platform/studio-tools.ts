import {spatialMode,withSpatialMode} from '../../../web/src/spatialShader.js';
import {passOf} from '../project';
import {languageOf} from '../../../web/src/sourceLanguage.js';
import {loadModel} from './import-model';
import { duplicateProject } from '../../../shared/dist/domain/library.js';
import { StackLayout, ApplicationSettings, getFileAccess, File, Dialogs } from '@nativescript/core';
import {modelBaseColor} from '../../../web/src/glb.js';
import {transferPath,releaseTransfer} from './temporary';
import { pickFile, dataUrl, writeBytes } from '../files';
import { inspectProject, compactAssets, references, urls } from '../../../web/src/projectAnalysis.js';
import { withControl } from '../../../shared/dist/domain/parameters.js';
import { StudioUI, number, type StudioPorts } from './studio-ui';
import { delivery, queue } from './delivery';
import { inputs } from './inputs';
import { device } from './device';
import { modules, debuggerPanel, texturePanel } from './studio-debug';
import { timeline, recordings } from './timeline';
import { defaults } from '../studio';
export function openStudio(p: StudioPorts, exports: boolean | 'timeline' | 'debug' = false) {
  const ui = new StudioUI(p, home);
  if (exports) ui.show(exports === 'debug' ? debuggerPanel : exports === 'timeline' ? timeline : queue);
  return ui;
}
function home(u: StudioUI) {
  const tools: [string, string, () => unknown][] = [
    ['创作', '场景、UV 与手势', () => u.show(scene)],
    ['创作', '复合参数与驱动', () => u.show(controls)],
    ['创作', '音频、传感器与触控', () => u.show(inputs)],
    ['创作', 'WGSL 模块库', () => u.show(modules)],
    ['动画', '时间轴与动画片段', () => u.show(timeline)],
    ['动画', '交互录制与回放', () => u.show(recordings)],
    ['调试', '变量监视、单帧与色彩', () => u.show(debuggerPanel)],
    ['调试', '纹理检查', () => u.show(texturePanel)],
    [
      '工程',
      '另存为副本（含附件）',
      async () => {
        u.r.syncView();
        const copy = duplicateProject(u.app.snapshot(), crypto.randomUUID(), new Date().toISOString());
        await u.p.projects.archive.saveChecked(copy, null, undefined, undefined, false, u.s.snapshot());
        u.note('已保存副本 · ' + copy.name);
      },
    ],
    [
      '工程',
      '版本历史与选择性恢复',
      async () => {
        await u.close();
        await u.p.history();
      },
    ],
    ['工程', '工程健康检查', () => u.show(health)],
    ['工程', '工程资源', () => u.show(resources)],
    ['交付', 'HYA 验证与交付', () => u.show(delivery)],
    ['交付', '导出队列与图集', () => u.show(queue)],
    ['设备', '局域网联调', () => u.show(device)],
  ];
  const read = (key: string): string[] =>
    ApplicationSettings.getString('studio.' + key, '')!
      .split('|')
      .filter(Boolean);
  const write = (key: string, names: string[]) => ApplicationSettings.setString('studio.' + key, names.join('|'));
  const pins = read('pins'),
    history = read('recent');
  const query = u.input('搜索工具');
  const matches = new StackLayout();
  u.add(matches);
  query.on('textChange', () => {
    matches.removeChildren();
    const key = query.text?.trim().toLowerCase();
    if (!key) return;
    for (const [group, name, run] of tools)
      if ((group + name).toLowerCase().includes(key)) {
        const b = u.button(name, run);
        (b.parent as import('@nativescript/core').StackLayout).removeChild(b);
        matches.addChild(b);
      }
  });
  const draw = (item: (typeof tools)[number]) => {
    const [, name, run] = item;
    const btn = u.button(name, () => {
      write('recent', [name, ...history.filter((n) => n !== name)].slice(0, 3));
      return run();
    });
    btn.accessibilityHint = '长按切换收藏';
    btn.on('longPress', () => {
      write('pins', pins.includes(name) ? pins.filter((n) => n !== name) : [name, ...pins]);
      u.show(home);
    });
  };
  u.label(u.app.state.project.name, 'section');
  u.label('长按工具可收藏或取消收藏');
  for (const [title, items] of [
    ['收藏', pins],
    ['最近使用', history.filter((n) => !pins.includes(n))],
  ] as const) {
    if (items.length) u.label(title, 'section');
    for (const name of items) {
      const entry = tools.find((t) => t[1] === name);
      if (entry) draw(entry);
    }
  }
  for (const group of new Set(tools.map((t) => t[0]))) {
    u.label(group, 'section');
    tools.filter((t) => t[0] === group).forEach(draw);
  }
}
function scene(u: StudioUI) {
  const s = u.s;
  u.r.syncView();
  const project=u.app.state.project;
  if(languageOf(project,'image')==='wgsl'){
    const mode=u.select('Image 着色模式',['image','surface','volume'] as const,spatialMode(passOf(project as import('../project').ShaderProject,'image').code)??'image');
    u.button('应用着色模式',async()=>{
      await u.change(d=>{
        const pass=passOf(d,'image');
        pass.code=withSpatialMode(pass.code,mode());
        if(mode()!=='image')d.preview.mode='scene';
      });
    });
  }
  u.label('轻点模型触发 iMouse，长按后拖动沿表面绘制，直接拖动旋转视角。');
  u.label(
    'iGesture.xyz · 双指缩放、旋转弧度、触压。iGyro.xyz · 角速度 rad/s。iPencil.xy · Apple Pencil 压力与偏离垂直方向的弧度，仅实时预览',
  );
  const info = u.label('');
  const tick = () => {
    const f = s.last;
    if (f)
      info.text =
        'iGesture  ' +
        f.gesture.map((v) => v.toFixed(3)).join('  ') +
        '\niGyro  ' +
        f.gyro.map((v) => v.toFixed(3)).join('  ');
  };
  tick();
  const timer = setInterval(tick, 250);
  u.leave(() => clearInterval(timer));
  const change = async (edit: () => void) => {
    u.assert();
    const old = { useModel:s.useModel,model: s.model, sky: s.sky, uv: s.uv, camera: s.camera, intensity: s.intensity };
    try {
      edit();
      u.r.applyStudio();
    } catch (e) {
      Object.assign(s, old);
      u.r.applyStudio();
      throw e;
    }
    if (u.app.state.project.preview.mode !== 'scene') {
      const mesh = u.app.state.project.preview.mesh;
      u.app.dispatch({ type: 'preview.mode', mode: 'scene', mesh });
      u.r.setMode('scene', mesh);
    }
    s.changed();
    u.show(scene);
  };
  if(s.model)u.button('底色贴图 → Image 通道 0',async()=>{
    const texture=s.model&&modelBaseColor(s.model);
    if(!texture)throw Error('模型没有内嵌底色贴图');
    const file=transferPath('base.'+texture.mime.slice(6));
    try{
      writeBytes(file,texture.bytes.slice());
      const dataUrl=u.p.imageDataUrl(file);
      const id=crypto.randomUUID();
      await u.change(d=>{
        d.assets.push({name:'Base Color',kind:'image',id,dataUrl});
        passOf(d,'image').channels[0]={kind:'image',assetId:id};
      });
    }finally{releaseTransfer(file)}
  });
  for (const [kind, label] of [
    ['model', 'OBJ / GLB / glTF 模型'],
    ['sky', 'HDR 环境光'],
  ] as const) {
    u.button('载入 ' + label, async () => {
      const f = await pickFile(kind==='model'?'model':'project');
      if (!f) return;
      try {
        const current=()=>!u.closed&&u.r.studio===s;
        if(!current())return;
        if(File.fromPath(f).size>64*1024*1024)throw Error('附件不能大于 64 MB');
        const buf=kind==='model'?await loadModel(f,current):await getFileAccess().readBufferAsync(f);
        if(current())await change(()=>{s[kind]=buf;if(kind==='model')s.useModel=true});
      }finally{if(kind==='model')releaseTransfer(f)}
    });
    if (s[kind])
      u.button('移除 ' + label + ' · ' + Math.ceil(s[kind]!.byteLength / 1024) + ' KB', () =>
        change(() => (s[kind] = undefined)),
      );
  }
  const intensity = u.input('HDR 强度', s.intensity),
    xyz = [
      u.input('相机距离', s.camera.radius),
      u.input('方位角', s.camera.theta),
      u.input('极角', s.camera.phi),
    ] as const;
  const fields = ['U 缩放', 'V 缩放', 'U 偏移', 'V 偏移', '旋转角度'].map((label, i) =>
    u.input(label, [s.uv.x, s.uv.y, s.uv.u, s.uv.v, s.uv.angle][i]),
  );
  const spatial=u.r.spatialOutput;
  const wire = u.toggle('线框', !spatial&&s.uv.wire);
  if(spatial){
    wire.isEnabled=false;
    u.label('空间着色仅支持三角面，切回 Image 后可使用线框。');
  }
  u.button('应用场景', () =>
    change(() => {
      const [x, y, a, b, angle] = fields.map((f) => number(f, -3600, 3600)) as [number, number, number, number, number];
      s.camera = { radius: number(xyz[0], 1.8, 12), theta: number(xyz[1]), phi: number(xyz[2], 0.01, 3.13) };
      s.uv = { x, y, u: a, v: b, angle, wire: spatial?s.uv.wire:wire.checked };
      s.intensity = number(intensity, 0, 20);
    }),
  );
  u.button('重置相机和 UV', () =>
    change(() => {
      s.uv = defaults();
      s.camera = { radius: 3.6, theta: 0.45, phi: 1.25 };
    }),
  );
  const gyro = u.input('模拟陀螺仪 x,y,z · 留空使用设备', s.simulator?.join(',') ?? '');
  u.button('更新模拟输入', () => {
    const v = gyro.text?.trim()?.split(',').map(Number);
    if (gyro.text?.trim() && (v?.length !== 3 || !v.every(Number.isFinite))) throw Error('需要三项数值');
    s.simulator = gyro.text?.trim() ? (v as [number, number, number]) : undefined;
    u.r.reset();
  });
}
function controls(u: StudioUI) {
  const type = u.select('类型', ['vec2', 'vec3', 'vec4', 'direction', 'angle', 'enum', 'gradient'] as const, 'vec2');
  const name = u.input('参数名称', 'Vector'),
    args = u.input('初值或枚举选项 · 逗号分隔，可留空');
  u.button('添加复合参数', async () => {
    await u.change(
      (d) =>
        (d.parameters = withControl(
          d.parameters ?? [],
          type(),
          name.text ?? '',
          args.text?.trim() ? args.text.split(',').map((v) => v.trim()) : [],
        )),
    );
    u.show(controls);
  });
  for (const p of u.app.state.project.parameters ?? []) {
    u.label(
      'iParams[' + p.slot + ']  ' + p.name + '  ' + (p.control?.labels?.join(' / ') ?? p.control?.type ?? p.kind),
      'section',
    );
    const group = u.input('分组', p.group ?? ''),
      condition = p.kind !== 'bool' ? u.input('依赖开关槽位 · 可留空', p.visibleIf?.slot ?? '') : undefined,
      when = condition && u.toggle('开关打开时可见', p.visibleIf?.value ?? true);
    const src = p.kind === 'float' ? u.input('驱动槽位 · 可留空', p.driver?.slot ?? '') : undefined,
      gain = src && u.input('增益', p.driver?.gain ?? 1),
      bias = src && u.input('偏移', p.driver?.bias ?? 0);
    const unit = src && u.input('单位', p.unit ?? ''),
      mapping = src && u.select('映射', ['linear', 'square', 'sqrt'] as const, p.mapping ?? 'linear');
    u.button('更新 ' + p.name, async () => {
      await u.change((d) => {
        const a = d.parameters!.find((a) => a.slot === p.slot)!;
        a.group = group.text ?? '';
        if (src?.text?.trim()) a.driver = { slot: number(src, 0, 7), gain: number(gain!), bias: number(bias!) };
        else delete a.driver;
        if (condition?.text?.trim()) a.visibleIf = { slot: number(condition, 0, 7), value: when!.checked };
        else delete a.visibleIf;
        if (unit) a.unit = unit.text ?? '';
        const m = mapping?.();
        if (m && m !== 'linear') a.mapping = m;
        else delete a.mapping;
      });
      u.note('已更新');
    });
  }
}
function health(u: StudioUI) {
  const result = inspectProject(u.app.snapshot());
  u.label(result.problems.join('\n') || '未发现明显问题', 'section');
  for (const page of result.pages) {
    u.label(page.id + ' · ' + page.channels.join('  '), 'section');
    for (const fn of page.functions)
      u.button(fn.detail, async () => {
        await u.close();
        u.p.jump(page.id, page.code.slice(0, fn.at).split('\n').length);
      });
  }
}
function resources(u: StudioUI) {
  const doc = u.app.snapshot();
  const update = async (fn: Parameters<StudioUI['change']>[0]) => {
    await u.change(fn);
    u.show(resources);
  };
  const upload = async (kind: 'video' | 'image', id?: string) => {
    const file = await pickFile(kind);
    if (!file) return;
    const data = kind === 'image' ? u.p.imageDataUrl(file) : dataUrl(file, 'video/mp4');
    await update((d) => {
      const asset = { kind, id: id ?? crypto.randomUUID(), name: File.fromPath(file).name, dataUrl: data };
      if (id) d.assets[d.assets.findIndex((a) => a.id === id)] = asset;
      else d.assets.push(asset);
    });
  };
  u.button('导入图片', () => upload('image'));
  u.button('导入视频', () => upload('video'));
  u.button('合并重复资源', () => update((d) => compactAssets(d, true)));
  const count = doc.assets.filter((a) => !references(doc, a.id).length).length;
  if (count)
    u.button('清理未使用资源 · ' + count, async () => {
      if (await Dialogs.confirm('确认清理 ' + count + ' 项未使用资源？')) await update((d) => compactAssets(d, false));
    });
  for (const a of doc.assets) {
    const refs = references(doc, a.id);
    u.label(
      (a.kind ?? 'image') +
        ' · ' +
        Math.ceil(urls(a).reduce((v, s) => v + s.length * 0.75, 0) / 1024) +
        ' KB\n' +
        (refs.join('\n') || '未使用'),
    );
    const name = u.input('素材名称', a.name);
    u.button('重命名', () => update((d) => (d.assets.find((b) => b.id === a.id)!.name = name.text ?? '')));
    if (a.kind !== 'cubemap') u.button('替换所有引用', () => upload(a.kind === 'video' ? 'video' : 'image', a.id));
  }
  u.button('从其他作品复用', async () => {
    for (const work of (await u.p.projects.listSummaries()).works
      .map((w) => w.project)
      .filter((w) => w.id !== doc.id)) {
      u.button(work.name, async () => {
        const source = await u.p.projects.loadWork(work.id);
        for (const a of source?.project.assets ?? [])
          u.button('导入 ' + a.name, () => update((d) => d.assets.push({ ...a, id: crypto.randomUUID() })));
      });
    }
  });
}
