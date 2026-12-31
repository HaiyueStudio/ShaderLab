import {options,settings as choices,sliders,labels,cameras,type Options} from './sceneStyle.js';
import {describeModel} from './preparedModel.js';
import {modelBaseColor} from './glb.js';
import {uploadImage} from './textureUpload.js';
import {passOf} from './model.js';
import {loadModelFiles} from './modelLoader.js';
import { dock } from './controlWidgets.js';
import { action, input, productDialog, select, type ProductPorts } from './toolDialog.js';
import { localizeText as L } from '../../shared/dist/views/i18n.js';
import { extraMesh, readMesh, defaults, type Transform } from './meshTools.js';

export function materialPanel(p: ProductPorts) {
  const r = p.runtime();
  if (!r) throw Error(L('请先运行作品', 'Run first'));
  const view = productDialog(L('画面与材质', 'Canvas & material'));
  view.root.id = 'material-panel';
  dock(view.root, p);
  const owner = p.app.state.session;
  const changed = () => {
    if (owner === p.app.state.session) r.sceneEdited();
  };
  view.body.addEventListener('change', (event) => {
    if ((event.target as HTMLInputElement).type !== 'file') changed();
  });
  const show = () => {
    if (p.app.state.project.preview.mode !== 'scene')
      p.app.dispatch({ type: 'preview.mode', mode: 'scene', mesh: p.app.state.project.preview.mesh });
    if (r.status().mode !== 'scene') r.setMode('scene');
  };
  const checker = input(L('透明棋盘格', 'Alpha checkerboard'), '', 'checkbox');
  checker.field.checked = r.checker;
  checker.field.onchange = () => (r.checker = checker.field.checked);
  const shape = select(
    L('模型', 'Model'),
    ['sphere', 'box', 'torus', 'plane', 'cylinder', 'capsule', 'GLB', 'compare'],
    r.shape,
  );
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
  const upload = input('OBJ / GLB / glTF / STL / PLY / ZIP', '', 'file');
  upload.field.accept = '.glb,.gltf,.obj,.mtl,.stl,.ply,.zip,.bin,.png,.jpg,.jpeg,.webp';upload.field.multiple=true;
  upload.row.hidden = shape.field.value !== 'GLB';
  const summary=document.createElement('p');summary.style.whiteSpace='pre-line';
  const info=()=>{summary.textContent=r.modelData?describeModel(r.modelData):''};info();
  const slot=select('glTF · 贴图',['baseColorTexture','normalTexture','metallicRoughnessTexture','emissiveTexture','occlusionTexture'],'baseColorTexture');
  const baseColor=action(L('使用贴图 → Image 通道 0','Use texture → Image channel 0'),async()=>{
    const data=r.modelData,texture=data&&modelBaseColor(data,r.options.material,slot.field.value);
    if(!texture)throw Error(L('当前材质没有所选贴图','Selected texture is missing from this material'));
    const asset=await uploadImage(slot.field.value,texture.mime,texture.bytes);
    if(!view.root.open||owner!==p.app.state.session||r.modelData!==data||p.runtime()!==r)return;
    p.flush();
    p.app.change(d=>{
      d.assets.push(asset);
      passOf(d,'image').channels[0]={kind:'image',assetId:asset.id};
    });
    await p.compile();
  });
  const removeModel=action(L('移除自定义模型','Remove custom model'),()=>{
    if(owner!==p.app.state.session||p.runtime()!==r||!r.modelData)return;
    ++request;
    if(r.shape==='GLB'){
      const mesh=p.app.state.project.preview.mesh;
      r.setMesh(mesh);
      shape.field.value=mesh;
    }
    r.modelData=undefined;info();
    removeModel.hidden=true;
    baseColor.hidden=upload.row.hidden=shape.field.value!=='GLB';
    changed();
  });
  removeModel.hidden=!r.modelData;
  baseColor.hidden=upload.row.hidden;
  let request=0;
  upload.field.onchange = async () => {
    const files=Array.from(upload.field.files??[]);
    if(!files.length)return;
    upload.field.value='';
    try {
      const seq=++request;
      const current=()=>seq===request&&view.root.open&&owner===p.app.state.session&&shape.field.value==='GLB'&&p.runtime()===r;
      const bytes=await loadModelFiles(files,current);
      if(!bytes||!current())return;
      const mesh=readMesh(bytes);
      show();
      r.replaceModel(bytes,mesh);
      for(const key of ['part','material'] as const)controls.get(key)!.value='-1';
      info();
      removeModel.hidden=false;
      changed();
    } catch (e) {
      view.error.textContent = String(e);
    }
  };
  shape.field.onchange = () => {
    ++request;
    const name = shape.field.value;
    baseColor.hidden=upload.row.hidden = name !== 'GLB';
    if (name === 'GLB') return;
    show();
    if (name === 'compare') return r.compareModels();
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
    upload.row,summary,slot.row,baseColor,removeModel,
    kind.row,
    rotate.row,
    action(L('重置相机', 'Reset camera'), () => {
      r.resetCamera();
      changed();
    }),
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
      r.applySky(buffer);
      changed();
      sky.field.value = 'HDR';
      env.field.value = '1';
      if (!kind.field.value.startsWith('PBR')) {
        kind.field.value = 'PBR Base';
        r.chooseOutput('PBR Base');
      }
    } catch (e) {
      view.error.textContent = String(e);
    }
  };
  const sky = select(
    L('环境贴图', 'Environment map'),
    ['None', 'Studio', 'Ice', 'Dusk', 'HDR'],
    typeof r.sky === 'string' ? r.sky : r.sky ? 'HDR' : 'None',
  );
  sky.field.onchange = () => {
    const preset = sky.field.value;
    if (preset === 'HDR') {
      hdr.field.click();
      return;
    }
    show();
    r.applySky(preset === 'None' ? undefined : preset);
    env.field.value = String(r.environment.intensity);
    if (r.sky && !kind.field.value.startsWith('PBR')) {
      kind.field.value = 'PBR Base';
      r.chooseOutput('PBR Base');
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
    if (key === 'wire') {
      field.field.disabled=r.spatialOutput;
      field.field.checked=!r.spatialOutput&&settings.wire;
      if(r.spatialOutput)field.row.append(L('空间着色请在网格检查中选择 Wire','For spatial shaders, choose Wire under Inspect'));
    }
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
        changed();
        view.root.close();
      }),
    );
  view.body.append(
    action(L('重置 UV', 'Reset UV'), () => {
      r.transform(defaults);
      changed();
      view.root.close();
    }),
    sky.row,
    hdr.row,
    env.row,
    action(L('移除 HDR', 'Remove HDR'), () => {
      r.applySky();
      changed();
      sky.field.value = 'None';
      env.field.value = '0';
    }),
    action(L('在本机记住相机与材质', 'Remember camera and material locally'), async () => {
      if (owner !== p.app.state.session || r.projectId !== p.app.state.project.id) throw Error('请先编译当前作品');
      await r.saveScene(p.app.state.project.id);
      view.error.textContent = L('已在本机保存设置与场景文件。', 'Scene settings and files saved locally.');
    }),
  );
  const { radius, theta, phi } = r.status().camera;
  const axes = ['Radius', 'Azimuth °', 'Polar °', 'FOV °'].map((name, i) => {
    const field = input(
      name,
      String(+[radius, (theta * 180) / Math.PI, (phi * 180) / Math.PI, r.fov][i]!.toFixed(3)),
      'number',
    );
    field.field.step = 'any';
    field.field.onchange = () => {
      show();
      const [d, a, b, f] = axes.map((x) => x.field.valueAsNumber);
      r.setView(d!, (a! * Math.PI) / 180, (b! * Math.PI) / 180, f!);
    };
    view.body.append(field.row);
    return field;
  });
  const duration = input(L('相机往返周期（秒）', 'Camera loop (s)'), String(r.path?.duration ?? 6), 'number');
  let start = r.path?.start ?? r.viewpoint();
  view.body.append(
    duration.row,
    action(L('记录相机起点', 'Mark camera start'), () => {
      start = r.viewpoint();
      r.path = undefined;
      changed();
    }),
    action(L('以当前视角为终点并播放', 'Animate to this view'), () => {
      const period = duration.field.valueAsNumber;
      if (!Number.isFinite(period) || period < 0.1 || period > 3600) throw Error('0.1–3600 s');
      show();
      r.path = { start, end: r.viewpoint(), duration: period };
      changed();
      p.app.dispatch({ type: 'preview.play', value: true });
    }),
    action(L('停止相机动画', 'Stop camera animation'), () => {
      r.path = undefined;
      changed();
    }),
  );
  function section(name:string){
    const d=document.createElement('details'),head=document.createElement('summary');
    head.textContent=name;d.append(head);d.style.padding='10px 0';head.style.cursor='pointer';view.body.append(d);return d
  }
  const geo=section(L('模型变换与检查','Transform and inspect')),effects=section(L('空间着色与后期','Spatial effects'));
  if(!r.spatialOutput)geo.append(L('请切换到 Surface 或 Volume 使用网格检查与空间后期。','Switch to Surface or Volume for inspection and spatial effects.'));
  const controls=new Map<keyof Options,HTMLInputElement|HTMLSelectElement>();
  const assign=(next:Options)=>{
    const old=r.options;
    try{r.options=next;r.transform(r.uv)}catch(e){r.options=old;throw e}
    show();changed();
    for(const [key,field] of controls)field.value=(choices[key as keyof typeof choices] as readonly string[]|undefined)?.[next[key]]??String(next[key]);
  };
  for(const key of Object.keys({...choices,...sliders}) as (keyof Options)[]){
    const list:readonly string[]|undefined=choices[key as keyof typeof choices];
    const field=list?select(labels[key],list,list[r.options[key]]!):input(labels[key],String(r.options[key]),'number');
    const el=field.field;controls.set(key,el);
    if(el instanceof HTMLInputElement){
      const [,min,max]=sliders[key as keyof typeof sliders];el.min=String(min);el.max=String(max);el.step=key==='material'||key==='part'?'1':'any';
    }
    el.onchange=()=>{
      try{if(el.checkValidity())assign({...r.options,[key]:list?list.indexOf(el.value):Number(el.value)});else el.reportValidity()}
      catch(e){view.error.textContent=String(e)}
    };
    (['blend','tone','quality','bloom','threshold','spread','exposure','reflection','refraction','fresnel','shadow'].includes(key)?effects:geo).append(field.row)
  }
  geo.append(action(L('居中并适配','Fit model'),()=>{assign({...r.options,x:0,y:0,z:0,scale:1});r.resetCamera();changed()}),
  action(L('重置变换及后期','Reset model and effects'),()=>assign(options())));
  for(const [name,theta,phi] of cameras)geo.append(action(name,()=>{r.setView(r.viewpoint()[0]!,theta,phi,r.fov);changed()}));
  const shot = action(L('场景截图', 'Scene PNG'), async () => {
    show();
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    r.canvas.toBlob((blob) => {
      if (blob) p.download(blob, 'scene.png', blob.type);
    }, 'image/png');
  });
  let recorder: MediaRecorder | undefined;
  function stop() {
    if (recorder?.state === 'recording') recorder.stop();
    recorder?.stream.getTracks().forEach((t) => t.stop());
    recorder = undefined;
  }
  const title = L('录制场景', 'Record scene');
  const record = action(title, () => {
    if (recorder) {
      stop();
      record.textContent = title;
      return;
    }
    show();
    const stream = r.canvas.captureStream(30),
      chunks: Blob[] = [];
    try {
      const session = (recorder = new MediaRecorder(stream));
      let total = 0,
        failed = false;
      session.ondataavailable = (e) => {
        total += e.data.size;
        if (total <= 256 * 1024 ** 2) chunks.push(e.data);
        else {
          failed = true;
          if (recorder === session) stop();
          view.error.textContent = L('录制超过 256 MiB，请缩短时长。', 'Recording exceeds 256 MiB.');
        }
      };
      session.onerror = () => {
        failed = true;
        if (recorder === session) stop();
        view.error.textContent = L('录制失败。', 'Recording failed.');
      };
      session.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        if (recorder === session) recorder = undefined;
        if (!recorder) record.textContent = title;
        if (failed) return;
        const type = session.mimeType || 'video/webm';
        p.download(new Blob(chunks, { type }), type.includes('mp4') ? 'scene.mp4' : 'scene.webm', type);
      };
      session.start(1000);
      record.textContent = L('停止并下载', 'Stop & download');
    } catch (e) {
      stream.getTracks().forEach((t) => t.stop());
      recorder = undefined;
      throw e;
    }
  });
  view.root.addEventListener('close', stop, { once: true });
  view.body.append(shot, record);
}
