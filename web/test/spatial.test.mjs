import test from 'node:test';
import assert from 'node:assert/strict';
import { modelBaseColor, parseMesh } from '../dist/glb.js';
import { importModel, readModelFiles } from '../dist/modelImport.js';
import { sceneHit, sceneUV } from '../dist/scenePointer.js';
import { exportPlan } from '../dist/exportPlan.js';
import { spatialMode, withSpatialMode, spatialTargetSpec } from '../dist/spatialShader.js';
import { spatialExamples, spatialLessons } from '../dist/spatialExamples.js';
import { passOf, validateProject } from '../dist/model.js';
import { engineExportIssues } from '../../shared/dist/domain/engineExport.js';

const bytes = (text) => new TextEncoder().encode(text).buffer;
const vertices = 'v 2 0 0\nv 4 0 0\nv 4 2 0\nv 2 2 0\n';
const binary = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
const doc = {
  asset: { version: '2.0' },
  buffers: [{ byteLength: 36, uri: 'folder/mesh%20A.bin' }],
  bufferViews: [{ buffer: 0, byteLength: 36 }],
  accessors: [{ bufferView: 0, componentType: 5126, type: 'VEC3', count: 3 }],
  meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
};
test('OBJ negative indices, polygon triangulation, missing normals and UV projection survive GLB reload', async () => {
  const raw = await importModel(bytes(vertices + 'f -4 -3 -2 -1'));
  const mesh = parseMesh(await importModel(raw));
  assert.deepEqual([...mesh.indices], [0, 1, 2, 0, 2, 3]);
  assert.deepEqual([...mesh.positions], [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]);
  assert.deepEqual([...mesh.textureCoordinates[0].data], [0, 1, 1, 1, 1, 0, 0, 0]);
  assert.deepEqual([...mesh.normals], [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]);
});
test('OBJ preserves supplied seam UV, normals, and rejects bad indices and non-finite inputs', async () => {
  const raw = await importModel(bytes(vertices + 'vt .25 .75\nvn 0 1 0\nf 1/1/1 2/1/1 3/1/1'));
  const mesh = parseMesh(raw);
  assert.deepEqual([...mesh.textureCoordinates[0].data.slice(0, 2)], [0.25, 0.25]);
  assert.equal(mesh.normals[1], 1);
  for (const code of ['f 1 2 0', 'f 1 2 8', 'f 1 2 -5', 'v NaN 3 4', 'f 1 2'])
    await assert.rejects(importModel(bytes(vertices + code)));
});
test('glTF reads only explicitly selected sidecars and handles embedded base64', async () => {
  const file = new File([JSON.stringify(doc)], 'test.gltf');
  const bin = new File([binary], 'mesh A.bin');
  const result = await readModelFiles([bin, file]);
  assert.equal(parseMesh(result).indices.length, 3);
  await assert.rejects(readModelFiles([file]), /mesh A.bin/);
  await assert.rejects(readModelFiles([bin, file, bin]), /mesh A.bin/);
  await assert.rejects(readModelFiles([bin, file, file]), /一个/);
  const embedded = structuredClone(doc);
  embedded.buffers[0].uri = 'data:application/octet-stream;base64,' + Buffer.from(binary.buffer).toString('base64');
  assert.deepEqual(parseMesh(await importModel(bytes(JSON.stringify(embedded)))), parseMesh(result));
  embedded.bufferViews[0].byteOffset = 1;
  await assert.rejects(importModel(bytes(JSON.stringify(embedded))), /范围/);
});
test('glTF can carry a local base color texture without binding or fetching it', async () => {
  const data = structuredClone(doc);
  data.images = [{ uri: 'a.png' }];
  data.materials = [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }];
  data.textures = [{ source: 0 }];
  const png = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10);
  const glb = await readModelFiles([
    new File([JSON.stringify(data)], 'a.gltf'),
    new File([binary], 'mesh A.bin'),
    new File([png], 'a.png'),
  ]);
  assert.deepEqual(modelBaseColor(glb), { mime: 'image/png', bytes: png });
  assert.equal(parseMesh(glb).indices.length, 3);
});
test('spatial templates round trip through project validation and reject incompatible flat exports', () => {
  const examples = spatialExamples();
  assert.equal(new Set(examples.map((e) => e.id)).size, 24);
  const lessons = spatialLessons();
  assert.equal(lessons.length, 3);
  for (const p of [...examples.map((e) => e.project), ...lessons]) {
    const project = validateProject(JSON.parse(JSON.stringify(p)));
    assert.equal(project.preview.mode, 'scene');
    const code = passOf(project, 'image').code;
    assert.ok(spatialMode(code));
    assert.match(engineExportIssues(project).join(' '), /Surface/);
    const image = withSpatialMode(code, 'image');
    assert.equal(spatialMode(image), undefined);
    assert.equal(withSpatialMode(withSpatialMode(image, 'volume'), 'surface'), withSpatialMode(image, 'surface'));
  }
});

