import type {PortableManifest} from './portableEnginePackage.js';
import {webglFragment} from './portableEngineTargets.js';

const playcanvasBackend = `function createBackend(pc, device) {
  if (!device.isWebGL2) throw new Error('This effect requires a PlayCanvas WebGL 2 device');
  const textureOptions = {
    format: pc.PIXELFORMAT_RGBA8, mipmaps: false, minFilter: pc.FILTER_LINEAR, magFilter: pc.FILTER_LINEAR,
    addressU: pc.ADDRESS_REPEAT, addressV: pc.ADDRESS_REPEAT
  };
  return {
    black: () => new pc.Texture(device, {...textureOptions, width: 1, height: 1, levels: [blackPixel]}),
    async loadTexture(url) {
      const image = new Image();
      image.crossOrigin = 'anonymous';
      image.src = String(url);
      await image.decode();
      const texture = new pc.Texture(device, {...textureOptions, flipY: true});
      texture.setSource(image);
      return texture;
    },
    textureSize: texture => texture,
    disposeTexture: texture => texture.destroy(),
    size: target => target ?? device,
    createDraw(fragmentGLSL, uniforms, textures) {
      const shader = new pc.Shader(device, {
        name: 'ShaderLab', shaderLanguage: pc.SHADERLANGUAGE_GLSL,
        attributes: {vertex_position: pc.SEMANTIC_POSITION},
        vshader: '#version 300 es\\nin vec2 vertex_position; void main() { gl_Position = vec4(vertex_position, 0.0, 1.0); }',
        fshader: '#version 300 es\\n' + fragmentGLSL
      });
      if (shader.failed) throw new Error('PlayCanvas could not process the exported shader');
      const arrays = new Set(['iParams', 'iChannelResolution', 'iChannelTime']);
      const scope = Object.keys(uniforms).map(key => [key, device.scope.resolve(arrays.has(key) ? key + '[0]' : key)]);
      const channels = channelNames.map(name => device.scope.resolve(name));
      const pass = new pc.RenderPassShaderQuad(device);
      pass.shader = shader;
      return {
        render(target) {
          for (const [key, binding] of scope) binding.setValue(uniforms[key]);
          channels.forEach((binding, i) => binding.setValue(textures[i]));
          const previous = device.getRenderTarget();
          try {
            if (pass.renderTarget !== target) pass.init(target);
            pass.render();
            if (shader.failed) throw new Error('PlayCanvas could not compile the exported shader');
          } finally {
            device.setRenderTarget(previous);
          }
        },
        dispose() {
          pass.shader = null;
          shader.destroy();
        }
      };
    }
  };
}
`;

const babylonBackend = `function createBackend(BABYLON, scene) {
  const engine = scene.getEngine();
  if (engine.isWebGPU || engine.webGLVersion !== 2) throw new Error('This effect requires a Babylon.js WebGL 2 engine');
  const sampling = BABYLON.Texture.BILINEAR_SAMPLINGMODE;
  return {
    black: () => BABYLON.RawTexture.CreateRGBATexture(blackPixel, 1, 1, scene, false, false, sampling),
    loadTexture(url) {
      return new Promise((resolve, reject) => {
        const texture = new BABYLON.Texture(String(url), scene, true, true, sampling,
          () => resolve(texture),
          message => { texture.dispose(); reject(new Error(message || 'Failed to load ' + url)); });
        texture.gammaSpace = false;
        texture.wrapU = texture.wrapV = BABYLON.Texture.WRAP_ADDRESSMODE;
      });
    },
    textureSize: texture => texture.getSize(),
    disposeTexture: texture => texture.dispose(),
    size: target => target?.getSize?.() ?? target ?? {width: engine.getRenderWidth(true), height: engine.getRenderHeight(true)},
    async createDraw(fragmentShader, uniforms, textures) {
      const wrapper = new BABYLON.EffectWrapper({
        name: 'ShaderLab', engine, blockCompilation: true,
        vertexShader: 'attribute vec2 position; void main() { gl_Position = vec4(position, 0.0, 1.0); }',
        fragmentShader, uniformNames: Object.keys(uniforms), samplerNames: channelNames,
        useShaderStore: false
      });
      try {
        await new Promise((resolve, reject) => {
          wrapper.updateEffect(null, null, null, undefined, resolve, (_effect, error) => reject(new Error(error)));
        });
      } catch (error) {
        wrapper.dispose();
        throw error;
      }
      const renderer = new BABYLON.EffectRenderer(engine);
      wrapper.onApplyObservable.add(() => {
        const e = wrapper.effect, u = uniforms;
        e.setArray3('iResolution', u.iResolution);
        e.setFloat('iTime', u.iTime);
        e.setFloat('iTimeDelta', u.iTimeDelta);
        e.setInt('iFrame', u.iFrame);
        e.setFloat('iFrameRate', u.iFrameRate);
        e.setFloat('iSampleRate', u.iSampleRate);
        e.setArray3('iGyro', u.iGyro);
        e.setArray4('iMouse', u.iMouse);
        e.setArray4('iDate', u.iDate);
        e.setArray4('iParams', u.iParams);
        e.setArray3('iChannelResolution', u.iChannelResolution);
        e.setFloatArray('iChannelTime', u.iChannelTime);
        channelNames.forEach((name, i) => e.setTexture(name, textures[i]));
      });
      return {
        render(target) {
          const alpha = engine.getAlphaMode();
          engine.setAlphaMode(BABYLON.Constants.ALPHA_DISABLE, true);
          try {
            if (!target) engine.restoreDefaultFramebuffer();
            renderer.render(wrapper, target);
          }
          finally { engine.setAlphaMode(alpha, true); }
        },
        dispose() {
          renderer.dispose();
          wrapper.dispose();
        }
      };
    }
  };
}
`;

