import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import ts from 'typescript';
import { readFileSync } from 'node:fs';
import { ShaderEditorController } from '../../shared/dist/views/editor-controller.js';
import { crc32 } from '../../shared/dist/domain/sharing.js';
import { utf8Bytes } from '../../shared/dist/domain/engineExport.js';

function load(name, imports = {}, globals = {}, extra = '') {
  const source = readFileSync(new URL('../src/' + name + '.ts', import.meta.url), 'utf8');
  const exports = {};
  vm.runInNewContext(
    ts.transpileModule(source.replaceAll('import.meta.url', JSON.stringify(import.meta.url)) + '\n' + extra, {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, experimentalDecorators: true },
    }).outputText,
    {
      exports,
      require: () => imports,
      setTimeout,
      clearTimeout,
      crypto,
      TextDecoder,
      Uint8Array,
      ArrayBuffer,
      Date,
      console,
      ...globals,
    },
  );
  return exports;
}
const complete = () => new Promise((resolve) => setImmediate(resolve));
class Events {
  listeners = new Map();
  on(name, handler) {
    this.listeners.set(name, [...(this.listeners.get(name) ?? []), handler]);
  }
  off(name) {
    this.listeners.delete(name);
  }
  emit(name, event) {
    for (const fn of this.listeners.get(name) ?? []) fn(event);
  }
}
function pageFixture() {
  const app = Object.assign(new Events(), { resumeEvent: 'resume', suspendEvent: 'suspend', lowMemoryEvent: 'low' });
  const { MobileEditor } = load('pages', { Application: app, MobileProjects: class {} }, {}, 'export {MobileEditor}');
  const calls = [],
    page = new Events(),
    editor = Object.assign(Object.create(MobileEditor.prototype), {
      page,
      foreground: true,
      previewVisible: true,
      surfaceVisible: true,
      session: { project: { id: 'a' }, dirty: false },
      studio: {},
      message() {},
      guard() {},
      startSound() {},
      host: { pausePresentation: () => () => {} },
      runtime: { setCaptureVisible: (v) => calls.push(v), status: () => ({ ready: true }), releaseInput() {} },
    });
  return { editor, app, page, calls };
}
test('F076 background and resume cannot restart sensors on a covered or hidden page', () => {
  const { editor, app, page, calls } = pageFixture();
  const stop = editor.bindLifecycle();
  page.emit('navigatedTo');
  assert.equal(calls.at(-1), true);
  page.emit('navigatingFrom', { isBackNavigation: false });
  app.emit('suspend');
  app.emit('resume');
  assert.deepEqual(calls.slice(-3), [false, false, false]);
  editor.surfaceVisible = false;
  page.emit('navigatedTo');
  assert.equal(calls.at(-1), false);
  editor.surfaceVisible = true;
  editor.syncCapture();
  assert.equal(calls.at(-1), true);
  editor.previewVisible = false;
  app.emit('suspend');
  app.emit('resume');
  assert.equal(calls.at(-1), false);
  stop();
  assert.equal(app.listeners.size, 0);
});
test('F077 automatic compile and scale stay guarded until an explicit command in either toolbar', async () => {
  const { editor } = pageFixture();
  editor.guarded = true;
  let count = 0;
  const application = {
    state: { session: 'id', revision: 1 },
    dispatch() {},
    async compile() {
      count++;
      return true;
    },
  };
  const controller = Object.assign(Object.create(ShaderEditorController.prototype), {
    application,
    flush() {},
    ports: { canCompile: (explicit) => editor.canCompile(explicit), ensurePreview: async () => {}, compiled() {} },
  });
  editor.shared = { controller };
  await editor.compile();
  await controller.scale('0.5');
  assert.equal(count, 0);
  controller.dispatch({ type: 'activate', key: '/shader-toolbar/run' });
  await complete();
  assert.equal(count, 1);
  editor.guarded = true;
  await editor.compile();
  assert.equal(count, 1);
  await editor.compile(true);
  assert.equal(count, 2);
  editor.guarded = true;
  editor.runtime = undefined;
  await editor.compile(true);
  assert.equal(editor.guarded, true);
});
test('F078 source-only history restore pairs draft and checkpoint with their own scene data', async () => {
  const { NativeStudio } = load('studio', {
    ...load('../../web/src/portablePack', { crc32, utf8Bytes }),
    ...load('../../web/src/sceneStyle'),
  });
  const studio = new NativeStudio('p', () => {}),
    buttons = [];
  studio.camera.radius = 3;
  studio.model = Uint8Array.of(1).buffer;
  const prior = new NativeStudio('p', () => {});
  prior.camera.radius = 7;
  prior.model = Uint8Array.of(2).buffer;
  prior.capture('prior take');
  prior.stop();
  class View extends Events {
    isLoaded = true;
    addChild() {}
  }
  class Button extends View {
    constructor() {
      super();
      buttons.push(this);
    }
  }
  const { showNativeHistory } = load('platform/recovery', {
    warmModel: async (bytes) => bytes,
    StackLayout: View,
    TextView: View,
    TextField: View,
    Switch: View,
    Label: View,
    HYNativeButton: Button,
    t: (t) => t,
    getLocale: () => 'en',
    PASS_LABELS: { image: 'image' },
    LANGUAGE_LABELS: { wgsl: 'wgsl' },
    sourceDiff: () => ({ lines: [], added: 0, removed: 0 }),
    codeTabs: () => ['image'],
    languageOf: () => 'wgsl',
    sourceOf: (v) => v.name,
    bindShaderHighlight: () => () => {},
    hyShowNativeOverlay: () => ({ page: new View(), closed: new Promise(() => {}), close() {} }),
  });
  let backup, draft;
  const projects = {
    ready: async () => {},
    archive: {
      history: async () => [{ id: 'v1', pass: 'image', reason: 'saved', createdAt: new Date().toISOString() }],
      loadVersion: async () => ({ id: 'p', name: 'old' }),
      versionFiles: async () => prior.snapshot(),
    },
    checkpoint: async (_p, _reason, _pass, files) => {
      backup = files;
    },
  };
  const app = {
    state: { project: { id: 'p', name: 'now' }, session: 'a', revision: 2, activePass: 'image' },
    snapshot() {
      return this.state.project;
    },
    restoreSnapshot(p) {
      this.state.project = p;
    },
    async saveDraft() {
      draft = { project: this.state.project, files: studio.snapshot() };
    },
  };
  await showNativeHistory(new View(), projects, app, () => {}, undefined, studio);
  buttons.find((b) => b.id === 'history-version-v1').emit('tap');
  await complete();
  buttons.find((b) => b.id === 'history-restore').emit('tap');
  await complete();
  assert.equal(backup.saved.camera.radius, 3);
  assert.equal(new Uint8Array(backup.model)[0], 1);
  assert.equal(draft.project.name, 'old');
  assert.equal(draft.files.saved.camera.radius, 7);
  assert.equal(new Uint8Array(draft.files.model)[0], 2);
  assert.equal(draft.files.saved.takes[0].name, 'prior take');
});
test('F082 drag coalesces updates, releases exactly once, and cancels disposed work', () => {
  const pending = new Map(),
    seen = [];
  const { PendingSeek } = load(
    'slider-scale',
    {},
    {
      requestAnimationFrame: (fn) => {
        pending.set(1, fn);
        return 1;
      },
      cancelAnimationFrame: (id) => pending.delete(id),
    },
  );
  const seek = new PendingSeek((t) => seen.push(t));
  for (let i = 1; i <= 60; i++) seek.request(i);
  assert.equal(pending.size, 1);
  const next = pending.get(1);
  pending.clear();
  next();
  seek.request(61);
  seek.flush();
  seek.flush();
  seek.request(62);
  seek.cancel();
  assert.deepEqual(seen, [60, 61]);
  assert.equal(pending.size, 0);
});