test('mixed faces keep authored attributes and generate only the missing UVs and normals', async () => {
  const mesh = parseMesh(await importModel(bytes(vertices + 'vt .2 .3\nvn 0 1 0\nf 1/1/1 2/1/1 3/1/1\nf 1 3 4')));
  assert.deepEqual([...mesh.normals.slice(0, 3)], [0, 1, 0]);
  assert.deepEqual([...mesh.normals.slice(-3)], [0, 0, 1]);
  const uv = mesh.textureCoordinates[0].data;
  assert.deepEqual([...uv.slice(0, 2)], Array.from(Float32Array.of(0.2, 0.7)));
  assert.deepEqual([...uv.slice(-2)], [0, 0]);
});
test('a sidecar cannot contribute bytes outside its declared buffer', async () => {
  const packed = async (data) => importModel(bytes(JSON.stringify(doc)), async () => data.buffer);
  assert.deepEqual(await packed(new Float32Array([...binary, 17, 18, 19])), await packed(binary));
  await assert.rejects(packed(new Float32Array(8)));
});
test('large indexed meshes match linear nearest hits, refresh on camera changes and reuse UV queries', () => {
  const positions = new Float32Array([-1, -1, -1, 1, -1, -1, 0, 1, -1, -1, -1, 0, 1, -1, 0, 0, 1, 0]);
  const small = {
    positions,
    indices: new Uint32Array([0, 1, 2, 3, 4, 5]),
    textureCoordinateLayout: [0],
    textureCoordinates: new Map([[0, new Float32Array([0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0.5, 1])]]),
  };
  const large = { ...small, indices: Uint32Array.from({ length: 6 * 2500 }, (_, i) => i % 6) };
  const camera = { localMatrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 3, 1] },
    lens = { fov: Math.PI / 4, near: 0.1, far: 100 };
  const hit = (g) => sceneHit(g, camera, lens, 1, 0.5, 0.5);
  const first = hit(large);
  assert.deepEqual(first, hit(small));
  assert.deepEqual(first.point, [0, 0, 0]);
  const uv = sceneUV(large, camera, lens, 1, 0.5, 0.5);
  uv[0] = -1;
  assert.equal(hit(large), first);
  assert.deepEqual(first.uv, [0.5, 0.5]);
  camera.localMatrix[12] = 3;
  assert.equal(hit(large), undefined);
  camera.localMatrix[12] = 0;
  lens.far = 2;
  assert.equal(hit(large), undefined);
});
test('spatial export accounts for depth, HDR, rounded bloom and mobile double buffering', () => {
  const spec = { width: 4096, height: 2048, fps: 30 };
  assert.deepEqual(spatialTargetSpec(5, 7, 'volume'), { smallWidth: 2, smallHeight: 2, bytes: 452 });
  assert.equal(spatialTargetSpec(5, 7, 'surface').bytes, 140);
  assert.equal(spatialTargetSpec(5, 7, 'volume', { msaa: true, rear: true }).bytes, 2132);
  const image = passOf(spatialLessons()[0], 'image');
  const plan = (mode, mobile = false) =>
    exportPlan([{ ...image, code: withSpatialMode(image.code, mode) }], spec, 0, 'rgba16float', mobile).targetMiB;
  assert.equal(plan('image'), 32);
  assert.equal(plan('surface'), 64);
  assert.equal(plan('volume'), 132);
  assert.equal(plan('volume', true), 164);
});

