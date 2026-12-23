// WebM with one VP8 video track. Clusters use millisecond timecodes, with no
// dependency on the wall clock or on the speed of individual GPU readbacks.
const bytes = (n: number, count: number) =>
  Uint8Array.from({ length: count }, (_, i) => Math.floor(n / 256 ** (count - 1 - i)) & 255);
const uint = (n: number) => bytes(n, n < 256 ? 1 : n < 65536 ? 2 : n < 16777216 ? 3 : 4);
function element(id: number, ...parts: BlobPart[]) {
  const data = new Blob(parts),
    width = [1, 2, 3, 4, 5].find((i) => data.size < 2 ** (7 * i) - 1)!;
  return new Blob([uint(id), bytes(2 ** (7 * width) + data.size, width), data]);
}
const number = (id: number, n: number) => element(id, uint(n));
export function webm(width: number, height: number, fps: number, frames: Blob[], count: number) {
  const header = element(
    0x1a45dfa3,
    number(0x4286, 1),
    number(0x42f7, 1),
    number(0x42f2, 4),
    number(0x42f3, 8),
    element(0x4282, 'webm'),
    number(0x4287, 2),
    number(0x4285, 2),
  );
  const duration = new DataView(new ArrayBuffer(8));
  duration.setFloat64(0, (count * 1000) / fps);
  const info = element(
    0x1549a966,
    number(0x2ad7b1, 1000000),
    element(0x4d80, 'ShaderLab'),
    element(0x5741, 'ShaderLab'),
    element(0x4489, duration),
  );
  const track = element(
    0x1654ae6b,
    element(
      0xae,
      number(0xd7, 1),
      number(0x73c5, 1),
      number(0x83, 1),
      element(0x86, 'V_VP8'),
      number(0x23e383, Math.round(1e9 / fps)),
      element(0xe0, number(0xb0, width), number(0xba, height)),
    ),
  );
  return new Blob([header, element(0x18538067, info, track, ...frames)], { type: 'video/webm' });
}
export async function movie(canvas: HTMLCanvasElement, fps: number) {
  const { width, height } = canvas,
    config = { codec: 'vp8', width, height, framerate: fps, bitrate: Math.min(24000000, width * height * fps * 0.2) };
  if (typeof VideoEncoder === 'undefined' || !(await VideoEncoder.isConfigSupported(config)).supported) return;
  const clusters: Blob[] = [];
  let failure: Error | undefined,
    bytesWritten = 0;
  const encoder = new VideoEncoder({
    error: (e) => (failure = e),
    output: (chunk) => {
      if (failure) return;
      bytesWritten += chunk.byteLength;
      if (bytesWritten > 256 * 1024 ** 2) {
        failure = Error('Video exceeds 256 MiB');
        return;
      }
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      clusters.push(
        element(
          0x1f43b675,
          number(0xe7, Math.round(chunk.timestamp / 1000)),
          element(0xa3, new Uint8Array([0x81, 0, 0, chunk.type === 'key' ? 128 : 0]), data),
        ),
      );
    },
  });
  encoder.configure(config);
  return {
    async add(index: number) {
      if (failure) throw failure;
      const frame = new VideoFrame(canvas, {
        timestamp: Math.round((index * 1e6) / fps),
        duration: Math.round(1e6 / fps),
      });
      try {
        encoder.encode(frame, { keyFrame: index % (fps * 2) === 0 });
      } finally {
        frame.close();
      }
      if (encoder.encodeQueueSize > 5) await encoder.flush();
    },
    async finish(count: number) {
      await encoder.flush();
      if (failure) throw failure;
      if (count !== clusters.length) throw Error('Incomplete video');
      return webm(width, height, fps, clusters, count);
    },
    dispose() {
      if (encoder.state !== 'closed') encoder.close();
    },
  };
}
