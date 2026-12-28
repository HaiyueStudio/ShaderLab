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
