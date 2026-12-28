import { File } from '@nativescript/core';
export interface VideoExportSpec {
  width: number;
  height: number;
  frames: number;
  fps: number;
}
export async function encodeVideo(
  file: string,
  spec: VideoExportSpec,
  frame: (index: number) => Promise<Uint8Array>,
  cancelled: () => boolean,
  wave?: Uint8Array,
) {
  const soundtrack = wave ? await aac(wave.subarray(44), cancelled) : undefined;
  let audioTrack = -1,
    nextPacket = 0;
  if (File.exists(file)) await File.fromPath(file).remove();
  const codec = android.media.MediaCodec.createEncoderByType('video/avc'),
    format = android.media.MediaFormat.createVideoFormat('video/avc', spec.width, spec.height),
    muxer = new android.media.MediaMuxer(file, android.media.MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4);
  let started = false,
    track = -1,
    codecStarted = false;
  format.setInteger(
    android.media.MediaFormat.KEY_COLOR_FORMAT,
    android.media.MediaCodecInfo.CodecCapabilities.COLOR_FormatYUV420Flexible,
  );
  format.setInteger(
    android.media.MediaFormat.KEY_BIT_RATE,
    Math.max(2_000_000, Math.round(spec.width * spec.height * spec.fps * 0.16)),
  );
  format.setInteger(android.media.MediaFormat.KEY_FRAME_RATE, spec.fps);
  format.setInteger(android.media.MediaFormat.KEY_I_FRAME_INTERVAL, 1);
  const info = new android.media.MediaCodec.BufferInfo();
  const drain = (end = false) => {
    let done = false;
    for (let tries = 0; tries < 1000; tries++) {
      const index = codec.dequeueOutputBuffer(info, end ? 10000 : 0);
      if (index === android.media.MediaCodec.INFO_TRY_AGAIN_LATER) return done;
      if (index === android.media.MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
        if (started) throw Error('Video format changed twice');
        track = muxer.addTrack(codec.getOutputFormat());
        if (soundtrack) audioTrack = muxer.addTrack(soundtrack.format);
        muxer.start();
        started = true;
      } else if (index >= 0) {
        try {
          if (info.size > 0 && !(info.flags & android.media.MediaCodec.BUFFER_FLAG_CODEC_CONFIG)) {
            if (!started) throw Error('Video muxer not ready');
            const output = codec.getOutputBuffer(index);
            output.position(info.offset);
            output.limit(info.offset + info.size);
            muxer.writeSampleData(track, output, info);
            if (soundtrack)
              while (
                nextPacket < soundtrack.packets.length &&
                soundtrack.packets[nextPacket]!.meta.presentationTimeUs <= info.presentationTimeUs
              ) {
                const packet = soundtrack.packets[nextPacket++]!;
                muxer.writeSampleData(audioTrack, packet.data, packet.meta);
              }
          }
          done = !!(info.flags & android.media.MediaCodec.BUFFER_FLAG_END_OF_STREAM);
        } finally {
          codec.releaseOutputBuffer(index, false);
        }
        if (done) return true;
      }
    }
    throw Error('Video drain exceeded its limit');
  };
  const waitInput = async () => {
    const deadline = Date.now() + 15000;
    for (;;) {
      if (cancelled() || Date.now() > deadline) throw Error('Video export cancelled or timed out');
      const index = codec.dequeueInputBuffer(0);
      if (index >= 0) return index;
      drain();
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  };
  try {
    codec.configure(
      format,
      null as unknown as android.view.Surface,
      null as unknown as android.media.MediaCrypto,
      android.media.MediaCodec.CONFIGURE_FLAG_ENCODE,
    );
    codec.start();
    codecStarted = true;
    for (let i = 0; i < spec.frames; i++) {
      if (cancelled()) throw Error('Export cancelled');
      const rgba = await frame(i),
        index = await waitInput(),
        image = codec.getInputImage(index);
      if (!image) throw Error('YUV image input unavailable; export PNG frames instead');
      try {
        const planes = image.getPlanes();
        for (let plane = 0; plane < 3; plane++) {
          const native = planes[plane].getBuffer(),
            bytes = new Uint8Array(
              (ArrayBuffer as unknown as { from(buffer: java.nio.ByteBuffer): ArrayBuffer }).from(native),
            ),
            row = planes[plane].getRowStride(),
            pixel = planes[plane].getPixelStride(),
            factor = plane ? 2 : 1;
          for (let y = 0; y < spec.height / factor; y++)
            for (let x = 0; x < spec.width / factor; x++) {
              let r = 0,
                g = 0,
                b = 0;
              for (let dy = 0; dy < factor; dy++)
                for (let dx = 0; dx < factor; dx++) {
                  const at = ((y * factor + dy) * spec.width + x * factor + dx) * 4;
                  r += rgba[at];
                  g += rgba[at + 1];
                  b += rgba[at + 2];
                }
              const n = factor * factor;
              r /= n;
              g /= n;
              b /= n;
              const value =
                plane === 0
                  ? 16 + 0.257 * r + 0.504 * g + 0.098 * b
                  : plane === 1
                    ? 128 - 0.148 * r - 0.291 * g + 0.439 * b
                    : 128 + 0.439 * r - 0.368 * g - 0.071 * b;
              bytes[native.position() + y * row + x * pixel] = Math.max(0, Math.min(255, Math.round(value)));
            }
        }
      } finally {
        image.close();
      }
      codec.queueInputBuffer(index, 0, (spec.width * spec.height * 3) / 2, Math.round((i * 1e6) / spec.fps), 0);
      drain();
    }
    const end = await waitInput();
    codec.queueInputBuffer(
      end,
      0,
      0,
      Math.round((spec.frames * 1e6) / spec.fps),
      android.media.MediaCodec.BUFFER_FLAG_END_OF_STREAM,
    );
    const deadline = Date.now() + 15000;
    while (!drain(true)) {
      if (cancelled() || Date.now() > deadline) throw Error('Video finalization timeout');
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    if (soundtrack)
      for (const packet of soundtrack.packets.slice(nextPacket))
        muxer.writeSampleData(audioTrack, packet.data, packet.meta);
  } catch (error) {
    if (File.exists(file)) await File.fromPath(file).remove();
    throw error;
  } finally {
    if (codecStarted) codec.stop();
    codec.release();
    if (started) muxer.stop();
    muxer.release();
  }
  return file;
}

// Encode the bounded stereo PCM stream before starting the video muxer.
async function aac(pcm: Uint8Array, cancelled: () => boolean) {
  const { MediaCodec, MediaFormat } = android.media;
  const format = MediaFormat.createAudioFormat('audio/mp4a-latm', 44100, 2);
  format.setInteger(MediaFormat.KEY_AAC_PROFILE, android.media.MediaCodecInfo.CodecProfileLevel.AACObjectLC);
  format.setInteger(MediaFormat.KEY_BIT_RATE, 160000);
  const codec = MediaCodec.createEncoderByType('audio/mp4a-latm'),
    info = new android.media.MediaCodec.BufferInfo();
  const packets: { data: java.nio.ByteBuffer; meta: android.media.MediaCodec.BufferInfo }[] = [];
  let started = false,
    output: android.media.MediaFormat | undefined;
  try {
    codec.configure(
      format,
      null as unknown as android.view.Surface,
      null as unknown as android.media.MediaCrypto,
      MediaCodec.CONFIGURE_FLAG_ENCODE,
    );
    codec.start();
    started = true;
    let pos = 0,
      end = false,
      deadline = Date.now() + 15000;
    for (let k = 0; ; k++) {
      if (k % 16 === 0) await new Promise((done) => setTimeout(done, 0));
      if (cancelled() || Date.now() > deadline) throw Error('音频编码中止');
      const slot = end ? -1 : codec.dequeueInputBuffer(0);
      if (slot >= 0) {
        const input = codec.getInputBuffer(slot);
        input.clear();
        const n = Math.min(4096, input.remaining(), pcm.length - pos);
        if (n)
          new Uint8Array((ArrayBuffer as unknown as { from(b: java.nio.ByteBuffer): ArrayBuffer }).from(input)).set(
            pcm.subarray(pos, pos + n),
          );
        end = n === 0;
        codec.queueInputBuffer(
          slot,
          0,
          n,
          Math.round((pos * 1e6) / 176400),
          end ? MediaCodec.BUFFER_FLAG_END_OF_STREAM : 0,
        );
        pos += n;
      }
      const index = codec.dequeueOutputBuffer(info, slot < 0 ? 1000 : 0);
      if (index === MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) output = codec.getOutputFormat();
      if (index < 0) continue;
      deadline = Date.now() + 15000;
      try {
        if (
          info.size &&
          info.presentationTimeUs >= 0 &&
          info.presentationTimeUs < (pcm.length * 1e6) / 176400 &&
          !(info.flags & MediaCodec.BUFFER_FLAG_CODEC_CONFIG)
        ) {
          const buf = codec.getOutputBuffer(index);
          buf.position(info.offset);
          buf.limit(info.offset + info.size);
          const data = java.nio.ByteBuffer.allocateDirect(info.size);
          data.put(buf);
          data.flip();
          const meta = new android.media.MediaCodec.BufferInfo();
          meta.set(0, info.size, info.presentationTimeUs, info.flags);
          packets.push({ data, meta });
        }
      } finally {
        codec.releaseOutputBuffer(index, false);
      }
      if (info.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) break;
    }
    if (!output || !packets.length) throw Error('AAC 音轨为空');
    return { format: output, packets };
  } finally {
    try {
      if (started) codec.stop();
    } finally {
      codec.release();
    }
  }
}
