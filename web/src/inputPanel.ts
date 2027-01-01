import { recordingTools } from './recordingTools.js';
import { action, productDialog, input, productElement as el, type ProductPorts } from './toolDialog.js';
import { localizeText as L } from '../../shared/dist/views/i18n.js';

export function inputPanel(p: ProductPorts) {
  const r = p.runtime();
  if (!r) throw Error('Run first');
  const v = productDialog(L('交互与音频', 'Input & audio')),
    s = r.input,
    owner = p.app.state.session;
  v.root.id = 'input-lab';
  const sim = input(L('模拟鼠标与陀螺仪', 'Simulate mouse and gyro'), '', 'checkbox');
  sim.field.checked = s.sim;
  const pad = el('div', 'XY · iMouse', 'input-pad'),
    dot = el('i');
  pad.append(dot);
  const box = el('div', '', 'gyro-box'),
    cube = el('div', '', 'gyro-cube');
  const phone = el('div', '', 'gyro-phone');
  phone.ariaLabel = '虚拟手机 · 拖动调整姿态';
  phone.style.cssText =
    'width:54px;height:94px;border-radius:10px;border:3px solid #6cc7db;background:linear-gradient(135deg,#145879,#07142b);box-shadow:inset 0 0 0 2px #041223,3px 3px 0 #397e97;display:grid;place-items:center;color:#83fded';
  phone.textContent = '↑ Y';

  for (const axis of ['Z', 'X', 'Y', '−X', '−Y', '−Z']) cube.append(el('b', axis));
  const live = el('pre'),
    press = input(L('保持按下', 'Hold click'), '', 'checkbox');
  press.field.checked = s.mouse[2]! > 0;
  function refresh() {
    r!.invalidateInput();
    sim.field.checked = s.sim;
    dot.style.left = s.mouse[0]! * 100 + '%';
    dot.style.bottom = s.mouse[1]! * 100 + '%';
    phone.style.transform = cube.style.transform =
      'rotateX(' + s.spin[0] + 'rad) rotateY(' + s.spin[1] + 'rad) rotateZ(' + s.spin[2] + 'rad)';
  }
  const manual = () => {
    s.replay = false;
    s.sim = true;
    refresh();
  };
  sim.field.onchange = () => {
    s.sim = sim.field.checked;
    s.replay = false;
    s.keys.clear();
    refresh();
  };
  function point(e: PointerEvent) {
    const rect = pad.getBoundingClientRect();
    s.mouse[0] = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    s.mouse[1] = Math.max(0, Math.min(1, 1 - (e.clientY - rect.top) / rect.height));
    manual();
  }
  function click(down: boolean) {
    s.mouse[2] = down ? Math.max(0.0001, s.mouse[0]!) : -Math.abs(s.mouse[2]!);
    s.mouse[3] = down ? s.mouse[1]! : -Math.abs(s.mouse[3]!);
    manual();
  }
  press.field.onchange = () => click(press.field.checked);
  pad.onpointerdown = (e) => {
    pad.setPointerCapture(e.pointerId);
    point(e);
    click(true);
  };
  pad.onpointermove = (e) => {
    if (pad.hasPointerCapture(e.pointerId)) point(e);
  };
  pad.onlostpointercapture = () => {
    if (!press.field.checked) click(false);
  };
  const device = el('div', '', 'product-row');
  box.replaceChildren(cube);
  device.append(
    action('虚拟手机', () => box.replaceChildren(phone)),
    action('三轴立方体', () => box.replaceChildren(cube)),
  );
  v.body.append(sim.row, pad, press.row, device, box);
  const sliders = ['X', 'Y', 'Z', L('灵敏度', 'Sensitivity')].map((name, i) => {
    const f = input(name, String(i === 3 ? s.gain : s.spin[i]), 'range');
    f.field.min = i === 3 ? '0' : '-6.28';
    f.field.max = i === 3 ? '5' : '6.28';
    f.field.step = '.01';
    f.field.value = String(i === 3 ? s.gain : s.spin[i]);
    f.field.oninput = () => {
      if (i === 3) {
        s.gain = +f.field.value;
        refresh();
      } else {
        s.spin[i] = +f.field.value;
        manual();
      }
    };
    v.body.append(f.row);
    return f.field;
  });
  box.onpointerdown = (e) => box.setPointerCapture(e.pointerId);
  box.onpointermove = (e) => {
    if (box.hasPointerCapture(e.pointerId)) {
      sliders[0]!.value = String(s.spin[0] - e.movementY * 0.02);
      sliders[1]!.value = String(s.spin[1] + e.movementX * 0.02);
      s.spin[0] = +sliders[0]!.value;
      s.spin[1] = +sliders[1]!.value;
      manual();
    }
  };
  const key = input('Keyboard · 0–255', '32', 'number'),
    held = el('code');
  const label = () => (held.textContent = [...s.keys].join(' '));
  const toggle = (n: number) => {
    if (!Number.isInteger(n) || n < 0 || n > 255) return;
    if (!s.keys.delete(n)) s.keys.add(n);
    manual();
    label();
  };
  const buttons = el('div', '', 'product-row');
  for (const n of ['W', 'A', 'S', 'D', 'Space'])
    buttons.append(action(n, () => toggle(n === 'Space' ? 32 : n.charCodeAt(0))));
  v.body.append(
    live,
    key.row,
    action(L('切换按键', 'Toggle key'), () => toggle(+key.field.value)),
    buttons,
    held,
  );
  const takes = recordingTools(p, v.root, v.body);
  v.body.append(el('small', '拖动虚拟设备调整姿态 · iGesture.xyz 为缩放、旋转（弧度）与压力'));
  box.style.touchAction = 'none';
  cube.style.setProperty('border-radius', '12px');
  const play = async (replay: boolean, recording: boolean) => {
    if (replay && !s.track.length) throw Error('请先录制输入');
    if(s.recording)s.recording=false;
    if(replay||recording)await s.flushHits();
    if (recording && s.track.length) await takes.save();
    if (!v.root.open || owner !== p.app.state.session) return;
    if (recording) s.track = [];
    s.replay = replay;
    s.recording = recording;
    r.invalidateInput();
    r.reset();
    p.app.dispatch({ type: 'preview.play', value: true });
  };
  v.body.append(
    action(L('从零录制输入', 'Record from start'), () => play(false, true)),
    action(L('结束录制 / 回放', 'Stop recording / replay'), async () => {
      s.recording = s.replay = false;
      refresh();
      takes.refresh();
      await r.saveInput();
    }),
    action(L('清除录制', 'Clear capture'), async () => {
      if (s.track.length && !confirm('确认清除录制？')) return;
      s.recording = s.replay = false;
      s.track = [];
      delete s.hitError;
      refresh();
      takes.refresh();
      await r.saveInput();
    }),
    action(L('回放录制', 'Play capture'), () => play(true, false)),
    el(
      'p',
      L(
        '录制鼠标、按键和运动，最多 18000 帧。导出视频时可选用本次录制。',
        'Record up to 18,000 input frames for video export.',
      ),
    ),
    el('h3', L('音频输入', 'Audio source')),
  );
  if (r.gyro.needsPermission)
    v.body.append(
      action(L('启用运动感应', 'Enable motion'), async () => {
        if (!(await r.gyro.requestPermission())) throw Error('Motion access denied');
      }),
    );
  const file = input('MP3 / WAV', '', 'file');
  file.field.accept = 'audio/*';
  v.body.append(
    file.row,
    action(L('播放所选音频', 'Play file'), () => {
      if (!file.field.files?.[0]) throw Error('Select audio');
      return r.audio.start(file.field.files[0]);
    }),
    action(L('使用麦克风', 'Use microphone'), () => r.audio.start()),
    action(L('停止并释放音频', 'Disconnect audio'), () => r.audio.stop()),
    el('code', 'iAudioBands.xyz · audioFFT(uv.x) · audioWave(uv.x)'),
  );
  label();
  refresh();
  const timer = setInterval(() => {
    if (owner !== p.app.state.session) {
      v.root.close();
      return;
    }
    const numbers = (a: readonly number[]) => a.map((x) => x.toFixed(2)).join('  ');
    live.textContent =
      'XYZ  ' +
      numbers(s.motion(r.gyro)) +
      '\n' +
      (s.recording ? '● REC' : s.replay ? '▶ PLAY' : 'INPUT') +
      ' · ' +
      s.track.length +
      '\nFFT  ' +
      numbers([...r.audio.pixels.slice(4096, 4099)]) +
      (r.audio.running ? ' ●' : '');
  }, 120);
  v.root.addEventListener('close', () => clearInterval(timer), { once: true });
}
