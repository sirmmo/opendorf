// Reads the KayKit hex tiles' meshes (glTF with one buffer) for the tests: the top surface is
// what the shore tests measure.
import { readFileSync } from 'node:fs';

const dir = new URL('../models/', import.meta.url);
const cache = new Map();

// { pos: flat x, y, z list, index: corner list, matrix: whether the node moves it }
export function mesh(name) {
  if (cache.has(name)) return cache.get(name);
  const g = JSON.parse(readFileSync(new URL(name + '.gltf', dir), 'utf8'));
  const bin = readFileSync(new URL(g.buffers[0].uri, dir));
  const read = (i) => {
    const a = g.accessors[i];
    const v = g.bufferViews[a.bufferView];
    const n = { SCALAR: 1, VEC2: 2, VEC3: 3 }[a.type];
    const Type = { 5126: Float32Array, 5123: Uint16Array, 5125: Uint32Array }[a.componentType];
    const off = bin.byteOffset + (v.byteOffset || 0) + (a.byteOffset || 0);
    if (v.byteStride && v.byteStride !== n * Type.BYTES_PER_ELEMENT) throw new Error('strided ' + name);
    return Array.from(new Type(bin.buffer.slice(off, off + a.count * n * Type.BYTES_PER_ELEMENT)));
  };
  const prim = g.meshes[0].primitives[0];
  const node = g.nodes.find((n) => n.mesh === 0);
  const m = {
    pos: read(prim.attributes.POSITION),
    index: prim.indices === undefined ? null : read(prim.indices),
    moved: !!(node.matrix || node.translation || node.rotation || node.scale),
  };
  cache.set(name, m);
  return m;
}