test('F083 native writer splits big attachments, checks final size and reads one part at a time', async () => {
  const codec = load('../../web/src/portablePack', { crc32, utf8Bytes });
  const writes = [],
    file = { size: 0 },
    calls = [];
  const write = async (_file, part) => {
    writes.push(part);
    file.size += part.length;
  };
  let at = 0,
    closed = false;
  const { writeBundle, readBundle } = load(
    'platform/library-io',
    {
      ...codec,
      File: { fromPath: () => file },
      isAndroid: false,
      getFileAccess: () => ({ writeBufferAsync: write, appendBufferAsync: write }),
    },
    {
      interop: { bufferFromData: (data) => data },
      NSFileHandle: {
        fileHandleForReadingAtPath: () => ({
          readDataOfLength: (n) => {
            calls.push(n);
            const start = at;
            at += n;
            return packed.slice(start, at);
          },
          closeFile() {
            closed = true;
          },
        }),
      },
    },
  );
  const pack = {
    records: [{ id: 'test' }],
    entries: new Map([['asset', new Uint8Array(2 ** 21 + 1).fill(123).buffer]]),
  };
  await writeBundle('out', pack);
  assert.ok(writes.every((p) => p.length <= 1048576));
  const packed = codec.encodePack(pack).buffer;
  assert.deepEqual(Buffer.concat(writes.map((p) => Buffer.from(p))), Buffer.from(packed));
  assert.deepEqual(readBundle('out').entries.get('asset'), pack.entries.get('asset'));
  assert.equal(closed, true);
  assert.equal(calls.length, 3);
  await assert.rejects(writeBundle('out', pack), /未完整写入/);
});
test('F084 failed Spotlight removal survives restart and is retried without a library read', async () => {
  const prefs = new Map(),
    handlers = new Events();
  let failure = true,
    removals = 0;
  const mocks = {
    ApplicationSettings: {
      getBoolean: (k, v) => prefs.get(k) ?? v,
      setBoolean: (k, v) => prefs.set(k, v),
      remove: (k) => prefs.delete(k),
    },
    Application: Object.assign(handlers, {
      launchEvent: 'launch',
      resumeEvent: 'resume',
      ios: { addDelegateHandler() {} },
    }),
  };
  const globals = {
    NativeClass: () => (c) => c,
    NSObject: class {},
    UIDropInteractionDelegate: {},
    NSNotificationCenter: { defaultCenter: { addObserverForNameObjectQueueUsingBlock() {} } },
    NSOperationQueue: {},
    NSUserDefaults: { standardUserDefaults: { stringForKey: () => null } },
    CSSearchableIndex: {
      isIndexingAvailable: () => true,
      defaultSearchableIndex: () => ({
        deleteSearchableItemsWithDomainIdentifiersCompletionHandler: (_, done) => {
          removals++;
          done(failure ? Error('busy') : null);
        },
      }),
    },
  };
  const first = load('platform/launch.ios', mocks, globals);
  assert.equal(await first.indexProjects([]), false);
  assert.equal(prefs.get('shaderlab.spotlight.pendingRemoval'), true);
  failure = false;
  const restarted = load('platform/launch.ios', mocks, globals);
  restarted.installLaunch(() => {});
  handlers.emit('resume');
  await complete();
  assert.equal(removals, 2);
  assert.equal(prefs.has('shaderlab.spotlight.pendingRemoval'), false);
  handlers.emit('resume');
  await complete();
  assert.equal(removals, 2);
});
test('F085 transfer cleanup covers failures, cancellations and old copies without touching originals or active files', async () => {
  const removed = [];
  class File {
    constructor(path, age = 100000000) {
      this.path = this.name = path;
      this.lastModified = new Date(Date.now() - age);
    }
    static exists() {
      return true;
    }
    static fromPath(path) {
      return new File(path);
    }
    removeSync() {
      removed.push(this.path);
    }
    async remove() {
      this.removeSync();
    }
  }
  let files = [];
  const folder = { path: 'temp', getEntities: async () => files };
  const { transferPath, withTransfer, releaseTransfer, sweepTransfers } = load('platform/temporary', {
    File,
    isAndroid: false,
    knownFolders: { temp: () => ({ getFolder: () => folder }) },
    path: { join: (...s) => s.join('/') },
  });
  const cancelled = transferPath('cancel'),
    failed = transferPath('error'),
    live = transferPath('active');
  await withTransfer(cancelled, async () => null);
  await assert.rejects(
    withTransfer(failed, async () => {
      throw Error('bad file');
    }),
  );
  await withTransfer('external', async () => {});
  files = [new File('old'), new File('recent', 1000), new File(live)];
  await sweepTransfers();
  assert.deepEqual(removed, [cancelled, failed, 'old']);
  releaseTransfer(live);
  releaseTransfer(live);
  assert.equal(removed.length, 4);
});