test('glTF primitives without normals leave authored normals on their neighbors intact', async () => {
  const mixed = structuredClone(doc);
  mixed.buffers[0].byteLength = 72;
  mixed.bufferViews.push({ buffer: 0, byteOffset: 36, byteLength: 36 });
  mixed.accessors.push({ ...mixed.accessors[0], bufferView: 1 });
  mixed.meshes[0].primitives.unshift({ attributes: { POSITION: 0, NORMAL: 1 } });
  const data = new Float32Array([...binary, 0, 1, 0, 0, 1, 0, 0, 1, 0]);
  const glb = await importModel(bytes(JSON.stringify(mixed)), async () => data.buffer);
  assert.deepEqual([...parseMesh(glb).normals], [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 0, 0, 1]);
});

test('STL ASCII/binary, PLY vertex colors and polygon indices survive the GLB bridge', async () => {
  const ascii = bytes(
    'solid part\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid part',
  );
  const bin = new ArrayBuffer(134);
  new DataView(bin).setUint32(80, 1, true);
  new Float32Array(bin, 84, 12).set([0, 0, 1, ...binary]);
  assert.deepEqual(parseMesh(await importModel(ascii)), parseMesh(await importModel(bin)));
  const ply = bytes(
    'ply\nformat ascii 1.0\nelement vertex 4\nproperty float x\nproperty float y\nproperty float z\nproperty uchar red\nproperty uchar green\nproperty uchar blue\nelement face 1\nproperty list uchar int vertex_indices\nend_header\n0 0 0 255 0 0\n1 0 0 0 255 0\n1 1 0 0 0 255\n0 1 0 255 255 0\n4 0 1 2 3',
  );
  const output = parseMesh(await importModel(ply));
  assert.deepEqual(Array.from(output.indices), [0, 1, 2, 0, 2, 3]);
  assert.deepEqual([...output.extra.slice(0, 4)], [1, 0, 0, 1]);
  await assert.rejects(importModel(ply.slice(0, -1)));
});
test('OBJ material assignments and local texture attachments remain selectable per part', async () => {
  const input = vertices + 'mtllib object.mtl\nusemtl blue\nf 1 2 3\nusemtl red\nf 1 3 4';
  const files = {
    'object.mtl': bytes('newmtl blue\nKd 0 0 1\nnewmtl red\nKd 1 0 0\nmap_Kd color.png'),
    'color.png': Uint8Array.of(1, 2, 3, 4).buffer,
  };
  const packed = await importModel(bytes(input), async (name) => files[name]);
  const { extra, indices } = parseMesh(packed);
  assert.equal(extra[indices[0] * 12 + 2], 1);
  assert.equal(extra[indices[3] * 12 + 10], 1);
  assert.equal(extra[indices[3] * 12 + 11], 1);
  assert.deepEqual([...modelBaseColor(packed, 1).bytes], [1, 2, 3, 4]);
  assert.equal(modelBaseColor(packed, 0), undefined);
});
test('Draco and Meshopt compressed triangles unpack locally and can be reopened without a decoder', async () => {
  // A single XYZ triangle encoded with the official encoders, no third-party artwork.
  const cases = [
    [
      'KHR_draco_mesh_compression',
      'RFJBQ08CAgEBAAAAAwEAAQAAAQf/AREB/wAAAQAJAwAAAAAAgD8AAAAAAAAAAAAAAAAAAIA/AAAAAAAAAAAAAAAAAAAAAA==',
    ],
    [
      'EXT_meshopt_compression',
      'oAAAATwAAAD//wE8AAAAfn0AAAEMAAAA/wEMAAAAfgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==',
    ],
  ];
  for (const [kind, source] of cases) {
    const file = structuredClone(doc),
      data = Uint8Array.from(Buffer.from(source, 'base64'));
    file.extensionsRequired = [kind];
    file.buffers[0].byteLength = data.length;
    if (kind.startsWith('KHR')) {
      file.bufferViews[0].byteLength = data.length;
      file.meshes[0].primitives[0].extensions = { [kind]: { bufferView: 0, attributes: { POSITION: 0 } } };
      delete file.accessors[0].bufferView;
    } else {
      file.buffers.push({ byteLength: 36 });
      Object.assign(file.bufferViews[0], {
        buffer: 1,
        byteStride: 12,
        extensions: { [kind]: { buffer: 0, byteLength: data.length, byteStride: 12, count: 3, mode: 'ATTRIBUTES' } },
      });
    }
    const decoded = await importModel(bytes(JSON.stringify(file)), async () => data.buffer);
    const mesh = parseMesh(await importModel(decoded));
    assert.equal(mesh.indices.length, 3);
    assert.deepEqual([...mesh.positions].sort(), [-1, -1, -1, -1, 0, 0, 0, 1, 1]);
  }
});
test('ZIP imports one model and refuses ambiguous archives and unsafe paths', async () => {
  async function zip(names) {
    const { FrameArchive } = await import('../../shared/dist/domain/sharing.js');
    const archive = new FrameArchive();
    for (const name of names) archive.add(name, new Uint8Array(bytes(vertices + 'f 1 2 3')));
    return archive.finish().slice().buffer;
  }
  assert.equal(parseMesh(await importModel(await zip(['files/a.obj']))).indices.length, 3);
  await assert.rejects(importModel(await zip(['a.obj', 'b.obj'])));
  await assert.rejects(importModel(await zip(['../a.obj'])));
});

