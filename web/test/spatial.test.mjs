import test from 'node:test';
import assert from 'node:assert/strict';
import { modelBaseColor, parseMesh } from '../dist/glb.js';
import { importModel, readModelFiles } from '../dist/modelImport.js';
import { spatialMode, withSpatialMode } from '../dist/spatialShader.js';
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
  assert.equal(new Set(examples.map((e) => e.id)).size, 12);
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
