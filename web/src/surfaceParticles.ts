import type { HaiyueEngine } from '@haiyue/engine';
import { ComputeKernel } from '@haiyue/engine/compute';

// Read the existing interleaved spatial mesh. Using absolute time makes
// particle lifetimes independent of frame rate, seeks and export warm-up.
const compute = (displaced: boolean) => `
struct Scene{camera:mat4x4f,proj:vec4f,hit:vec4f,normal:vec4f,pointer:vec4f,model:mat4x4f,
 padding:array<vec4f,8>,effects:vec4f,picked:vec4f,pickedNormal:vec4f}
struct Spark{center:vec4f,color:vec4f}
@group(0) @binding(0) var<uniform> scene:Scene;
@group(0) @binding(1) var<storage,read> vertices:array<f32>;
@group(0) @binding(2) var<storage,read> triangles:array<u32>;
@group(0) @binding(3) var<storage,read_write> sparks:array<Spark>;
@group(0) @binding(4) var<uniform> controls:vec4f;
${displaced ? '@group(0) @binding(5) var positions:texture_2d<f32>;' : ''}
fn hash(i:u32)->f32{
 var n=i*747796405u+2891336453u;
 n=((n>>((n>>28u)+4u))^n)*277803737u;
 return f32((n>>22u)^n)/4294967296.;
}
fn attr(i:u32,offset:u32)->vec3f{
 let index=triangles[i];
 ${displaced ? 'if(offset==0u){return textureLoad(positions,vec2u(index%1024u,index/1024u),0).xyz;}' : ''}
 let j=index*23u+offset;
 return vec3f(vertices[j],vertices[j+1],vertices[j+2]);
}
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) id:vec3u){
 let i=id.x;
 let seed=i*7u;
 let tri=3u*min(u32(hash(seed)*f32(arrayLength(&triangles)/3u)),arrayLength(&triangles)/3u-1u);
 let a=sqrt(hash(seed+1u));let b=hash(seed+2u);
 let w=vec3f(1.-a,a*(1.-b),a*b);
 let v0=attr(tri,0u);let v1=attr(tri+1u,0u);let v2=attr(tri+2u,0u);
 let p=v0*w.x+v1*w.y+v2*w.z;
 var n=normalize(attr(tri,3u)*w.x+attr(tri+1u,3u)*w.y+attr(tri+2u,3u)*w.z+vec3f(1e-7));
 ${
   displaced
     ? `
 n=normalize((scene.model*vec4f(n,0.)).xyz);
 let face=cross(v1-v0,v2-v0);
 if(length(face)>1e-9){n=normalize(face)*select(-1.,1.,dot(n,face)>=0.);}`
     : ''
 }
 let t=controls.x;let mode=controls.y;
 let age=fract(.36*t+hash(seed+3u));
 let phase=6.283185*hash(seed+4u)+t;
 let wave=select(age,.5-.5*cos(t*1.8),mode==2.);
 let travel=select(wave*(.24+.58*hash(seed+5u)),.0,mode==3.);
 let trail=p+n*(.01+travel)+vec3f(sin(phase),.6,cos(phase))*travel*travel;
 var pos=${displaced ? 'trail' : '(scene.model*vec4f(trail,1.)).xyz'};
 let picked=vec4f(scene.picked.xyz,select(0.,1.,scene.pickedNormal.z!=0.));
 let hit=select(scene.hit,picked,scene.effects.z==1.);
 let near=hit.w*exp(-2.8*distance(hit.xyz,pos));
 pos=mix(pos,hit.xyz,.85*near);
 let rel=pos-scene.camera[3].xyz;
 let depth=-dot(scene.camera[2].xyz,rel);
 let f=scene.proj;
 let clip=vec4f(dot(scene.camera[0].xyz,rel)*f.x,dot(scene.camera[1].xyz,rel)*f.y,(depth-f.z)*f.w,depth);
 let light=.58+.42*cos(vec3f(0.,1.8,3.8)+phase*.4+travel*4.);
 let fade=select(1.-age,1.,mode>1.);
 sparks[i]=Spark(clip,vec4f(light*(1.+near+controls.z)*fade,(.005+.006*hash(seed+6u))*(1.+controls.z)*controls.w));
}`;
const draw = `
struct V{@builtin(position) p:vec4f,@location(0) uv:vec2f,@location(1) rgb:vec3f}
@vertex fn vs(@builtin(vertex_index) id:u32,@location(0) center:vec4f,@location(1) color:vec4f)->V{
 let v=array<vec2f,6>(vec2f(-1.,-1.),vec2f(1.,-1.),vec2f(-1.,1.),vec2f(-1.,1.),vec2f(1.,-1.),vec2f(1.,1.))[id];
 return V(center+vec4f(v*color.a,0.,0.),v,color.rgb);
}
@fragment fn fs(v:V)->@location(0) vec4f{
 let k=pow(max(0.,1.-dot(v.uv,v.uv)),2.);
 return vec4f(v.rgb*k,k);
}`;
export class SurfaceParticles {
  private kernel: ComputeKernel;
  private params: GPUBuffer;
  private output: GPUBuffer;
  private group: GPUBindGroup;
  private pipelines = new Map<string, GPURenderPipeline>();
  private texture?: GPUTexture;
  readonly positions?: GPUTextureView;
  constructor(
    private engine: HaiyueEngine,
    uniform: GPUBuffer,
    vertices: GPUBuffer,
    indices: GPUBuffer,
    rows: number,
  ) {
    const d = engine.device;
    const layout: GPUBindGroupLayoutEntry[] = (
      ['uniform', 'read-only-storage', 'read-only-storage', 'storage', 'uniform'] as GPUBufferBindingType[]
    ).map((type, binding) => ({ binding, visibility: GPUShaderStage.COMPUTE, buffer: { type } }));
    if (rows) {
      this.texture = d.createTexture({
        size: [1024, rows],
        format: 'rgba32float',
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
      });
      this.positions = this.texture.createView();
      layout.push({ binding: 5, visibility: GPUShaderStage.COMPUTE, texture: { sampleType: 'unfilterable-float' } });
    }
    this.kernel = new ComputeKernel(engine, {
      label: 'ShaderLab surface particles',
      code: compute(!!rows),
      entryPoint: 'main',
      bindGroupLayoutEntries: layout,
    });
    this.params = d.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.output = d.createBuffer({ size: 16384 * 32, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.STORAGE });
    const entries: GPUBindGroupEntry[] = [uniform, vertices, indices, this.output, this.params].map(
      (buffer, binding) => ({ binding, resource: { buffer } }),
    );
    if (this.positions) entries.push({ binding: 5, resource: this.positions });
    this.group = this.kernel.createBindGroup(entries);
  }
  update(encoder: GPUCommandEncoder, time: number, mode: number, audio: number, size: number) {
    this.engine.device.queue.writeBuffer(this.params, 0, new Float32Array([time, mode, audio, size]));
    this.kernel.dispatch(encoder, this.group, 256);
  }
  render(pass: GPURenderPassEncoder, format: GPUTextureFormat, count: number) {
    const key = format + '/' + count;
    let pipeline = this.pipelines.get(key);
    if (!pipeline) {
      const d = this.engine.device,
        module = d.createShaderModule({ code: draw });
      pipeline = d.createRenderPipeline({
        layout: 'auto',
        vertex: {
          module,
          entryPoint: 'vs',
          buffers: [
            {
              arrayStride: 32,
              stepMode: 'instance',
              attributes: [
                { shaderLocation: 0, offset: 0, format: 'float32x4' },
                { shaderLocation: 1, offset: 16, format: 'float32x4' },
              ],
            },
          ],
        },
        fragment: {
          module,
          entryPoint: 'fs',
          targets: [
            {
              format,
              ...(format === 'rgba32float'
                ? {}
                : {
                    blend: {
                      color: { srcFactor: 'one', dstFactor: 'one' },
                      alpha: { operation: 'max', srcFactor: 'one', dstFactor: 'one' },
                    },
                  }),
            },
          ],
        },
        depthStencil: { format: 'depth24plus', depthWriteEnabled: false, depthCompare: 'less-equal' },
        multisample: { count },
      });
      this.pipelines.set(key, pipeline);
    }
    pass.setPipeline(pipeline);
    pass.setVertexBuffer(0, this.output);
    pass.draw(6, 16384);
  }
  destroy() {
    this.texture?.destroy();
    this.params.destroy();
    this.output.destroy();
    this.pipelines.clear();
  }
}