test('model transforms retain the source mesh, UV1, authored tangents, vertex colors and submesh boundaries', async () => {
  const { readMesh, styledMesh, defaults } = await import('../dist/meshTools.js');
  const { options } = await import('../dist/sceneStyle.js');
  const { attributes } = await import('../dist/meshInfo.js');
  const data = structuredClone(doc);
  const positions = [...binary],
    uv = [0, 0.25, 0.5, 0.5, 1, 1],
    colors = [1, 0, 0, 0, 1, 0, 0, 0, 1],
    tangents = Array(3).fill([1, 0, 0, 1]).flat();
  const all = new Float32Array([...positions, ...uv, ...colors, ...tangents]);
  data.buffers[0].byteLength = all.byteLength;
  for (const [off, len, type] of [
    [36, 24, 'VEC2'],
    [60, 36, 'VEC3'],
    [96, 48, 'VEC4'],
  ]) {
    data.accessors.push({ bufferView: data.bufferViews.length, componentType: 5126, type, count: 3 });
    data.bufferViews.push({ buffer: 0, byteOffset: off, byteLength: len });
  }
  const prim = data.meshes[0].primitives[0];
  Object.assign(prim.attributes, { TEXCOORD_1: 1, COLOR_0: 2, TANGENT: 3 });
  data.meshes[0].primitives.push({ ...prim, material: 1 });
  const original = readMesh(await importModel(bytes(JSON.stringify(data)), async () => all.buffer));
  const next = styledMesh(original, defaults, options({ material: 1, projection: 1, x: 2, scale: 0.5, normals: 1 }));
  assert.deepEqual([...original.positions.slice(0, 3)], [-1, -1, 0]);
  assert.equal(next.positions, original.positions);
  const { worldPoint } = await import('../dist/meshInfo.js');
  assert.deepEqual(worldPoint(attributes.get(next).matrix, next.positions), [1.5, -0.5, 0]);
  assert.equal(styledMesh(original, defaults, options({ material: 1, projection: 1, x: 3, normals: 1 }), next), next);
  assert.deepEqual([...next.indices], [5, 4, 3]);
  assert.equal(next.textureCoordinates.get(0)[1], 0.25);
  assert.deepEqual([...attributes.get(next).extra.slice(0, 8)], [1, 0, 0, 1, 1, 0, 0, 1]);
  assert.throws(() => styledMesh(original, defaults, options({ material: 3 })));
});

