import { input, productElement as el } from './toolDialog.js';
export function audioEdit(file: HTMLInputElement) {
  const root = el('details'),
    wave = el('canvas'),
    label = el('output');
  const fields = ['裁入（秒）', '裁出（0 为末尾）', '起播偏移（秒）', '淡入（秒）', '淡出（秒）', '节拍 BPM'].map(
    (name, i) => input(name, i === 5 ? '120' : '0', 'number'),
  );
  const controls = fields.map((f) => f.field);
  wave.width = 640;
  wave.height = 100;
  wave.className = 'studio-chart';
  root.append(el('summary', '文件音轨 · 波形与节拍'), wave, label, ...fields.map((v) => v.row));
  let peaks: number[] = [],
    duration = 0;
  const draw = () => {
    const g = wave.getContext('2d')!;
    g.clearRect(0, 0, 640, 100);
    if (!duration) return;
    const [a, b, , , , bpm] = controls.map((v) => +v.value) as [number, number, number, number, number, number];
    peaks.forEach((n, i) => {
      const t = (i / 640) * duration;
      g.fillStyle = t >= a && (!b || t < b) ? '#56cfce' : '#435465';
      g.fillRect(i, 50 - n * 48, 1, n * 96);
    });
    g.fillStyle = '#edb54c';
    if (bpm > 0 && bpm <= 600)
      for (let x = 0; x < 640; x += Math.max(4, (640 * 60) / bpm / duration)) g.fillRect(x, 0, 1, 14);
  };
  root.oninput = draw;
  file.onchange = async () => {
    const f = file.files?.[0];
    duration = 0;
    draw();
    if (!f) return;
    root.open = true;
    try {
      if (f.size > 64 * 1024 ** 2) throw Error('Audio ≤ 64 MiB');
      const b = await new OfflineAudioContext(1, 1, 12000).decodeAudioData(await f.arrayBuffer());
      if (file.files?.[0] !== f) return;
      duration = b.duration;
      label.textContent = duration.toFixed(3) + ' s · 点击波形裁入，Shift 点击裁出';
      const data = b.getChannelData(0);
      peaks = Array(640).fill(0);
      for (let i = 0; i < data.length; i++) {
        const k = Math.floor((i * 640) / data.length);
        peaks[k] = Math.max(peaks[k]!, Math.abs(data[i]!));
      }
      draw();
    } catch (e) {
      label.textContent = String(e);
    }
  };
  wave.onclick = (e) => {
    controls[e.shiftKey ? 1 : 0]!.value = ((duration * e.offsetX) / wave.clientWidth).toFixed(3);
    draw();
  };
  function start(ctx: OfflineAudioContext, src: AudioBufferSourceNode, length: number) {
    const [a, b, delay, fade, tail] = controls.map((v) => v.valueAsNumber) as [number, number, number, number, number];
    const d = Math.min(length - delay, (b || src.buffer!.duration) - a, src.buffer!.duration - a);
    if (![a, b, delay, fade, tail].every((v) => Number.isFinite(v) && v >= 0) || !(d > 0))
      throw Error('请检查音频起止时间');
    const g = ctx.createGain();
    src.connect(g).connect(ctx.destination);
    const scale = Math.min(1, d / (fade + tail));
    if (fade) {
      g.gain.setValueAtTime(0, delay);
      g.gain.linearRampToValueAtTime(1, delay + fade * scale);
    }
    if (tail) {
      g.gain.setValueAtTime(1, delay + d - tail * scale);
      g.gain.linearRampToValueAtTime(0, delay + d);
    }
    src.start(delay, a, d);
  }
  return { root, controls, start };
}
