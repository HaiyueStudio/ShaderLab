import { Application } from '@nativescript/core';
import type { SignalSource } from './spectrum';
export async function microphone(current: () => boolean): Promise<SignalSource> {
  const activity = Application.android.foregroundActivity;
  const name = android.Manifest.permission.RECORD_AUDIO;
  if (!activity) throw Error('请在前台打开麦克风');
  if (activity.checkSelfPermission(name) !== 0)
    await new Promise<void>((ok, fail) => {
      const requestCode = 7364;
      const result = (e: { requestCode: number; grantResults: number[] }) => {
        if (e.requestCode !== requestCode) return;
        Application.android.off(Application.android.activityRequestPermissionsEvent, result);
        if (e.grantResults[0] === 0) ok();
        else fail(Error('未获得麦克风权限'));
      };
      Application.android.on(Application.android.activityRequestPermissionsEvent, result);
      try {
        activity.requestPermissions([name], requestCode);
      } catch (e) {
        Application.android.off(Application.android.activityRequestPermissionsEvent, result);
        fail(e);
      }
    });
  if (!current()) throw Error('编辑器已关闭');
  const { AudioRecord, MediaRecorder, AudioFormat } = android.media,
    rate = 44100;
  const mono = AudioFormat.CHANNEL_IN_MONO,
    pcm = AudioFormat.ENCODING_PCM_16BIT;
  const native = java.nio.ByteBuffer.allocateDirect(8192).order(java.nio.ByteOrder.nativeOrder());
  const rec = new AudioRecord(
    MediaRecorder.AudioSource.MIC,
    rate,
    mono,
    pcm,
    Math.max(16384, AudioRecord.getMinBufferSize(rate, mono, pcm)),
  );
  try {
    rec.startRecording();
    if (rec.getRecordingState() !== AudioRecord.RECORDSTATE_RECORDING) throw Error('无法启动麦克风');
  } catch (e) {
    rec.release();
    throw e;
  }
  return {
    rate,
    read(_t, w) {
      const n = rec.read(native, 8192, AudioRecord.READ_NON_BLOCKING) >> 1;
      if (n <= 0) {
        if (n < 0) w.fill(0);
        return;
      }
      const count = Math.min(n, w.length);
      w.copyWithin(0, count);
      for (let i = 0; i < count; i++) w[w.length - count + i] = native.getShort(2 * (n - count + i)) / 32768;
    },
    stop() {
      try {
        rec.stop();
      } finally {
        rec.release();
      }
    },
  };
}