test('OBJ missing optional material still imports the geometry and reports sampled degenerates', async () => {
  const { describeModel } = await import('../dist/preparedModel.js');
  const raw = await readModelFiles([new File(['mtllib lost.mtl\n' + vertices + 'f 1 2 3\nf 1 1 2'], 'prop.obj')]);
  assert.equal(parseMesh(raw).indices.length, 6);
  assert.match(describeModel(raw), /退化/);
});
test('signed normalized glTF normals and guide geometry survive import', async () => {
  const { guideLines } = await import('../dist/spatialGuides.js');
  const info = structuredClone(doc);
  const blob = new Uint8Array(45);
  blob.set(new Uint8Array(binary.buffer));
  blob.set([0, 0, 128, 0, 0, 128, 0, 0, 128], 36);
  info.buffers[0].byteLength = 45;
  info.bufferViews.push({ buffer: 0, byteOffset: 36, byteLength: 9 });
  info.accessors.push({ bufferView: 1, componentType: 5120, normalized: true, type: 'VEC3', count: 3 });
  info.meshes[0].primitives[0].attributes.NORMAL = 1;
  const mesh = parseMesh(await importModel(bytes(JSON.stringify(info)), async () => blob.buffer));
  assert.equal(mesh.normals[2], -1);
  const bounds = new Float32Array([-1, -1, 0, 0, 1, 1, 0, 0]);
  assert.equal(guideLines(10, mesh, bounds).length, 12 * 12);
  assert.equal(guideLines(9, mesh, bounds).length, 3 * 12);
  assert.equal(guideLines(11, mesh, bounds).length, 3 * 12);
  assert.ok(guideLines(8, mesh, bounds).every(Number.isFinite));
});