function effectModule(target: BrowserTarget) {
  return `const blackPixel = new Uint8Array([0, 0, 0, 255]);
const channelNames = ['iChannel0', 'iChannel1', 'iChannel2', 'iChannel3'];

export async function loadShaderLabEffect(sdk, host, base = new URL('./', import.meta.url)) {
  const backend = createBackend(sdk, host);
  async function load(file) {
    const response = await fetch(new URL(file, base));
    if (!response.ok) throw new Error('Failed to load ' + file);
    return response;
  }
  const manifest = await (await load('manifest.json')).json();
  if (manifest.format !== 'haiyue-shader-effect' || manifest.version !== 1 || manifest.target !== '${target}') {
    throw new Error('Unsupported ShaderLab effect package');
  }
  const fragment = await (await load(manifest.shader)).text();
  const black = backend.black();
  const owned = new Map();
  const disposeTextures = () => {
    for (const texture of owned.values()) backend.disposeTexture(texture);
    backend.disposeTexture(black);
  };
  const parameters = new Float32Array(manifest.parameterVectors.flat());
  const mouse = new Float32Array(4);
  const uniforms = {
    iResolution: new Float32Array(3),
    iTime: 0, iTimeDelta: 0, iFrame: 0, iFrameRate: 0, iSampleRate: 44100,
    iGyro: new Float32Array(3), iMouse: mouse, iDate: new Float32Array(4), iParams: parameters,
    iChannelResolution: new Float32Array(12), iChannelTime: new Float32Array(4)
  };
  let draw;
  try {
    const files = [...new Set(manifest.channels.filter(Boolean))];
    const loaded = await Promise.allSettled(files.map(async file => {
      owned.set(file, await backend.loadTexture(new URL(file, base)));
    }));
    const failed = loaded.find(item => item.status === 'rejected');
    if (failed) throw failed.reason;
    const textures = manifest.channels.map(file => owned.get(file) ?? black);
    textures.forEach((texture, i) => {
      if (!manifest.channels[i]) return;
      const {width, height} = backend.textureSize(texture);
      uniforms.iChannelResolution.set([width, height, 1], i * 3);
    });
    draw = await backend.createDraw(fragment, uniforms, textures);
  } catch (error) {
    disposeTextures();
    throw error;
  }
  let frame = 0, previous = 0, disposed = false;
  function render(seconds, target = null) {
    if (disposed) throw new Error('The ShaderLab effect has been disposed');
    const {width, height} = backend.size(target);
    const delta = frame ? Math.max(0, seconds - previous) : 0;
    const date = new Date();
    uniforms.iResolution.set([width, height, 1]);
    uniforms.iTime = seconds;
    uniforms.iTimeDelta = delta;
    uniforms.iFrame = frame++;
    uniforms.iFrameRate = delta ? 1 / delta : 0;
    uniforms.iDate.set([date.getFullYear(), date.getMonth() + 1, date.getDate(),
      date.getHours() * 3600 + date.getMinutes() * 60 + date.getSeconds() + date.getMilliseconds() / 1000]);
    previous = seconds;
    draw.render(target);
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    draw.dispose();
    disposeTextures();
  }
  return {manifest, render, dispose, parameters, mouse};
}

` + (target === 'playcanvas' ? playcanvasBackend : babylonBackend);
}

type BrowserTarget = 'playcanvas' | 'babylon';

