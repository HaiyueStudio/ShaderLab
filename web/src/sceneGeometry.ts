type NodeData = {
  mesh?: number;
  matrix?: number[];
  translation?: number[];
  scale?: number[];
  rotation?: number[];
  children?: number[];
};
type Primitive = {
  mode?: number;
  material?: number;
  attributes: Record<string, number>;
  indices?: number;
  extensions?: Record<string, unknown>;
};
type SceneFile = {
  scene?: number;
  accessors?: { type: string }[];
  materials?: { pbrMetallicRoughness?: { baseColorFactor?: number[] } }[];
  scenes?: { nodes: number[] }[];
  nodes?: NodeData[];
  meshes: { primitives: Primitive[] }[];
};
type Matrix = number[];
const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
function local(n: NodeData) {
  if (n.matrix) return n.matrix;
  const [x = 0, y = 0, z = 0, w = 1] = n.rotation ?? [],
    [a = 1, b = 1, c = 1] = n.scale ?? [],
    [i = 0, j = 0, k = 0] = n.translation ?? [];
  return [
    (1 - 2 * (y * y + z * z)) * a,
    2 * (x * y + z * w) * a,
    2 * (x * z - y * w) * a,
    0,
    2 * (x * y - z * w) * b,
    (1 - 2 * (x * x + z * z)) * b,
    2 * (y * z + x * w) * b,
    0,
    2 * (x * z + y * w) * c,
    2 * (y * z - x * w) * c,
    (1 - 2 * (x * x + y * y)) * c,
    0,
    i,
    j,
    k,
    1,
  ];
}
function multiply(a: Matrix, b: Matrix) {
  if (b.length !== 16 || !b.every(Number.isFinite)) throw Error('Invalid GLB matrix');
  return identity.map((_, i) => [0, 1, 2, 3].reduce((sum, j) => sum + a[(i % 4) + 4 * j]! * b[(i >> 2) * 4 + j]!, 0));
}
export function mergeScene(doc: SceneFile, read: (index: number, size: number) => Float32Array) {
  const pos: number[] = [],
    uv: number[] = [],
    norm: number[] = [],
    indices: number[] = [];
  let visits = 0,
    part = 0;
  // RGBA, tangent XYZW, secondary UV, material and submesh.
  const extra: number[] = [];
  function emit(p: Primitive, m: Matrix) {
    if ((p.mode ?? 4) !== 4 || p.extensions?.KHR_draco_mesh_compression) throw Error('Expected uncompressed triangles');
    const vertices = read(p.attributes.POSITION!, 3),
      tex = p.attributes.TEXCOORD_0 === undefined ? undefined : read(p.attributes.TEXCOORD_0, 2);
    const n = p.attributes.NORMAL === undefined ? null : read(p.attributes.NORMAL, 3);
    const base = pos.length / 3,
      count = vertices.length / 3;
    if (base + count > 500000 || (tex && tex.length !== count * 2) || (n && n.length !== vertices.length))
      throw Error('GLB vertex limit or attribute mismatch');
    const material = p.material ?? 0;
    if (!Number.isInteger(material) || material < 0 || material > 65535 || part > 65535)
      throw Error('无效材质或子网格编号');
    const colorId = p.attributes.COLOR_0,
      cs = colorId !== undefined && doc.accessors?.[colorId]?.type === 'VEC4' ? 4 : 3;
    const attr = (key: string, size: number) => {
      const id = p.attributes[key];
      if (id === undefined) return;
      const data = read(id, size);
      if (data.length !== count * size) throw Error('顶点属性数不匹配 ' + key);
      return data;
    };
    const colors = attr('COLOR_0', cs),
      tangent = attr('TANGENT', 4),
      second = attr('TEXCOORD_1', 2);
    const factor = doc.materials?.[material]?.pbrMetallicRoughness?.baseColorFactor;
    const idx = p.indices === undefined ? null : read(p.indices, 1),
      length = idx?.length ?? count;
    if (length % 3 || indices.length + length > 1500000) throw Error('Invalid GLB triangle count');
    const cross = (a: number, b: number) =>
      [1, 2, 0].map((j) => m[a + j]! * m[b + ((j + 1) % 3)]! - m[a + ((j + 1) % 3)]! * m[b + j]!);
    const u = cross(4, 8),
      v = cross(8, 0),
      w = cross(0, 4),
      det = u.reduce((s, t, j) => s + t * m[j]!, 0);
    if (!Number.isFinite(det) || Math.abs(det) < 1e-12) throw Error('Degenerate GLB transform');
    for (let i = 0; i < vertices.length; i += 3) {
      for (let j = 0; j < 3; j++)
        pos.push(m[j]! * vertices[i]! + m[j + 4]! * vertices[i + 1]! + m[j + 8]! * vertices[i + 2]! + m[j + 12]!);
      const k = i / 3;
      for (let j = 0; j < 4; j++)
        extra.push(colors ? (j < cs ? colors[k * cs + j]! : 1) : Number.isFinite(factor?.[j]) ? factor![j]! : 1);
      for (let j = 0; j < 3; j++)
        extra.push(
          tangent ? m[j]! * tangent[k * 4]! + m[j + 4]! * tangent[k * 4 + 1]! + m[j + 8]! * tangent[k * 4 + 2]! : 0,
        );
      extra.push(
        (tangent?.[k * 4 + 3] ?? 1) * Math.sign(det),
        second?.[k * 2] ?? tex?.[k * 2] ?? 0,
        second?.[k * 2 + 1] ?? tex?.[k * 2 + 1] ?? 0,
        material,
        part,
      );
      if (n) {
        const q = u.map((t, j) => (t * n[i]! + v[j]! * n[i + 1]! + w[j]! * n[i + 2]!) / det),
          scale = Math.hypot(...q) || 1;
        norm.push(...q.map((x) => x / scale));
      } else norm.push(NaN, NaN, NaN);
    }
    part++;
    if (tex) for (const value of tex) uv.push(value);
    else for (let i = 0; i < count; i++) uv.push(NaN, NaN);
    for (let i = 0; i < length; i++) {
      const j = det < 0 && i % 3 !== 0 ? i + (i % 3 === 1 ? 1 : -1) : i;
      const index = idx?.[j] ?? j;
      if (index >= count) throw Error('Invalid GLB index');
      indices.push(base + index);
    }
  }
  const nodes = doc.nodes ?? [],
    seen = new Set<number>();
  function visit(index: number, parent: Matrix, depth: number) {
    if (++visits > 4096 || depth > 100 || seen.has(index) || !nodes[index]) throw Error('Invalid GLB hierarchy');
    seen.add(index);
    const node = nodes[index]!,
      m = multiply(parent, local(node));
    if (node.mesh !== undefined) for (const p of doc.meshes[node.mesh]!.primitives) emit(p, m);
    for (const child of node.children ?? []) visit(child, m, depth + 1);
  }
  if (nodes.length) {
    const children = new Set(nodes.flatMap((n) => n.children ?? []));
    for (const id of doc.scenes?.[doc.scene ?? 0]?.nodes ?? nodes.map((_, i) => i).filter((i) => !children.has(i)))
      visit(id, identity, 0);
  } else for (const mesh of doc.meshes) for (const p of mesh.primitives) emit(p, identity);
  if (!pos.length || !pos.every((v) => Number.isFinite(Math.fround(v)))) throw Error('Invalid GLB positions');
  return {
    extra: new Float32Array(extra),
    positions: new Float32Array(pos),
    indices: new Uint32Array(indices),
    normals: new Float32Array(norm),
    uv: new Float32Array(uv),
  };
}
