export function atlas(width: number, height: number, frames: number) {
  const nx = Math.min(frames, Math.floor(4096 / width), Math.max(1, Math.ceil(Math.sqrt((frames * height) / width))));
  const ny = Math.min(Math.floor(4096 / height), Math.ceil(frames / nx), Math.floor(8388608 / (nx * width * height)));
  if (!Number.isInteger(frames) || frames < 1 || nx * ny < 1) throw Error('图集尺寸无效');
  const capacity = nx * ny;
  return {
    width: nx * width,
    height: ny * height,
    capacity,
    frames: Array.from({ length: frames }, (_, i) => ({
      sheet: Math.floor(i / capacity),
      x: (i % nx) * width,
      y: Math.floor((i % capacity) / nx) * height,
      width,
      height,
    })),
  };
}
export function compareFrames(a: Uint8Array, b: Uint8Array) {
  if (!a.length || a.length !== b.length || a.length % 4) throw Error('对比尺寸不一致');
  let max = 0,
    sum = 0,
    changed = 0;
  for (let i = 0; i < a.length; i += 4) {
    let peak = 0;
    for (let c = 0; c < 4; c++) {
      const delta = Math.abs(a[i + c]! - b[i + c]!);
      peak = Math.max(peak, delta);
      sum += delta;
    }
    max = Math.max(max, peak);
    if (peak > 2) changed++;
  }
  return { max, mean: sum / a.length, changedPercent: (changed * 400) / a.length };
}
export function deviceLink(link: string) {
  const match = /^(https?:\/\/(?:[\w.-]+|\[[\da-f:]+\])(?::\d{1,5})?)\/#device\/([a-f0-9]{48})$/i.exec(link.trim());
  if (!match) throw Error('请粘贴桌面端生成的完整设备链接');
  return { origin: match[1]!, token: match[2]! };
}

export const sizes = [
  '512×512',
  '1280×720',
  '720×1280',
  '1920×1080',
  '1080×1920',
  '1024×1024',
  '2048×2048',
  '自定义',
] as const;
export function movieSpec(width: number, height: number, seconds: number, fps: number, kind: string) {
  if (![width, height].every((n) => Number.isInteger(n) && n >= 2 && n <= 2048 && !(n % 2)))
    throw Error('宽高需为 2–2048 的偶数');
  if (![15, 24, 25, 30, 60].includes(fps) || !(seconds >= 1 && seconds <= 60)) throw Error('请检查帧率与时长');
  const frames = Math.round(seconds * fps);
  if (kind !== 'MP4' && frames > 300) throw Error('图集或序列帧最多 300 帧');
  return { width, height, frames, fps };
}
export function sampleFrames(text: string) {
  const list = text.split(/[,，]/).map((t) => (t.trim() ? Number(t) : NaN));
  if (list.length > 8 || list.some((n) => !Number.isInteger(n) || n < 0 || n > 600))
    throw Error('请输入 1–8 个帧号，范围 0–600');
  return [...new Set(list)].sort((a, b) => a - b);
}
