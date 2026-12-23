import type {PortableManifest} from './portableEnginePackage.js';

const glslUniforms = `uniform vec3 iResolution;
uniform float iTime;
uniform float iTimeDelta;
uniform float iFrameRate;
uniform float iSampleRate;
uniform int iFrame;
uniform vec4 iMouse;
uniform vec3 iGyro;
uniform vec4 iDate;
uniform vec4 iParams[8];
uniform vec3 iChannelResolution[4];
uniform float iChannelTime[4];`;
const samplers = (hint = '') => Array.from({length: 4}, (_, i) => `uniform sampler2D iChannel${i}${hint};`).join('\n');

export function webglFragment(source: string, explicitOutput = true) {
  const output = explicitOutput ? 'slColor' : 'gl_FragColor';
  return `precision highp float;
precision highp int;
${glslUniforms}
${samplers()}
${explicitOutput ? 'out vec4 slColor;' : ''}
${source}
void main() { mainImage(${output}, gl_FragCoord.xy); }
`;
}

export function threeFiles(source: string, manifest: PortableManifest) {
  return {
    [manifest.shader]: webglFragment(source),
    'effect.mjs': `import * as THREE from 'three';

export async function loadShaderLabEffect(base = new URL('./', import.meta.url)) {
  async function load(file) {
    const response = await fetch(new URL(file, base));
    if (!response.ok) throw new Error('Failed to load ' + file);
    return response;
  }
  const manifest = await (await load('manifest.json')).json();
  if (manifest.format !== 'haiyue-shader-effect' || manifest.version !== 1 || manifest.target !== 'three') {
    throw new Error('Unsupported ShaderLab effect package');
  }
  const fragmentShader = await (await load(manifest.shader)).text();
  const loader = new THREE.TextureLoader();
  const black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  black.needsUpdate = true;
  const paths = [...new Set(manifest.channels.filter(Boolean))];
  const loaded = await Promise.allSettled(paths.map(file => loader.loadAsync(String(new URL(file, base)))));
  if (loaded.some(result => result.status === 'rejected')) {
    for (const result of loaded) if (result.status === 'fulfilled') result.value.dispose();
    black.dispose();
    throw new Error('Failed to load ShaderLab textures');
  }
  const textures = new Map(paths.map((path, index) => {
    const texture = loaded[index].value;
    texture.colorSpace = THREE.NoColorSpace;
    texture.minFilter = texture.magFilter = THREE.LinearFilter;
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.generateMipmaps = false;
    return [path, texture];
  }));
  const channels = manifest.channels.map(file => textures.get(file) || black);
  const uniforms = {
    iResolution: {value: new THREE.Vector3()}, iTime: {value: 0}, iTimeDelta: {value: 0},
    iFrame: {value: 0}, iFrameRate: {value: 0}, iSampleRate: {value: 44100},
    iGyro: {value: new THREE.Vector3()}, iMouse: {value: new THREE.Vector4()}, iDate: {value: new THREE.Vector4()},
    iParams: {value: manifest.parameterVectors.map(v => new THREE.Vector4(...v))},
    iChannelTime: {value: new Float32Array(4)},
    iChannelResolution: {value: channels.map((t, i) => manifest.channels[i] ? new THREE.Vector3(t.image.width, t.image.height, 1) : new THREE.Vector3())}
  };
  channels.forEach((texture, i) => { uniforms['iChannel' + i] = {value: texture}; });
  const material = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3, vertexShader: 'in vec3 position; void main() { gl_Position = vec4(position, 1.0); }',
    fragmentShader, uniforms, depthTest: false, depthWrite: false, blending: THREE.NoBlending
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1,-1,0, 3,-1,0, -1,3,0], 3));
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  const scene = new THREE.Scene(), camera = new THREE.Camera(), size = new THREE.Vector2();
  scene.add(mesh);
  let frame = 0, previousTime = 0;
  function render(renderer, seconds, target = null) {
    if (target) size.set(target.width, target.height);
    else renderer.getDrawingBufferSize(size);
    const delta = frame ? Math.max(0, seconds - previousTime) : 0;
    const date = new Date();
    uniforms.iResolution.value.set(size.x, size.y, 1);
    uniforms.iTime.value = seconds;
    uniforms.iTimeDelta.value = delta;
    uniforms.iFrame.value = frame++;
    uniforms.iFrameRate.value = delta > 0 ? 1 / delta : 0;
    uniforms.iDate.value.set(date.getFullYear(), date.getMonth() + 1, date.getDate(),
      date.getHours() * 3600 + date.getMinutes() * 60 + date.getSeconds() + date.getMilliseconds() / 1000);
    previousTime = seconds;
    const saved = renderer.getRenderTarget(), face = renderer.getActiveCubeFace(), level = renderer.getActiveMipmapLevel();
    try {
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
    } finally {
      renderer.setRenderTarget(saved, face, level);
    }
  }
  function dispose() {
    geometry.dispose();
    material.dispose();
    textures.forEach(texture => texture.dispose());
    black.dispose();
  }
  return {manifest, material, uniforms, render, dispose};
}
`,
    'index.html': `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>ShaderLab effect</title>
<style>body{margin:0;background:#111;color:white;font:16px system-ui}canvas{display:block;width:100%;height:100dvh;touch-action:none}p{margin:16px}</style>
<script type="importmap">{"imports":{"three":"https://cdn.jsdelivr.net/npm/three@0.185.1/build/three.module.js"}}</script>
<p id="status" role="status">Loading effect…</p>
<script type="module">
import * as THREE from 'three';
import { loadShaderLabEffect } from './effect.mjs';
const status = document.getElementById('status');
try {
  const effect = await loadShaderLabEffect();
  const renderer = new THREE.WebGLRenderer();
  const canvas = renderer.domElement, mouse = effect.uniforms.iMouse.value;
  function resize() {
    renderer.setPixelRatio(devicePixelRatio);
    renderer.setSize(window.innerWidth, window.innerHeight, false);
  }
  resize();
  window.addEventListener('resize', resize);
  function pointer(event) {
    const rect = canvas.getBoundingClientRect();
    mouse.x = (event.clientX - rect.left) * canvas.width / rect.width;
    mouse.y = (rect.bottom - event.clientY) * canvas.height / rect.height;
    if (event.type === 'pointerdown') {
      canvas.setPointerCapture(event.pointerId);
      mouse.z = Math.max(0.001, mouse.x);
      mouse.w = Math.max(0.001, mouse.y);
    } else if (event.type === 'pointerup' || event.type === 'pointercancel') {
      mouse.z = -Math.abs(mouse.z);
      mouse.w = -Math.abs(mouse.w);
    }
  }
  for (const event of ['pointermove','pointerdown','pointerup','pointercancel']) canvas.addEventListener(event, pointer);
  status.replaceWith(canvas);
  document.title = effect.manifest.name;
  const start = performance.now();
  renderer.setAnimationLoop(time => effect.render(renderer, (time - start) / 1000));
} catch (error) {
  status.textContent = String(error);
}
</script></html>
`,
    'README.md': `# Three.js · WebGL 2

解压后用静态 HTTP 服务打开 index.html。示例通过 CDN 加载 three@0.185.1。
要接入已有项目，请安装相同版本的 three，再导入 effect.mjs 的 loadShaderLabEffect()。
每帧调用 effect.render(renderer, timeInSeconds)。也可传入 WebGLRenderTarget 作为第三个参数，使用 target.texture。
uniforms.iParams.value 对应 8 个 vec4 参数槽，uniforms.iMouse.value 接受左下角为原点的像素坐标。
卸载时停止更新并调用 effect.dispose()。

Serve this folder over HTTP and open index.html. Import loadShaderLabEffect from effect.mjs in an existing Three.js project.
The sample uses WebGLRenderer and Three.js 0.185.1.
`
  };
}