test('multi-material OBJ only counts referenced vertices, shared material names stay selectable', async () => {
  const { meshChoices } = await import('../dist/preparedModel.js');
  let obj = '',
    faces = '';
  for (let k = 0; k < 16; k++) {
    const i = k * 3 + 1;
    obj += 'v ' + k + ' 0 0\nv ' + k + ' 1 0\nv ' + (k + 0.2) + ' 1 0\n';
    faces += 'usemtl layer' + k + '\nf ' + i + ' ' + (i + 1) + ' ' + (i + 2) + '\n';
  }
  const data = await importModel(bytes(obj + faces));
  const mesh = parseMesh(data);
  assert.equal(mesh.positions.length / 3, 48);
  assert.equal(mesh.indices.length, 48);
  assert.match(meshChoices(data).part[16], /layer15/);
  assert.equal(mesh.extra[47 * 12 + 10], 15);
});
test('ZIP uses model and MTL relative paths before fallback to a unique basename', async () => {
  const { FrameArchive } = await import('../../shared/dist/domain/sharing.js');
  const z = new FrameArchive();
  z.add('models/main.obj', new Uint8Array(bytes(vertices + 'mtllib materials/a.mtl\nusemtl stone\nf 1 2 3')));
  z.add('models/materials/a.mtl', new Uint8Array(bytes('newmtl stone\nmap_Kd ../rock/white.png')));
  z.add('models/rock/white.png', Uint8Array.of(1, 2, 3, 4));
  z.add('models/other/white.png', Uint8Array.of(9, 8, 7, 6));
  const packed = await importModel(z.finish().slice().buffer);
  assert.deepEqual([...modelBaseColor(packed).bytes], [1, 2, 3, 4]);
});
test('model matrix, inverse picking, triangle identity, and fit share the same local geometry', async () => {
  const { readMesh, styledMesh, defaults, fitGeometry } = await import('../dist/meshTools.js');
  const { options } = await import('../dist/sceneStyle.js');
  const { CartesianTransform3D } = await import('@haiyue/engine');
  const base = readMesh(await importModel(bytes(vertices + 'f 1 2 3 4'))),
    pose = new CartesianTransform3D();
  let g = styledMesh(base, defaults, options({ x: 0.5, scale: 0.25, rz: 45 }), undefined, pose);
  const camera = { localMatrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 3, 1] },
    lens = { near: 0.01, far: 100, fov: Math.PI / 2 };
  assert.equal(pose.localMatrix[12], 0.5);
  assert.equal(g.positions, base.positions);
  assert.equal(g.indices, base.indices);
  assert.equal(sceneHit(g, camera, lens, 1, 0.5, 0.5), undefined);
  const hit = sceneHit(g, camera, lens, 1, 0.5 + 0.5 / 6, 0.5);
  assert.equal(hit.part, 0);
  assert.ok(Math.abs(hit.uv[0] - 0.5) < 1e-5);
  assert.ok(Math.abs(hit.point[0] - 0.5) < 1e-5);
  assert.ok(Math.abs(fitGeometry(g, lens.fov, 1).target[0] - 0.5) < 1e-5);
  const moved = styledMesh(base, defaults, options({ scale: 0.5 }), g, pose);
  assert.equal(moved, g);
  assert.ok(sceneHit(moved, camera, lens, 1, 0.5, 0.5));
});
test('Haiyue QEM retains secondary attributes and caches simplified geometry', async () => {
  const { extraMesh, styledMesh, defaults } = await import('../dist/meshTools.js');
  const { options } = await import('../dist/sceneStyle.js');
  const { attributes } = await import('../dist/meshInfo.js');
  const cylinder = extraMesh('capsule');
  const extra = new Float32Array(cylinder.vertexCount * 12);
  for (let i = 0; i < cylinder.vertexCount; i++) extra[i * 12 + 10] = 3;
  attributes.set(cylinder, { extra });
  const g = styledMesh(cylinder, defaults, options({ detail: 2 }));
  assert.ok(g.indices.length < cylinder.indices.length);
  assert.equal(attributes.get(g).extra.length, g.vertexCount * 12);
  assert.equal(attributes.get(g).extra[10], 3);
  assert.equal(styledMesh(cylinder, defaults, options({ detail: 2 })), g);
});
test('camera keyframes preserve endpoints and return exactly on the loop', async () => {
  const { cameraFrame } = await import('../dist/cameraTrack.js');
  const { sceneView } = await import('../dist/sceneStyle.js');
  const path = { start: [3, 0, 1, 45], end: [7, 2, 1, 90], keys: [[5, 1, 1, 60]], duration: 8, curve: 1 };
  assert.deepEqual(sceneView({ path }).path, path);
  assert.deepEqual(cameraFrame(path, 2), path.keys[0]);
  assert.deepEqual(cameraFrame(path, 4), path.end);
  assert.deepEqual(cameraFrame(path, 6), path.keys[0]);
  assert.deepEqual(cameraFrame(path, 8), path.start);
});
test('glTF skin matrices and morph weights are evaluated by absolute shader time', async () => {
  const { readMesh, styledMesh, defaults } = await import('../dist/meshTools.js');
  const { options } = await import('../dist/sceneStyle.js');
  const { attributes } = await import('../dist/meshInfo.js');
  const { glb } = await import('../dist/modelImport.js');
  const data = structuredClone(doc);
  const parts = [new Uint8Array(binary.buffer)];
  let length = 36;
  function add(values, n) {
    const arr = new Float32Array(values);
    data.accessors.push({
      bufferView: parts.length,
      componentType: 5126,
      type: ['', 'SCALAR', 'VEC2', 'VEC3', 'VEC4'][n],
      count: values.length / n,
    });
    data.bufferViews.push({ buffer: 0, byteOffset: length, byteLength: arr.byteLength });
    length += arr.byteLength;
    parts.push(new Uint8Array(arr.buffer));
    return parts.length - 1;
  }
  data.nodes = [{ mesh: 0, skin: 0 }, { name: 'bone' }];
  data.skins = [{ joints: [1] }];
  const p = data.meshes[0].primitives[0];
  p.attributes.JOINTS_0 = add(Array(12).fill(0), 4);
  p.attributes.WEIGHTS_0 = add(Array(3).fill([1, 0, 0, 0]).flat(), 4);
  p.targets = [{ POSITION: add([0, 0, 0, 0, 0, 0, 0.1, 0.1, 0], 3) }];
  const times = add([0, 1], 1);
  data.animations = [
    {
      samplers: [
        { input: times, output: add([0, 0, 0, 1, 0, 0], 3) },
        { input: times, output: add([0, 1], 1) },
      ],
      channels: [
        { sampler: 0, target: { node: 1, path: 'translation' } },
        { sampler: 1, target: { node: 0, path: 'weights' } },
      ],
    },
  ];
  data.buffers = [{ byteLength: length }];
  const base = readMesh(glb(data, parts)),
    g = styledMesh(base, defaults, options({ clip: 0 }));
  const tick = attributes.get(g).play;
  const camera = { localMatrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 3, 1] },
    lens = { near: 0.01, far: 100, fov: Math.PI / 2 };
  const probe = () => sceneHit(g, camera, lens, 1, 0.4, 0.4);
  assert.ok(probe());
  tick(0.5);
  assert.equal(probe(), undefined);
  assert.ok(sceneHit(g, camera, lens, 1, 0.4 + 1 / 6, 0.4));
  assert.equal(g.skinning.jointMatrices[12], 1);
  assert.equal(g.morphWeights[0], 0.5);
  tick(1.25);
  assert.equal(g.skinning.jointMatrices[12], 0.5);
  assert.equal(base.skinning, null);
});

