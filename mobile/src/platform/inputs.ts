import { getFileAccess, File } from '@nativescript/core';
import { pickFile } from '../files';
import { AudioInput, waveReader } from '../spectrum';
import { microphone } from '../microphone';
import type { StudioUI } from './studio-ui';
export function inputs(u: StudioUI) {
  const r = u.r;
  u.label('输入仅当前会话有效。录制会保存运动、触控、音量与节拍数据，不保存麦克风声音或完整频谱。');
  u.label(
    'iAudioBands · 低 / 中 / 高频，audioFFT(x) 与 audioWave(x) 的 x 为 0–1。iBeat 是低频起音强度，iBeatPhase 是估计节拍相位。',
  );
  const status = u.label('');
  const timer = setInterval(() => {
    const data = u.s.last?.signals;
    status.text =
      (r.audioInput?.source.stop ? '麦克风使用中' : r.audioInput ? 'WAV 分析中' : '音频关闭') +
      ' · RMS ' +
      (data?.[23] ?? 0).toFixed(2) +
      ' · 触点 ' +
      (data?.[11] ?? 0) +
      '\n姿态 ' +
      [4, 5, 6].map((i) => (data?.[i] ?? 0).toFixed(2)).join(' / ');
  }, 250);
  u.leave(() => clearInterval(timer));
  u.button('导入 WAV · 随时间循环分析', async () => {
    const file = await pickFile('project');
    if (!file) return;
    if (File.fromPath(file).size > 32 * 1024 * 1024) throw Error('WAV 最大 32 MiB');
    const source = waveReader(await getFileAccess().readBufferAsync(file));
    u.assert();
    r.stopAudio();
    r.audioInput = new AudioInput(source);
    r.invalidateInput();
  });
  u.button('开启麦克风 · 仅本机分析', async () => {
    r.stopAudio();
    if(!r.canListen())throw Error('请先显示并播放预览');
    const source = await microphone(() => !u.closed && r.canListen());
    try {
      u.assert();
      if (!r.canListen()) throw Error('请先显示并播放预览');
    } catch (e) {
      source.stop?.();
      throw e;
    }
    r.audioInput = new AudioInput(source);
    r.invalidateInput();
  });
  u.button('关闭音频输入', () => r.stopAudio());
  u.label('运动 · iAccelerometer (m/s²)、iGravity (g)、iOrientation (弧度)。传感器不可用时为零。');
  const toggle = u.toggle('允许读取运动传感器', r.motion);
  toggle.on('checkedChange', () => r.enableMotion(toggle.checked));
  u.label('响应速度');
  u.slider(0.02, 1, r.smoothing, (v) => (r.smoothing = v));
  u.button('以当前姿态校准', () => r.calibrate());
  u.button('清除校准与模拟', () => {
    r.resetMotion();
    r.simulation = undefined;
    r.invalidateInput();
  });
  u.label('模拟姿态 · 滑动后覆盖实测值');
  for (let i = 0; i < 3; i++)
    u.slider(-Math.PI, Math.PI, r.simulation?.[i] ?? 0, (v) => {
      (r.simulation ??= [0, 0, 0])[i] = v;
      r.invalidateInput();
    });
  u.label(
    'iTouches[0..3] 是归一化触点，原点左下。iTouchCount 是触点数。iPencil 是压力和倾角，iPencilAzimuth 是笔尖方位角。',
  );
}
