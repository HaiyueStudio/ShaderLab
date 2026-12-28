import { action, input, productDialog, productElement as el, type ProductPorts } from './toolDialog.js';
import { localizeText as L } from '../../shared/dist/views/i18n.js';
import { uploadImage, uploadVideo } from './textureUpload.js';
import { CUBE_FACES, validateProject, type ShaderProject, type TextureAsset } from './model.js';

const urls = (a: TextureAsset) => (a.kind === 'cubemap' ? CUBE_FACES.map((face) => a.faces[face]) : [a.dataUrl]);
export function references(project: Readonly<ShaderProject>, id: string) {
  return [...project.passes, project.sound].flatMap((pass) =>
    pass.channels.flatMap((c, i) => ('assetId' in c && c.assetId === id ? [pass.id + ' · iChannel' + i] : [])),
  );
}
export function compactAssets(project: ShaderProject, duplicates: boolean) {
  const kept: TextureAsset[] = [];
  for (const a of project.assets) {
    if (!duplicates && !references(project, a.id).length) continue;
    const match =
      duplicates &&
      kept.find((b) => (a.kind ?? 'image') === (b.kind ?? 'image') && urls(a).every((v, i) => v === urls(b)[i]));
    if (!match) kept.push(a);
    else
      for (const pass of [...project.passes, project.sound])
        for (const c of pass.channels) if ('assetId' in c && c.assetId === a.id) c.assetId = match.id;
  }
  project.assets = kept;
}
export function resources(p: ProductPorts) {
  p.flush();
  const owner = p.app.state.session,
    v = productDialog(L('工程资源', 'Project assets'));
  v.root.id = 'resource-panel';
  const edit = async (change: (project: ShaderProject) => void) => {
    if (owner !== p.app.state.session || !v.root.open) return;
    const next = p.app.snapshot();
    change(next);
    validateProject(next);
    const revision=p.app.state.revision;
    await p.store?.checkpoint(p.app.snapshot(),'draft-checkpoint',p.app.state.activePass);
    if(owner!==p.app.state.session||revision!==p.app.state.revision||!v.root.open)throw Error('工程已修改');
    p.app.change((doc) => {
      doc.assets = next.assets;
      doc.passes = next.passes;
      doc.sound = next.sound;
    });
    p.changed();
    draw();
    await p.compile();
  };
  function draw() {
    const project = p.app.state.project;
    const unused = project.assets.filter((a) => !references(project, a.id).length);
    const duplicates = p.app.snapshot();
    compactAssets(duplicates, true);
    const file = input(L('添加图片或视频', 'Add media'), '', 'file');
    file.field.accept = 'image/png,image/jpeg,image/webp,video/mp4,video/webm';
    const load = async (f: File) => {
      if (f.size > 24 * 1024 ** 2) throw Error('≤ 24 MiB');
      const bytes = new Uint8Array(await f.arrayBuffer());
      return (f.type.startsWith('video/') ? uploadVideo : uploadImage)(f.name, f.type, bytes);
    };
    v.body.replaceChildren(
      file.row,
      action(L('导入资源', 'Import'), async () => {
        const f = file.field.files?.[0];
        if (!f) return;
        const a = await load(f);
        await edit((doc) => doc.assets.push(a));
      }),
      action(L('合并重复项', 'Merge duplicates') + ' · ' + (project.assets.length - duplicates.assets.length), () =>
        edit((doc) => compactAssets(doc, true)),
      ),
      action(L('移除未引用资源', 'Remove unused') + ' · ' + unused.length, () => {
        if (unused.length && confirm(unused.map((a) => a.name).join('\n')))
          return edit((doc) => compactAssets(doc, false));
      }),
    );
    for (const a of project.assets) {
      const card = el('section', '', 'parameter-card'),
        sources = urls(a),
        refs = references(project, a.id);
      const label = el(
        'span',
        a.name + ' · ' + Math.ceil(sources.reduce((s, u) => s + u.length * 0.75, 0) / 1024) + ' KiB',
      );
      const preview = a.kind === 'video' ? el('video') : el('img');
      const size = el('small');
      const dimensions = (w: number, h: number) =>
        (size.textContent = w + '×' + h + ' · ' + ((w * h * sources.length) / 262144).toFixed(1) + ' MiB RGBA');
      if (preview instanceof HTMLVideoElement) {
        preview.controls = true;
        preview.preload = 'metadata';
        preview.onloadedmetadata = () => dimensions(preview.videoWidth, preview.videoHeight);
      } else preview.onload = () => dimensions(preview.naturalWidth, preview.naturalHeight);
      preview.src = sources[0]!;
      preview.style.cssText = 'max-width:100%;height:96px;object-fit:contain';
      card.append(label, preview, size, el('code', refs.join(' / ') || L('未引用', 'Unused')));
      if(a.kind!=='video')card.append(action('纹理调试',async()=> (await import('./colorPreview.js')).inspectTexture(sources)));
      const replace = async (asset: TextureAsset) => {
        await edit((doc) => {
          const index = doc.assets.findIndex((v) => v.id === a.id);
          if (index < 0) throw Error('Asset changed');
          doc.assets[index] = { ...asset, id: a.id };
        });
      };
      const pick = input(L('替换所有引用', 'Replace all uses'), '', 'file');
      pick.field.accept = a.kind === 'video' ? 'video/mp4,video/webm' : 'image/png,image/jpeg,image/webp';
      const face = el('select');
      if (a.kind === 'cubemap') {
        for (const f of CUBE_FACES) face.add(new Option(f, f));
        card.append(face);
      }
      card.append(
        pick.row,
        action(L('替换', 'Replace'), async () => {
          const f = pick.field.files?.[0];
          if (!f) return;
          const next = await load(f);
          if (a.kind === 'cubemap') return replace({ ...a, faces: { ...a.faces, [face.value]: next.dataUrl } });
          return replace(next);
        }),
      );
      if (preview instanceof HTMLImageElement && a.kind !== 'cubemap') {
        const cap = input(L('最大边长', 'Max edge'), '1024', 'number'),
          quality = input('WebP', '0.88', 'range');
        quality.field.min = '0.1';
        quality.field.max = '1';
        quality.field.step = '.01';
        quality.field.value = '.88';
        card.append(
          cap.row,
          quality.row,
          action(L('压缩并替换', 'Resize & replace'), async () => {
            const edge = +cap.field.value;
            if (!Number.isInteger(edge) || edge < 1 || edge > 4096) throw Error('1–4096');
            await preview.decode();
            const scale = Math.min(1, edge / Math.max(preview.naturalWidth, preview.naturalHeight));
            const canvas = el('canvas');
            canvas.width = Math.max(1, Math.round(preview.naturalWidth * scale));
            canvas.height = Math.max(1, Math.round(preview.naturalHeight * scale));
            canvas.getContext('2d')!.drawImage(preview, 0, 0, canvas.width, canvas.height);
            const uri = canvas.toDataURL('image/webp', +quality.field.value);
            if (
              confirm(
                a.name +
                  ' → ' +
                  canvas.width +
                  '×' +
                  canvas.height +
                  ' · ' +
                  Math.round((uri.length * 0.75) / 1024) +
                  ' KiB',
              )
            )
              await replace({ ...a, dataUrl: uri });
          }),
        );
      }
      v.body.append(card);
    }
    if(p.store){
      const results=el('div')
      v.body.append(action('浏览其他作品的素材与引用',async()=>{
        const {works}=await p.store!.listSummaries()
        results.replaceChildren()
        for(const {project:other} of works){
          if(other.id===project.id)continue
          const list=el('div')
          results.append(action(other.name,async()=>{
            const work=await p.store!.loadWork(other.id)
            if(!work)return
            list.replaceChildren()
            for(const asset of work.project.assets){
              list.append(el('p',asset.name+' · '+references(work.project,asset.id).join(', ')),action('复用副本',()=>edit(doc=>{
                doc.assets.push({...asset,id:crypto.randomUUID()})
              })))
              for(const target of project.assets.filter(a=>(a.kind??'image')===(asset.kind??'image'))){
                list.append(action('重新链接 '+target.name,()=>edit(doc=>{
                  if(confirm('替换该资源的所有通道引用？'))doc.assets=doc.assets.map(a=>a.id===target.id?{...asset,id:a.id}:a)
                })))
              }
            }
            if(!list.children.length)list.textContent='无文件素材'
          }),list)
        }
      }),results)
    }
    const audio = p.runtime()?.audio;
    if (audio) {
      const add = input(L('本次会话音频', 'Session audio'), '', 'file');
      add.field.accept = 'audio/*';
      add.field.multiple = true;
      add.field.onchange = () => {
        for (const f of Array.from(add.field.files ?? [])) audio.files.add(f);
        draw();
      };
      v.body.append(add.row);
      for (const f of audio.files)
        v.body.append(
          el('span', f.name + ' · ' + Math.ceil(f.size / 1024) + ' KiB'),
          action(L('播放', 'Play'), () => audio.start(f)),
          action(L('移除', 'Remove'), () => {
            audio.stop();
            audio.files.delete(f);
            draw();
          }),
        );
    }
  }
  draw();
}
