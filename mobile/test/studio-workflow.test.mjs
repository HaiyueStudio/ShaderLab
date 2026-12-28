import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import ts from 'typescript';
import { readFileSync } from 'node:fs';
function load(name, imports, expose = '') {
  const source = readFileSync(new URL('../src/platform/' + name + '.ts', import.meta.url), 'utf8');
  const exports = {};
  vm.runInNewContext(
    ts.transpileModule(source + '\n' + expose, {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
    }).outputText,
    { exports, require: () => imports, structuredClone, crypto, setTimeout: (fn) => fn() },
  );
  return exports;
}
test('gyro starts and stops with the live switch, and motion alone activates the desktop input', async () => {
  const buttons = {},
    switches = [],
    frames = [];
  let stops = 0;
  const { device } = load('device', {
    Image: class {
      on() {}
    },
    Application: { on() {}, off() {} },
    Http: {
      request: async (opt) => {
        const { active, gyro } = JSON.parse(opt.content);
        frames.push({ active, gyro });
        const motion = switches[0];
        if (frames.length < 3) {
          motion.checked = !motion.checked;
          motion.checkedChange();
        } else buttons['断开连接']();
        return { statusCode: 204, headers: {} };
      },
    },
    deviceLink: () => ({ origin: 'https://test.invalid', token: 'local' }),
    startGyroscope: () => ({ read: () => [1, 2, 3], stop: () => stops++ }),
  });
  device({
    label: () => ({}),
    input: () => ({}),
    toggle: () => {
      const o = {
        checked: switches.length === 0,
        on(name, fn) {
          this[name] = fn;
        },
      };
      switches.push(o);
      return o;
    },
    add() {},
    leave() {},
    button: (k, f) => (buttons[k] = f),
  });
  await buttons['连接']();
  assert.deepEqual(frames, [
    { active: true, gyro: [1, 2, 3] },
    { active: false, gyro: [0, 0, 0] },
    { active: true, gyro: [1, 2, 3] },
  ]);
  assert.equal(stops, 2);
});
function study() {
  const memory = new Map(),
    buttons = {},
    editors = [],
    compiled = [],
    graded = [],
    fields = [];
  let canvas,
    ready,
    panels = 0;
  class View {
    on(name, fn) {
      this[name] = fn;
    }
    addChild() {}
    removeChildren() {}
  }
  const ports = { page: () => new View() };
  const api = load(
    'study',
    {
      ApplicationSettings: { getString: (k) => memory.get(k), setString: (k, v) => memory.set(k, v) },
      ScrollView: View,
      StackLayout: View,
      Image: View,
      TextView: class {
        constructor() {
          editors.push(this);
        }
      },
      body: () => new View(),
      text: () => ({}),
      action: (_, k, f) => (buttons[k] = f),
      field: () => {
        const field = {};
        fields.push(field);
        return field;
      },
      Canvas: class extends View {
        constructor() {
          super();
          canvas = this;
        }
      },
      NativeTouchInput: class {
        constructor(c) {
          assert.ok(c.ignoreTouchEvents);
          this.target = {};
        }
        dispose() {}
      },
      NativeRenderHost: class {
        constructor(c, msg, opts) {
          ready = Promise.resolve().then(() => opts.prepareScene({}));
        }
        dispose() {}
      },
      NativeShaderRuntime: class {
        async initialize() {
          return true;
        }
        async compile(p) {
          compiled.push(p.passes[0].code);
        }
        setPlaying() {}
        releaseInput() {}
        async isolated(p, run) {
          const code = p.passes[0].code;
          graded.push(code);
          if (code === 'incomplete') throw Error('missing expression');
          return run({
            setExportSize() {},
            renderExportFrame() {},
            readImage: async () => ({ pixels: Uint8Array.of(1, 2, 3, 4) }),
          });
        }
      },
      Dialogs: { confirm: async () => true },
      mask: (x) => x,
      NativeStudio: class {},
      keyboardRows: () => panels++,
      previewKeys() {},
      bindShaderHighlight: () => ({ dispose() {} }),
      passOf: (p) => p.passes[0],
      cases: [{ mouse: [0, 0, 0, 0], n: 0 }],
      errorRatio: () => 0,
      heatmap: () => [],
      previewSource: () => ({}),
      diagnosticLesson: () => null,
      defaultSteps: ['one', 'two'].map((title) => ({ title, code: title, body: 'task', answer: 'sample' })),
      parseSteps: (x) => x,
    },
    'export {runner,classroom}',
  );
  const project = (code) => ({ id: 'x', passes: [{ enabled: true, code, channels: [{ kind: 'keyboard' }] }] });
  const open = async (key, starter, extras) => {
    const page = api.runner(ports, 'Lesson', project(starter), project('answer'), 'image', key, '', extras);
    canvas.loaded();
    assert.ok(ready);
    await ready;
    return page;
  };
  return {
    buttons,
    memory,
    editors,
    compiled,
    graded,
    fields,
    open,
    project,
    panels: () => panels,
    classroom: () => api.classroom(ports),
  };
}
test('lesson touch startup, demo separation, and manual execution after reopening a draft', async () => {
  const s = study();
  let demo;
  const page = await s.open('lesson', 'original', (_, set) => (demo = set));
  assert.equal(s.panels(), 1);
  assert.deepEqual(s.compiled, ['original']);
  s.editors[0].text = 'unrun';
  await demo(s.project('demo'));
  assert.equal(s.editors[0].text, 'unrun');
  page.navigatingFrom({ isBackNavigation: true });
  await s.open('lesson', 'original');
  assert.equal(s.editors[2].text, 'unrun');
  assert.deepEqual(s.compiled, ['original', 'demo']);
  await s.buttons['运行']();
  assert.equal(s.compiled.at(-1), 'unrun');
});
test('custom grading does not compile an incomplete template or run it on entry', async () => {
  const s = study();
  await s.open('studio.custom.0', 'incomplete');
  assert.equal(s.compiled.length, 0);
  s.editors[0].text = 'equivalent';
  await s.buttons['对比目标并生成热图']();
  assert.deepEqual(s.graded, ['equivalent', 'answer']);
  assert.equal(JSON.parse(s.memory.get('studio.custom.0')).checks, true);
});
test('switching classroom steps saves every edited field before loading the next one', () => {
  const s = study();
  s.classroom();
  s.fields[0].text = 'changed';
  s.editors.forEach((v, i) => (v.text = 'edit' + i));
  s.buttons.two();
  assert.equal(s.fields[0].text, 'two');
  assert.deepEqual(JSON.parse(s.memory.get('shaderlab.lessons.v1'))[0], {
    title: 'changed',
    body: 'edit0',
    code: 'edit1',
    answer: 'edit2',
  });
});
test('recording conversion cannot bypass a timeline lock even after opening its dialog', async () => {
  const buttons = {},
    labels = [];
  let finish;
  const { recordings, lock } = load(
    'timeline',
    {
      Image: class {},
      ImageSource: { fromBase64Sync() {} },
      NativeCanvasTextures: class {
        createCanvas2D() {
          return { toDataURL: () => ',', getContext: () => new Proxy({}, { get: () => () => {} }) };
        }
        dispose() {}
      },
      channel: () => 0,
      editTrack: (f) => f,
      number: (x) => x,
      signalKeys: () => [{ time: 0, value: 10 }],
      Dialogs: { confirm: () => new Promise((resolve) => (finish = resolve)) },
    },
    'export {lock}',
  );
  const ui = {
    r: { engine: {} },
    s: { takes: [{ name: 'a', frames: [{ t: 0 }] }], index: 0 },
    app: { state: { project: { parameters: [{ slot: 1, name: 'P', kind: 'float', keys: [{}] }] } } },
    button: (name, fn) => (buttons[name] = fn),
    add() {},
    input() {},
    toggle: () => ({}),
    select: () => () => '',
    label: (v) => labels.push(v),
    assert() {},
    change() {
      assert.fail('locked track modified');
    },
  };
  recordings(ui);
  const convert = buttons['信号转关键帧 · P'];
  const pending = convert();
  lock.set(ui, new Set([1]));
  finish(true);
  await assert.rejects(pending, /已锁定/);
  delete buttons['信号转关键帧 · P'];
  recordings(ui);
  assert.equal(buttons['信号转关键帧 · P'], undefined);
  assert.ok(labels.some((l) => l.includes('已锁定')));
});

test('restoring the previous successful source is explicit and does not run a draft', async () => {
  const s = study(),
    page = await s.open('lab', 'initial');
  s.editors[0].text = 'works';
  await s.buttons['运行']();
  s.editors[0].text = 'unfinished';
  page.navigatingFrom({ isBackNavigation: true });
  await s.open('lab', 'initial');
  assert.equal(s.editors[2].text, 'unfinished');
  await s.buttons['恢复上次运行的练习']();
  assert.equal(s.editors[2].text, 'works');
  assert.deepEqual(s.compiled, ['initial', 'works']);
});
test('indistinguishable keyboard reference frames do not fail the learner', async () => {
  const s = study();
  await s.open('keyboard', 'starter');
  await s.buttons['对比目标并生成热图']();
  const saved = JSON.parse(s.memory.get('keyboard'));
  assert.equal(saved.failed, undefined);
  assert.equal(saved.checks, undefined);
  assert.deepEqual(s.graded, ['starter', 'answer', 'starter']);
});