export function godotFiles(source: string, manifest: PortableManifest, folder: string) {
  const params = manifest.parameterVectors.map(v => 'Vector4(' + v.join(', ') + ')').join(', ');
  const textures = manifest.channels.flatMap((path, i) => path ?
    [`\t_bind_texture(${i}, preload("res://${folder}/${path}"))`] : []).join('\n');
  return {
    [manifest.shader]: `shader_type canvas_item;
render_mode unshaded, blend_disabled;
${glslUniforms}
${samplers(' : hint_default_black, filter_linear, repeat_enable')}
${source}
void fragment() {
  vec4 result;
  mainImage(result, vec2(UV.x, 1.0 - UV.y) * iResolution.xy);
  COLOR = result;
}
`,
    'effect.gd': `extends ColorRect

@onready var effect := material as ShaderMaterial
var elapsed := 0.0
var frame := 0
var mouse := Vector4.ZERO
var dimensions := PackedVector3Array([Vector3.ZERO, Vector3.ZERO, Vector3.ZERO, Vector3.ZERO])

func _ready() -> void:
${textures ? textures + '\n' : ''}\teffect.set_shader_parameter("iParams", PackedVector4Array([${params}]))
\teffect.set_shader_parameter("iChannelResolution", dimensions)
\teffect.set_shader_parameter("iChannelTime", PackedFloat32Array([0, 0, 0, 0]))
\teffect.set_shader_parameter("iSampleRate", 44100.0)
\t_update_uniforms(0.0)

func _bind_texture(index: int, texture: Texture2D) -> void:
\teffect.set_shader_parameter("iChannel" + str(index), texture)
\tdimensions[index] = Vector3(texture.get_width(), texture.get_height(), 1)

func _process(delta: float) -> void:
\telapsed += delta
\tframe += 1
\t_update_uniforms(delta)

func _update_uniforms(delta: float) -> void:
\tvar now := Time.get_datetime_dict_from_system()
\tvar seconds: float = now.hour * 3600.0 + now.minute * 60.0 + now.second
\teffect.set_shader_parameter("iResolution", Vector3(maxf(size.x, 1.0), maxf(size.y, 1.0), 1.0))
\teffect.set_shader_parameter("iTime", elapsed)
\teffect.set_shader_parameter("iTimeDelta", delta)
\teffect.set_shader_parameter("iFrame", frame)
\teffect.set_shader_parameter("iFrameRate", 1.0 / delta if delta > 0.0 else 0.0)
\teffect.set_shader_parameter("iMouse", mouse)
\teffect.set_shader_parameter("iDate", Vector4(now.year, now.month, now.day, seconds))

func _gui_input(event: InputEvent) -> void:
\tif event is InputEventMouse:
\t\tmouse.x = event.position.x
\t\tmouse.y = size.y - event.position.y
\tif event is InputEventMouseButton and event.button_index == MOUSE_BUTTON_LEFT:
\t\tif event.pressed:
\t\t\tmouse.z = maxf(mouse.x, 0.001)
\t\t\tmouse.w = maxf(mouse.y, 0.001)
\t\telse:
\t\t\tmouse.z = -absf(mouse.z)
\t\t\tmouse.w = -absf(mouse.w)
`,
    'effect.tscn': `[gd_scene load_steps=4 format=3]
[ext_resource type="Shader" path="res://${folder}/effect.gdshader" id="1"]
[ext_resource type="Script" path="res://${folder}/effect.gd" id="2"]

[sub_resource type="ShaderMaterial" id="ShaderMaterial_effect"]
resource_local_to_scene = true
shader = ExtResource("1")

[node name="ShaderLabEffect" type="ColorRect"]
material = SubResource("ShaderMaterial_effect")
anchors_preset = 15
anchor_right = 1.0
anchor_bottom = 1.0
grow_horizontal = 2
grow_vertical = 2
script = ExtResource("2")
`,
    'README.md': `# Godot 4

把 ZIP 中的 shaderlab 目录复制到 Godot 项目根目录，保留其原路径。
打开 res://${folder}/effect.tscn 并运行当前场景，或者将它拖入已有场景。
它包含 ShaderMaterial、通道纹理和负责每帧更新内置变量的脚本。

Copy shaderlab into a Godot 4 project and open res://${folder}/effect.tscn.
You can also instance the scene in your UI. Keep the resource paths intact.
`
  };
}

