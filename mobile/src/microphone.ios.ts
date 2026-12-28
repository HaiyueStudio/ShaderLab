import type { SignalSource } from './spectrum';
export async function microphone(current: () => boolean): Promise<SignalSource> {
  const session = AVAudioSession.sharedInstance();
  const allowed = await new Promise<boolean>((ok) => session.requestRecordPermission(ok));
  if (!allowed || !current()) throw Error('麦克风未授权或页面已关闭');
  const previous = session.category,
    options = session.categoryOptions;
  const engine = AVAudioEngine.new(),
    wave = new Float32Array(1024);
  let tap = false;
  const stop = () => {
    if (tap) {
      engine.inputNode.removeTapOnBus(0);
      tap = false;
    }
    engine.stop();
    session.setCategoryWithOptionsError(previous, options);
  };
  try {
    session.setCategoryWithOptionsError(
      AVAudioSessionCategoryPlayAndRecord,
      AVAudioSessionCategoryOptions.DefaultToSpeaker,
    );
    session.setActiveError(true);
    const input = engine.inputNode,
      format = input.outputFormatForBus(0);
    if (!format.sampleRate || !format.channelCount) throw Error('输入设备不可用');
    input.installTapOnBusBufferSizeFormatBlock(0, 1024, format, (buffer) => {
      if (!tap || !buffer.floatChannelData) return;
      const length = buffer.frameLength,
        n = Math.min(length, wave.length);
      const pointer = (buffer.floatChannelData as unknown as { 0: interop.Pointer })[0];
      if (!pointer || !n) return;
      const data = NSData.dataWithBytesNoCopyLengthFreeWhenDone(pointer, length * 4, false);
      wave.copyWithin(0, n);
      wave.set(new Float32Array(interop.bufferFromData(data), 4 * (length - n), n), wave.length - n);
    });
    tap = true;
    engine.prepare();
    if (!engine.startAndReturnError()) throw Error('麦克风无法启动');
    return { rate: format.sampleRate, read: (_, w) => w.set(wave), stop };
  } catch (e) {
    stop();
    throw e;
  }
}
