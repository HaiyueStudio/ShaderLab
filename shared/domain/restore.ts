import { passOf, COMMON_SOURCE_FIELDS, validateProject, type ShaderProject, type CodeId } from './model.js';
import { cloneValue } from './values.js';

export function restorePart(
  current: Readonly<ShaderProject>,
  saved: ShaderProject,
  id: CodeId,
  scope: 'timeline' | 'pass' | 'parameters' | 'channels' | 'scene',
) {
  const next = cloneValue(current) as ShaderProject;
  saved = cloneValue(saved);
  if(scope==='scene'){
    next.preview=saved.preview;
  } else if(scope==='timeline'){
    next.markers=saved.markers??[];
    for(const p of next.parameters??[]){
      const track=saved.parameters?.find(v=>v.slot===p.slot&&v.kind===p.kind);
      if(!track)continue;
      p.keys=track.keys??[];
      if(track.repeat)p.repeat=track.repeat;else delete p.repeat;
    }
  } else if (scope === 'parameters') {
    next.parameters = saved.parameters ?? [];
    next.parameterPresets = saved.parameterPresets ?? [];
  } else {
    if (scope === 'pass') {
      if (id === 'common') {
        for (const key of Object.values(COMMON_SOURCE_FIELDS)) {
          if (saved[key] === undefined) delete next[key];
          else next[key] = saved[key]!;
        }
      } else {
        const pass = passOf(next, id);
        if (id === 'sound') next.sound = saved.sound;
        else next.passes[next.passes.findIndex((p) => p.id === pass.id)] = saved.passes.find((p) => p.id === id)!;
      }
      next.editorLanguages = { ...next.editorLanguages };
      if (saved.editorLanguages?.[id]) next.editorLanguages[id] = saved.editorLanguages[id];
      else delete next.editorLanguages[id];
      next.tabs = [...new Set([...(next.tabs ?? []), id])];
    }
    if (id !== 'common') {
      const pass = passOf(next, id),
        original = passOf(saved, id);
      pass.channels = cloneValue(original.channels);
      if (id !== 'sound') {
        const target = next.passes.find((p) => p.id === id)!,
          sampling = saved.passes.find((p) => p.id === id)!.sampling;
        if (sampling) target.sampling = sampling;
        else delete target.sampling;
      }
      const remapped = new Map<string, string>();
      for (const channel of pass.channels) {
        if (!('assetId' in channel)) continue;
        const existing = remapped.get(channel.assetId);
        if (existing) {
          channel.assetId = existing;
          continue;
        }
        const asset = saved.assets.find((a) => a.id === channel.assetId)!;
        const same = next.assets.find((a) => a.id === asset.id);
        if (!same) next.assets.push(asset);
        else if (JSON.stringify(same) !== JSON.stringify(asset)) {
          let key = asset.id + '-restored',
            i = 1;
          while (next.assets.some((a) => a.id === key)) key = asset.id + '-' + i++;
          remapped.set(asset.id, key);
          channel.assetId = key;
          next.assets.push({ ...asset, id: key });
        }
      }
    }
  }
  next.updatedAt = new Date().toISOString();
  return validateProject(next);
}