test('the scene tool owns the WGSL mode controls, copying a project never appends them', async () => {
  let saves = 0,
    selects = 0;
  const actions = new Map();
  const { home } = load(
    'platform/studio-tools',
    {
      ApplicationSettings: { getString: () => '', setString() {} },
      StackLayout: class {},
      duplicateProject: () => ({ name: 'copy' }),
      languageOf: () => 'wgsl',
      passOf: () => ({ code: '' }),
      spatialMode: () => undefined,
    },
    { setInterval: () => 0, clearInterval() {} },
    'export {home}',
  );
  const wire = {};
  const u = {
    app: { state: { project: { name: 'work' } }, snapshot() {} },
    s: { snapshot() {}, uv: { wire: true }, camera: {} },
    p: { projects: { archive: { saveChecked: async () => saves++ } } },
    r: { syncView() {}, spatialOutput: true },
    leave() {},
    add() {},
    label() {
      return {};
    },
    note() {},
    input: () => ({ on() {} }),
    select: () => {
      selects++;
      return () => 'surface';
    },
    toggle: () => wire,
    button: (name, fn) => {
      actions.set(name, fn);
      return { on() {} };
    },
    show: (fn) => {
      actions.clear();
      fn(u);
    },
  };
  home(u);
  for (let i = 0; i < 2; i++) await actions.get('另存为副本（含附件）')();
  assert.equal(saves, 2);
  assert.equal(selects, 0);
  for (let i = 1; i <= 2; i++) {
    u.show(home);
    actions.get('场景、UV 与手势')();
    assert.equal(selects, i);
    assert.ok(actions.has('应用着色模式'));
    assert.equal(wire.isEnabled, false);
    assert.equal(saves, 2);
  }
});
test('model worker transfers are released on success, failed copy, picker cancellation and stale sessions', async () => {
  const active = new Set();
  let mode = 'success',
    terminated = 0;
  class Worker {
    postMessage(job) {
      if (mode === 'stale') return;
      const data =
        mode === 'error'
          ? { error: 'copy failed' }
          : job.copy
            ? { count: 0 }
            : job.attachment
              ? { count: 6 }
              : { need: 'mesh.bin' };
      queueMicrotask(() => this.onmessage({ data }));
    }
    terminate() {
      terminated++;
    }
  }
  const transferPath = (name) => {
    active.add(name);
    return name;
  };
  const { decodeModel, copyModel } = load(
    'platform/model-job',
    {
      transferPath,
      releaseTransfer: (file) => active.delete(file),
      Dialogs: { confirm: async () => true },
      getFileAccess: () => ({ readBufferAsync: async () => new ArrayBuffer(12) }),
      rememberModel: (prepared) => prepared.bytes,
    },
    { Worker, URL, queueMicrotask, setInterval, clearInterval },
  );
  const pick = async () => transferPath('attachment');
  assert.equal((await decodeModel('original', () => true, pick)).byteLength, 12);
  assert.equal(active.size, 0);
  await assert.rejects(
    decodeModel(
      'original',
      () => true,
      async () => null,
    ),
    /已取消/,
  );
  assert.equal(active.size, 0);
  mode = 'error';
  await assert.rejects(copyModel('content://test'), /copy failed/);
  assert.equal(active.size, 0);
  mode = 'stale';
  let live = true;
  const job = decodeModel('original', () => live, pick);
  live = false;
  await assert.rejects(job, /已取消/);
  assert.equal(active.size, 0);
  assert.equal(terminated, 4);
});