export function unityFiles(source: string, manifest: PortableManifest, folder: string) {
  const tag = folder.slice('shaderlab/sl-'.length);
  const className = 'ShaderLabEffect_' + tag.replace(/_/g, '_u').replace(/-/g, '_h');
  const shaderName = 'ShaderLab/' + tag + '/Effect';
  const channels = Array.from({length: 4}, (_, i) => i);
  const load = manifest.channels.flatMap((file, i) => file ?
    [`            material.SetTexture("iChannel${i}", ImportTexture("${file}", material));`] : []).join('\n');
  const values = manifest.parameterVectors.map(v => 'new Vector4(' + v.map(x => x + 'f').join(', ') + ')');
  return {
    [manifest.shader]: `Shader "${shaderName}" {
  Properties {
${channels.map(i => `    iChannel${i} ("iChannel${i}", 2D) = "black" {}`).join('\n')}
  }
  SubShader {
    Tags { "RenderPipeline" = "UniversalPipeline" "RenderType" = "Opaque" }
    Pass {
      Cull Off
      HLSLPROGRAM
      #pragma target 4.0
      #pragma vertex SLVertex
      #pragma fragment SLFragment
      #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
      #include "Effect.hlsl"
      struct SLAttributes { float4 positionOS : POSITION; float2 uv : TEXCOORD0; };
      struct SLVaryings { float4 positionCS : SV_POSITION; float2 uv : TEXCOORD0; };
      SLVaryings SLVertex(SLAttributes input) {
        SLVaryings output;
        output.positionCS = TransformObjectToHClip(input.positionOS.xyz);
        output.uv = input.uv;
        return output;
      }
      float4 SLFragment(SLVaryings input) : SV_Target {
        return mainImage(input.uv * iResolution.xy);
      }
      ENDHLSL
    }
  }
}
`,
    'Effect.hlsl': `CBUFFER_START(UnityPerMaterial)
float3 iResolution;
float3 iGyro;
float iTime, iTimeDelta, iFrameRate, iSampleRate;
int iFrame;
float4 iMouse, iDate, iParams[8];
float3 iChannelResolution[4];
float iChannelTime[4];
CBUFFER_END
SamplerState shaderlab_linear_repeat_sampler;
#define iSampler shaderlab_linear_repeat_sampler
${channels.map(i => `Texture2D<float4> iChannel${i};
float4 channel${i}(float2 uv) { return iChannel${i}.SampleLevel(iSampler, float2(uv.x, 1.0 - uv.y), 0.0); }`).join('\n')}
${source}
`,
    [className + '.cs']: `using System;
using UnityEngine;
#if UNITY_EDITOR
using UnityEditor;
using System.IO;
#endif

[DisallowMultipleComponent]
public sealed class ${className} : MonoBehaviour {
    public Vector2Int resolution = new Vector2Int(${manifest.width}, ${manifest.height});
    public Vector4[] parameters = { ${values.join(', ')} };
    public Vector4 mouse;

    private MaterialPropertyBlock block;
    private readonly Vector4[] dimensions = new Vector4[4];
    private readonly float[] channelTimes = new float[4];
    private Renderer surface;
    private int frame;
    private float elapsed;

    private void OnEnable() {
        surface = GetComponent<Renderer>();
        block ??= new MaterialPropertyBlock();
        frame = 0;
        elapsed = 0;
        UpdateMaterial(0);
    }

    private void Update() {
        elapsed += Time.deltaTime;
        frame++;
        UpdateMaterial(Time.deltaTime);
    }

    private void UpdateMaterial(float delta) {
        if (surface == null || surface.sharedMaterial == null || parameters == null || parameters.Length != 8) return;
        surface.GetPropertyBlock(block);
        block.SetVector("iResolution", new Vector4(Mathf.Max(resolution.x, 1), Mathf.Max(resolution.y, 1), 1, 0));
        block.SetFloat("iTime", elapsed);
        block.SetFloat("iTimeDelta", delta);
        block.SetInteger("iFrame", frame);
        block.SetFloat("iFrameRate", delta > 0 ? 1 / delta : 0);
        block.SetFloat("iSampleRate", 44100);
        block.SetVector("iMouse", mouse);
        var now = DateTime.Now;
        block.SetVector("iDate", new Vector4(now.Year, now.Month, now.Day, (float)now.TimeOfDay.TotalSeconds));
        for (var i = 0; i < dimensions.Length; i++) {
            var texture = surface.sharedMaterial.GetTexture("iChannel" + i);
            dimensions[i] = texture == null ? Vector4.zero : new Vector4(texture.width, texture.height, 1, 0);
        }
        block.SetVectorArray("iChannelResolution", dimensions);
        block.SetFloatArray("iChannelTime", channelTimes);
        block.SetVectorArray("iParams", parameters);
        surface.SetPropertyBlock(block);
    }

#if UNITY_EDITOR
    [MenuItem("GameObject/ShaderLab/Create ${tag} Effect")]
    private static void CreateEffect(MenuCommand command) {
        const string folder = "Assets/${folder}";
        var shader = AssetDatabase.LoadAssetAtPath<Shader>(folder + "/Effect.shader");
        if (shader == null) throw new InvalidOperationException("Restore the effect folder to " + folder);
        var material = new Material(shader);
        var targetPath = AssetDatabase.GenerateUniqueAssetPath(folder + "/Effect.mat");
        AssetDatabase.CreateAsset(material, targetPath);
        try {
${load || '            // This effect has no static textures.'}
            EditorUtility.SetDirty(material);
            AssetDatabase.SaveAssets();
        } catch {
            AssetDatabase.DeleteAsset(targetPath);
            throw;
        }

        var quad = GameObject.CreatePrimitive(PrimitiveType.Quad);
        quad.name = "ShaderLab ${tag}";
        GameObjectUtility.SetParentAndAlign(quad, command.context as GameObject);
        quad.transform.localScale = new Vector3(${manifest.width}.0f / ${manifest.height}.0f, 1, 1);
        quad.GetComponent<Renderer>().sharedMaterial = material;
        quad.AddComponent<${className}>();
        Undo.RegisterCreatedObjectUndo(quad, "Create ShaderLab Effect");
        Selection.activeObject = quad;
    }

    private static Texture2D ImportTexture(string path, Material material) {
        var bytes = File.ReadAllBytes(Path.Combine(Application.dataPath, "${folder}", path));
        var texture = new Texture2D(2, 2, TextureFormat.RGBA32, false, true);
        try {
            if (!ImageConversion.LoadImage(texture, bytes)) throw new InvalidOperationException("Cannot decode " + path);
            var pixels = texture.GetPixels32();
            for (var y = 0; y < texture.height / 2; y++) {
                for (var x = 0; x < texture.width; x++) {
                    var a = y * texture.width + x;
                    var b = (texture.height - 1 - y) * texture.width + x;
                    (pixels[a], pixels[b]) = (pixels[b], pixels[a]);
                }
            }
            texture.SetPixels32(pixels);
            texture.Apply(false, true);
            texture.name = Path.GetFileNameWithoutExtension(path);
            texture.wrapMode = TextureWrapMode.Repeat;
            texture.filterMode = FilterMode.Bilinear;
            AssetDatabase.AddObjectToAsset(texture, material);
            return texture;
        } catch {
            DestroyImmediate(texture);
            throw;
        }
    }
#endif
}
`,
    'README.md': `# Unity 6 · URP

把 ZIP 中的 Assets 目录合并到 Unity 6 URP 项目，等待脚本和 Shader 编译。
在 GameObject → ShaderLab → Create ${tag} Effect 创建预览平面和已经绑定纹理的材质。
将平面放入相机视野并进入 Play 模式。组件上的 resolution 和 parameters 可调整。
作品读取鼠标时，把左下角为原点的像素坐标和按下位置写入组件的 mouse 字段。

Merge Assets into a Unity 6 URP project, then use GameObject → ShaderLab → Create ${tag} Effect.
The command creates the preview quad, material and native textures. Start Play mode to animate it.
`
  };
}
