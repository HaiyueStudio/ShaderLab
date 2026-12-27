// WebM with VP8 and optional Opus tracks. Clusters use millisecond timecodes, with no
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
export function webm(
  width: number,
  height: number,
  fps: number,
  frames: Blob[],
  count: number,
  audio?: Blob,
  color?: VideoColorSpaceInit,
  transparent = false,
) {
  // Keep the encoder's RGB→YUV matrix and range. A VP8 track without
  // Colour metadata is often decoded as limited range BT.601 at SD sizes.
  const matrix =
    color?.matrix === 'bt709' ? 1 : color?.matrix === 'smpte170m' ? 6 : color?.matrix === 'bt470bg' ? 5 : undefined;
  const colour = matrix
    ? [
        element(
          0x55b0,
          number(0x55b1, matrix),
          ...(color?.fullRange == null ? [] : [number(0x55b9, color.fullRange ? 2 : 1)]),
          ...(color?.primaries === 'bt709' ? [number(0x55bb, 1)] : []),
          ...(color?.transfer === 'iec61966-2-1'
            ? [number(0x55ba, 13)]
            : color?.transfer === 'bt709'
              ? [number(0x55ba, 1)]
              : []),
        ),
      ]
    : [];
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
      element(0xe0, number(0xb0, width), number(0xba, height), ...(transparent ? [number(0x53c0, 1)] : []), ...colour),
    ),
    ...(audio ? [audio] : []),
  );
  return new Blob([header, element(0x18538067, info, track, ...frames)], { type: 'video/webm' });
}
type Packet = { ms: number; blob: Blob };
async function encodeAudio(buffer: AudioBuffer, packets: Packet[], cancelled: () => boolean) {
  const rate = 48000;
  const config = { codec: 'opus', sampleRate: rate, numberOfChannels: 2, bitrate: 128000 };
  if (typeof AudioEncoder === 'undefined' || !(await AudioEncoder.isConfigSupported(config)).supported)
    throw Error('Opus encoding unavailable');
  let failure: Error | undefined;
  const left = buffer.getChannelData(0),
    right = buffer.getChannelData(1);
  const encoder = new AudioEncoder({
    error: (e) => (failure = e),
    output: (chunk) => {
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      const ms = Math.round(chunk.timestamp / 1000) + 7;
      packets.push({
        ms,
        blob: element(
          0x1f43b675,
          number(0xe7, Math.max(0, ms)),
          element(0xa3, new Uint8Array([0x82, 0, 0, 128]), data),
        ),
      });
    },
  });
  try {
    encoder.configure(config);
    for (let offset = 0; offset < buffer.length; offset += 960) {
      if (failure) throw failure;
      if (cancelled()) throw Error('Cancelled');
      const n = Math.min(960, buffer.length - offset),
        data = new Float32Array(n * 2);
      data.set(left.subarray(offset, offset + n));
      data.set(right.subarray(offset, offset + n), n);
      const block = new AudioData({
        format: 'f32-planar',
        data,
        numberOfFrames: n,
        numberOfChannels: 2,
        sampleRate: rate,
        timestamp: Math.round((offset * 1e6) / rate),
      });
      try {
        encoder.encode(block);
      } finally {
        block.close();
      }
      if (encoder.encodeQueueSize > 50) await new Promise((resolve) => setTimeout(resolve, 0));
    }
    await encoder.flush();
    if (failure) throw failure;
  } finally {
    if (encoder.state !== 'closed') encoder.close();
  }
  const hz = new DataView(new ArrayBuffer(8));
  hz.setFloat64(0, rate);
  // Opus pre-skip is 312 samples at 48 kHz.
  return element(
    0xae,
    number(0xd7, 2),
    number(0x73c5, 2),
    number(0x83, 2),
    element(0x86, 'A_OPUS'),
    element(0x63a2, 'OpusHead', new Uint8Array([1, 2, 56, 1, 128, 187, 0, 0, 0, 0, 0])),
    number(0x56aa, 6500000),
    number(0x56bb, 80000000),
    element(0xe1, element(0xb5, hz), number(0x9f, 2)),
  );
}
export async function movie(
  canvas: HTMLCanvasElement,
  fps: number,
  audio?: AudioBuffer,
  cancelled = () => false,
  transparent = false,
) {
  const { width, height } = canvas,
    config = { codec: 'vp8', width, height, framerate: fps, bitrate: Math.min(24000000, width * height * fps * 0.2) };
  if (typeof VideoEncoder === 'undefined' || !(await VideoEncoder.isConfigSupported(config)).supported) return;
  const clusters: Packet[] = [];
  let failure: Error | undefined,
    bytesWritten = 0;
  let color: VideoColorSpaceInit | undefined;
  const pictures = new Map<number, { rgb?: Uint8Array; mask?: Uint8Array; key?: boolean }>();
  const output =
    (alpha: boolean): EncodedVideoChunkOutputCallback =>
    (chunk, metadata) => {
      if (failure) return;
      if (!alpha) color ??= metadata?.decoderConfig?.colorSpace;
      bytesWritten += chunk.byteLength;
      if (bytesWritten > 256 * 1024 ** 2) {
        failure = Error('Video exceeds 256 MiB');
        return;
      }
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      const item = pictures.get(chunk.timestamp) ?? {};
      if (alpha) item.mask = data;
      else {
        item.rgb = data;
        item.key = chunk.type === 'key';
      }
      if (!item.rgb || (transparent && !item.mask)) {
        pictures.set(chunk.timestamp, item);
        return;
      }
      pictures.delete(chunk.timestamp);
      const ms = Math.round(chunk.timestamp / 1000);
      // WebM alpha is an independent VP8 luma stream in BlockAdditional, ID 1.
      const block = item.mask
        ? element(
            0xa0,
            element(0xa1, new Uint8Array([0x81, 0, 0, 0]), item.rgb),
            ...(item.key ? [] : [element(0xfb, new Uint8Array([0xff]))]),
            element(0x75a1, element(0xa6, number(0xee, 1), element(0xa5, item.mask))),
          )
        : element(0xa3, new Uint8Array([0x81, 0, 0, item.key ? 128 : 0]), item.rgb);
      clusters.push({ ms, blob: element(0x1f43b675, number(0xe7, ms), block) });
    };
  const error = (e: DOMException) => {
    failure = e;
  };
  const encoder = new VideoEncoder({ error, output: output(false) });
  let mask: VideoEncoder | undefined;
  // Alpha must use the entire 0..255 luma range. A canvas RGB conversion can compress it to 16..235.
  const rgb = transparent ? document.createElement('canvas') : undefined;
  if (rgb) {
    rgb.width = width;
    rgb.height = height;
  }
  const plane = transparent
    ? new Uint8Array(width * height + 2 * Math.ceil(width / 2) * Math.ceil(height / 2)).fill(128)
    : undefined;
  try {
    encoder.configure(config);
    if (transparent) {
      mask = new VideoEncoder({ error, output: output(true) });
      mask.configure(config);
    }
  } catch (e) {
    if (encoder.state !== 'closed') encoder.close();
    if (mask && mask.state !== 'closed') mask.close();
    throw e;
  }
  return {
    async add(index: number) {
      if (failure) throw failure;
      const timestamp = Math.round((index * 1e6) / fps),
        duration = Math.round(1e6 / fps);
      const encode = (enc: VideoEncoder, source: HTMLCanvasElement) => {
        const frame = new VideoFrame(source, { timestamp, duration });
        try {
          enc.encode(frame, { keyFrame: index % (fps * 2) === 0 });
        } finally {
          frame.close();
        }
      };
      if (mask && plane && rgb) {
        const image = canvas.getContext('2d')!.getImageData(0, 0, width, height);
        for (let i = 3; i < image.data.length; i += 4) {
          plane[i >> 2] = image.data[i]!;
          image.data[i] = 255;
        }
        rgb.getContext('2d')!.putImageData(image, 0, 0);
        const matte = new VideoFrame(plane, {
          format: 'I420',
          codedWidth: width,
          codedHeight: height,
          timestamp,
          duration,
          colorSpace: { fullRange: true },
        });
        try {
          mask.encode(matte, { keyFrame: index % (fps * 2) === 0 });
        } finally {
          matte.close();
        }
        encode(encoder, rgb);
        if (mask.encodeQueueSize > 5) await mask.flush();
      } else encode(encoder, canvas);
      if (encoder.encodeQueueSize > 5) await encoder.flush();
    },
    async finish(count: number) {
      await encoder.flush();
      await mask?.flush();
      if (failure) throw failure;
      if (count !== clusters.length) throw Error('Incomplete video');
      const track = audio ? await encodeAudio(audio, clusters, cancelled) : undefined;
      return webm(
        width,
        height,
        fps,
        clusters.sort((a, b) => a.ms - b.ms).map((x) => x.blob),
        count,
        track,
        color,
        transparent,
      );
    },
    dispose() {
      if (mask && mask.state !== 'closed') mask.close();
      if (encoder.state !== 'closed') encoder.close();
    },
  };
}
