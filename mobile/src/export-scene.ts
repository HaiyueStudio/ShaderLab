import {
  BasicMaterial,
  Camera3D,
  CartesianTransform3D,
  DirectionalLight,
  Entity,
  EnvironmentLight,
  Mesh3D,
  PbrMaterial,
  type Geometry3D,
  type HaiyueEngine,
  type SphericalTransform3D,
} from '@haiyue/engine';
import { RenderIntegration, Mesh3DRenderer, setRender3DMeshRenderer } from '@haiyue/engine/experimental';
import { ComputeKernel } from '@haiyue/engine/compute';
import { RttTexture } from '@haiyue/engine/rtt';
import { Render3DSystem } from '@haiyue/engine/systems';
import { attributes, identity } from '../../web/src/meshInfo.js';
import { engineScene } from '../../web/src/engineScene.js';
import type { SceneView } from '../../web/src/sceneStyle.js';

// Isolated job. The live preview and its camera, scene and canvas stay untouched.
export function createSceneExport(
  engine: HaiyueEngine,
  width: number,
  height: number,
  geometry: Geometry3D,
  camera: SphericalTransform3D,
  view: SceneView,
  sky: GPUTexture | undefined,
  intensity: number,
  transparent: boolean,
) {
  const rtt = new RttTexture(engine, {
    width,
    height,
    format: 'rgba8unorm',
    msaaSamples: 1,
    clearColor: transparent ? { r: 0, g: 0, b: 0, a: 0 } : engine.clearColor,
  });
  let readable: GPUTexture | undefined;
  try {
    // 0.2.0 RTT exposes a sampled render attachment without COPY_SRC.
    // Preserve RGBA including alpha in a reusable readback-compatible target.
    const copy = new ComputeKernel(engine, {
      code: `@group(0) @binding(0) var src:texture_2d<f32>;
         @group(0) @binding(1) var dst:texture_storage_2d<rgba8unorm,write>;
         @compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) id:vec3u){
           if(all(id.xy<textureDimensions(src))){textureStore(dst,id.xy,textureLoad(src,id.xy,0));}
         }`,
      entryPoint: 'main',
      bindGroupLayoutEntries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, texture: {} },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, storageTexture: { format: 'rgba8unorm' } },
      ],
    });
    const result = (readable = engine.device.createTexture({
      size: [width, height],
      format: 'rgba8unorm',
      usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.COPY_SRC,
    }));
    const bindings = copy.createBindGroup([
      { binding: 0, resource: rtt.texture.createView() },
      { binding: 1, resource: result.createView() },
    ]);
    const lens = new Camera3D({ near: 0.05, far: 400, fov: (view.fov * Math.PI) / 180 });
    const cam = new Entity('Export camera').addComponent(camera).addComponent(lens);
    const system = new Render3DSystem(rtt.engine, cam, { toneMapping: 'none' });
    setRender3DMeshRenderer(system, new Mesh3DRenderer());
    rtt.world.addSystem(system);
    const integration = new RenderIntegration(rtt.engine, { label: 'ShaderLab export' });
    rtt.world.addRuntimeIntegration(integration);
    integration.registerAll(rtt.world);
    rtt.world.addEntity(cam);
    const model = new CartesianTransform3D().setMatrix(new Float32Array(attributes.get(geometry)?.matrix ?? identity));
    const basic = new BasicMaterial({ blending: 'none' });
    const pbr = view.output.startsWith('PBR') ? new PbrMaterial({ metallic: 0, roughness: 0.6 }) : undefined;
    rtt.world.addEntity(
      new Entity('Export model').addComponent(model).addComponent(new Mesh3D(geometry, pbr ?? basic)),
    );
    const key = new DirectionalLight({
      intensity: view.intensity,
      direction: view.direction as [number, number, number],
    });
    key.color = [1, 3, 5].map((i) => parseInt(view.color.slice(i, i + 2), 16) / 255) as [number, number, number];
    rtt.world.addEntity(new Entity('Export key').addComponent(key));
    if (sky) {
      const light = new EnvironmentLight({ intensity });
      light.diffuseTexture = light.specularTexture = sky;
      rtt.world.addEntity(new Entity('Export environment').addComponent(light));
    }
    engineScene({ render3DSystem: system }, key, view.options);
    return {
      draw(t: number, dt: number, fov: number, get: (name: string) => GPUTexture | null) {
        lens.fov = fov;
        if (pbr) {
          const sample = (key: keyof SceneView['maps'], output: string) =>
            get(view.output === 'PBR Multi' ? view.maps[key] : view.output === output ? 'image' : 'none');
          pbr.baseColorTexture = sample('base', 'PBR Base');
          pbr.normalTexture = sample('normal', 'PBR Normal');
          pbr.metallicRoughnessTexture = sample('roughness', 'PBR Roughness');
          pbr.emissiveTexture = sample('emissive', 'PBR Emissive');
        } else basic.texture = get(view.output === 'UV Grid' ? 'grid' : 'image');
        rtt.render(t * 1000, dt * 1000);
        copy.dispatchNow(bindings, Math.ceil(width / 8), Math.ceil(height / 8));
        return result;
      },
      dispose() {
        result.destroy();
        rtt.destroy();
      },
    };
  } catch (e) {
    readable?.destroy();
    rtt.destroy();
    throw e;
  }
}