const targets = {
  playcanvas: {
    name: 'PlayCanvas',
    version: 'playcanvas@2.21.4',
    receiver: 'pc, app.graphicsDevice',
    targetType: 'pc.RenderTarget',
    setup: `  const sdk = await import('https://cdn.jsdelivr.net/npm/playcanvas@2.21.4/build/playcanvas.min.mjs');
  const engine = await sdk.createGraphicsDevice(canvas, {deviceTypes: [sdk.DEVICETYPE_WEBGL2], antialias: false});
  const host = engine;
  const resize = () => {
    engine.maxPixelRatio = devicePixelRatio;
    engine.resizeCanvas(canvas.clientWidth, canvas.clientHeight);
  };
  const drawFrame = (effect, time) => {
    engine.frameStart();
    try { effect.render(time); } finally { engine.frameEnd(); }
  };`
  },
  babylon: {
    name: 'Babylon.js',
    version: 'babylonjs@9.21.2',
    receiver: 'BABYLON, scene',
    targetType: 'BABYLON.RenderTargetTexture',
    setup: `  await new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://cdn.jsdelivr.net/npm/babylonjs@9.21.2/babylon.js';
    script.onload = resolve;
    script.onerror = () => reject(new Error('Could not load Babylon.js'));
    document.head.append(script);
  });
  const sdk = globalThis.BABYLON;
  const engine = new sdk.Engine(canvas, false, {}, true);
  const host = new sdk.Scene(engine);
  const resize = () => engine.resize();
  const drawFrame = (effect, time) => {
    engine.beginFrame();
    try { effect.render(time); } finally { engine.endFrame(); }
  };`
  }
};

export function browserEngineFiles(source: string, manifest: PortableManifest, target: BrowserTarget) {
  const {name, version, receiver, targetType, setup} = targets[target];
  return {
    [manifest.shader]: webglFragment(source, target === 'playcanvas'),
    'effect.mjs': effectModule(target),
    'index.html': `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>ShaderLab · ${name}</title>
<style>body{margin:0;background:#111;color:white;font:16px system-ui}canvas{display:block;width:100%;height:100dvh;touch-action:none}p{margin:16px}</style>
<p id="status" role="status">Loading effect…</p>
<canvas aria-label="Shader preview"></canvas>
<script type="module">
import {loadShaderLabEffect} from './effect.mjs';
const status = document.getElementById('status');
const canvas = document.querySelector('canvas');
try {
${setup}
  const effect = await loadShaderLabEffect(sdk, host);
  status.hidden = true;
  document.title = effect.manifest.name;
  resize();
  window.addEventListener('resize', resize);
  const mouse = effect.mouse;
  function pointer(event) {
    const rect = canvas.getBoundingClientRect();
    mouse[0] = (event.clientX - rect.left) * canvas.width / rect.width;
    mouse[1] = (rect.bottom - event.clientY) * canvas.height / rect.height;
    if (event.type === 'pointerdown') {
      canvas.setPointerCapture(event.pointerId);
      mouse[2] = Math.max(0.001, mouse[0]);
      mouse[3] = Math.max(0.001, mouse[1]);
    } else if (event.type === 'pointerup' || event.type === 'pointercancel') {
      mouse[2] = -Math.abs(mouse[2]);
      mouse[3] = -Math.abs(mouse[3]);
    }
  }
  for (const name of ['pointermove','pointerdown','pointerup','pointercancel']) canvas.addEventListener(name, pointer);
  const start = performance.now();
  function tick(now) {
    try {
      drawFrame(effect, Math.max(0, now - start) / 1000);
      requestAnimationFrame(tick);
    } catch (error) {
      effect.dispose();
      status.hidden = false;
      status.textContent = String(error);
    }
  }
  requestAnimationFrame(tick);
} catch (error) {
  status.textContent = String(error);
}
</script></html>
`,
    'README.md': `# ${name} · WebGL 2

解压后通过静态 HTTP 服务打开 index.html。示例通过 CDN 加载 ${version}。
接入已有项目时，从 effect.mjs 导入 loadShaderLabEffect，并保持 manifest.json、着色器和 textures 文件夹的相对路径。

\`\`\`js
import { loadShaderLabEffect } from './effect.mjs';
const effect = await loadShaderLabEffect(${receiver});
// 在宿主渲染循环调用。省略 target 时输出到画布。
effect.render(timeInSeconds, target);
\`\`\`

target 是宿主创建的 ${targetType}。离屏渲染后可以把输出纹理交给场景材质。
effect.parameters 是 8 个 vec4 槽位组成的 Float32Array。槽位 n 从 n*4 开始。
effect.mouse 是 [x, y, clickX, clickY]，按 ShaderLab 的左下角像素坐标传入。松开时点击坐标为负。
停止使用时调用 effect.dispose()。宿主仍负责引擎、场景和渲染目标的生命周期。

Serve the folder over HTTP and open index.html, or import effect.mjs and supply your existing ${name} WebGL 2 host.
`
  };
}
