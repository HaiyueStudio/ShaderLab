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
    ['Basic', 'UV Grid', 'PBR Base', 'PBR Normal', 'PBR Roughness', 'PBR Emissive'],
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
  );
}
