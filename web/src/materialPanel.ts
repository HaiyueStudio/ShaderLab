import { environmentMap } from './environment.js';
import { action, input, productDialog, select, type ProductPorts } from './toolDialog.js';
import { localizeText as L } from '../../shared/dist/views/i18n.js';
import { extraMesh, readMesh, defaults, type Transform } from './meshTools.js';

export function materialPanel(p: ProductPorts) {
  const r = p.runtime();
  if (!r) throw Error(L('请先运行作品', 'Run first'));
  const view = productDialog(L('画面与材质', 'Canvas & material'));
  view.root.id = 'material-panel';
  const show = () => {
    if (p.app.state.project.preview.mode !== 'scene')
      p.app.dispatch({ type: 'preview.mode', mode: 'scene', mesh: p.app.state.project.preview.mesh });
    if (r.status().mode !== 'scene') r.setMode('scene');
  };
  const checker = input(L('透明棋盘格', 'Alpha checkerboard'), '', 'checkbox');
  checker.field.checked = r.checker;
  checker.field.onchange = () => (r.checker = checker.field.checked);
  const shape = select(L('模型', 'Model'), ['sphere', 'box', 'torus', 'plane', 'cylinder', 'capsule', 'GLB'], r.shape);
  const kind = select(
    L('材质通道', 'Material output'),
    ['Basic', 'UV Grid', 'PBR Base', 'PBR Normal', 'PBR Roughness', 'PBR Emissive', 'PBR Multi'],
    r.output,
  );
  const rotate = input(L('自动旋转 °/s', 'Orbit °/s'), String(r.spin), 'number');
  rotate.field.onchange = () => {
    show();
    r.spin = rotate.field.valueAsNumber || 0;
  };
  const upload = input('GLB 2.0 · TEXCOORD_0', '', 'file');
  upload.field.accept = '.glb';
  upload.row.hidden = shape.field.value !== 'GLB';
  upload.field.onchange = async () => {
    const file = upload.field.files?.[0];
    if (!file) return;
    try {
      if (file.size > 32 * 1024 ** 2) throw Error('GLB ≤ 32 MiB');
      const mesh = readMesh(await file.arrayBuffer());
      if (!view.root.open) return;
      show();
      r.chooseMesh('GLB', mesh);
    } catch (e) {
      view.error.textContent = String(e);
    }
  };
  shape.field.onchange = () => {
    const name = shape.field.value;
    upload.row.hidden = name !== 'GLB';
    if (name === 'GLB') return;
    show();
    if (name === 'sphere' || name === 'box' || name === 'torus') {
      p.app.dispatch({ type: 'preview.mode', mode: 'scene', mesh: name });
      r.setMesh(name);
    } else r.chooseMesh(name, extraMesh(name));
  };
  kind.field.onchange = () => {
    show();
    r.chooseOutput(kind.field.value);
  };
  view.body.append(
    checker.row,
    shape.row,
    upload.row,
    kind.row,
    rotate.row,
    action(L('重置相机', 'Reset camera'), () => r.resetCamera()),
  );
  const maps = document.createElement('fieldset');
  maps.hidden = kind.field.value !== 'PBR Multi';
  kind.field.addEventListener('change', () => (maps.hidden = kind.field.value !== 'PBR Multi'));
  for (const slot of ['base', 'normal', 'roughness', 'emissive'] as const) {
    const field = select(
      slot,
      ['none', ...p.app.state.project.passes.filter((x) => x.enabled).map((x) => x.id)],
      r.maps[slot],
    );
    field.field.onchange = () => (r.maps[slot] = field.field.value);
    maps.append(field.row);
  }
  const color = input(L('主光颜色', 'Key light'), r.lightColor, 'color'),
    power = input(L('光强', 'Intensity'), String(r.keyLight.intensity), 'number');
  const direction = r.keyLight.direction.map((v, i) => input('Light ' + 'XYZ'[i], String(v), 'number'));
  const hdr = input('HDR · Radiance 2:1', '', 'file');
  hdr.field.accept = '.hdr';
  const env = input(L('环境光强度', 'Environment'), String(r.environment.intensity), 'range');
  env.field.min = '0';
  env.field.max = '5';
  env.field.step = '.05';
  env.field.value = String(r.environment.intensity);
  env.field.oninput = () => (r.environment.intensity = +env.field.value);
  hdr.field.onchange = async () => {
    const f = hdr.field.files?.[0];
    if (!f) return;
    try {
      if (f.size > 96 * 1024 ** 2) throw Error('HDR ≤ 96 MiB');
      const buffer = await f.arrayBuffer();
      if (!view.root.open) return;
      show();
      r.setEnvironment(environmentMap(r.engine.device, new Uint8Array(buffer)));
      env.field.value = '1';
      if (!kind.field.value.startsWith('PBR')) {
        kind.field.value = 'PBR Base';
        r.chooseOutput('PBR Base');
      }
    } catch (e) {
      view.error.textContent = String(e);
    }
  };
  view.body.append(maps);
  for (const field of [color, power, ...direction]) {
    field.field.step = '.1';
    field.field.oninput = () => {
      try {
        r.setLight(
          color.field.value,
          direction.map((v) => v.field.valueAsNumber) as [number, number, number],
          power.field.valueAsNumber,
        );
        view.error.textContent = '';
      } catch (e) {
        view.error.textContent = String(e);
      }
    };
    view.body.append(field.row);
  }
  const settings: Transform = { ...r.uv };
  for (const [key, name] of Object.entries({
    x: 'UV × X',
    y: 'UV × Y',
    u: 'Offset U',
    v: 'Offset V',
    angle: 'UV °',
    wire: L('线框', 'Wireframe'),
  })) {
    const field = input(name, String(settings[key as keyof Transform]), key === 'wire' ? 'checkbox' : 'number');
    field.field.step = key === 'angle' ? '1' : '0.1';
    if (key === 'wire') field.field.checked = settings.wire;
    field.field.onchange = () => {
      show();
      Object.assign(settings, { [key]: key === 'wire' ? field.field.checked : field.field.valueAsNumber || 0 });
      r.transform(settings);
    };
    view.body.append(field.row);
  }
  for (const key of ['x', 'y'] as const)
    view.body.append(
      action('Flip ' + key.toUpperCase(), () => {
        show();
        settings[key] *= -1;
        r.transform(settings);
        view.root.close();
      }),
    );
  view.body.append(
    action(L('重置 UV', 'Reset UV'), () => {
      r.transform(defaults);
      view.root.close();
    }),
    hdr.row,
    env.row,
    action(L('移除 HDR', 'Remove HDR'), () => {
      r.setEnvironment();
      env.field.value = '0';
    }),
    action(L('在本机记住相机与材质', 'Remember camera and material locally'), () => {
      r.saveScene(p.app.state.project.id);
      view.error.textContent = L(
        '已保存设置。GLB、HDR 文件仅当前会话有效。',
        'Saved locally. GLB and HDR files last for this session.',
      );
    }),
  );
}
