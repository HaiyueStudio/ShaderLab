/** Orient a newly created preview sphere before upload. Mutating the mesh UVs
 * once keeps rendering and surface picking aligned, including at the seam. */
export function orientPreviewSphere<T extends {getTextureCoordinatesForChannel(channel: number): Float32Array | null}>(sphere: T): T {
  const uv = sphere.getTextureCoordinatesForChannel(0);
  if (uv) {
    for (let i = 0; i < uv.length; i += 2) uv[i] = 1 - uv[i]!;
  }
  return sphere;
}