test('worker detail buffers transfer without detaching source or dropping attributes', async () => {
  const { buildDetail, rememberDetail, hasDetail } = await import('../dist/meshDetail.js');
  const { readMesh, styledMesh, defaults } = await import('../dist/meshTools.js');
  const { options } = await import('../dist/sceneStyle.js');
  const { attributes } = await import('../dist/meshInfo.js');
  const model = await importModel(bytes(vertices + 'f 1 2 3 4'));
  const original = readMesh(model);
  const data = buildDetail(model, 2);
  const result = structuredClone(data, { transfer: data });
  assert.ok(model.byteLength > 0 && original.positions.length > 0);
  assert.throws(() => rememberDetail(model, 2, result.slice(0, 4)));
  rememberDetail(model, 2, result);
  assert.ok(hasDetail(model, 2));
  assert.equal(hasDetail(model, 1), false);
  const mesh = styledMesh(original, defaults, options({ detail: 2 }));
  assert.equal(mesh.positions.buffer, result[0]);
  assert.equal(attributes.get(mesh).extra.buffer, result[4]);
});
test('target estimates include the SSR pass and front/back slices only when enabled', () => {
  const plain = spatialTargetSpec(320, 200, 'volume').bytes;
  assert.equal(
    spatialTargetSpec(320, 200, 'volume', { layers: 1, ssr: true, rear: true }).bytes - plain,
    320 * 200 * 28,
  );
  assert.equal(spatialTargetSpec(320, 200, 'volume', { layers: 2 }).bytes - plain, 320 * 200 * 32);
  assert.equal(spatialTargetSpec(320, 200, 'surface', { layers: 2, ssr: true }).bytes, 320 * 200 * 12);
});
