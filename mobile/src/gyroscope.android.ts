import { Application } from '@nativescript/core';
import { gyroVector, NO_GYRO, type GyroVector } from '../../shared/dist/domain/gyroscope.js';

export function startGyroscope(motion = false) {
  const manager: android.hardware.SensorManager = Application.android.context.getSystemService(
    android.content.Context.SENSOR_SERVICE,
  );
  const sensor = manager.getDefaultSensor(android.hardware.Sensor.TYPE_GYROSCOPE);
  let value: GyroVector = NO_GYRO;
  let time = -Infinity;
  const S = android.hardware.Sensor;
  const latest = new Float32Array(12),
    times = [0, 0, 0],
    rotation = motion ? Array.create('float', 9) : undefined,
    angles = motion ? Array.create('float', 3) : undefined;
  const listener = new android.hardware.SensorEventListener({
    onAccuracyChanged() {},
    onSensorChanged(event: android.hardware.SensorEvent) {
      const v = event.values;
      if (motion && rotation && angles && event.sensor.getType() !== S.TYPE_GYROSCOPE) {
        const type = event.sensor.getType();
        if (type === S.TYPE_LINEAR_ACCELERATION) {
          latest.set([v[0], v[1], v[2]]);
          times[0] = Date.now();
        }
        if (type === S.TYPE_GRAVITY) {
          latest.set([-v[0] / 9.80665, -v[1] / 9.80665, -v[2] / 9.80665], 8);
          times[2] = Date.now();
        }
        if (type === S.TYPE_ROTATION_VECTOR) {
          android.hardware.SensorManager.getRotationMatrixFromVector(rotation, v);
          android.hardware.SensorManager.getOrientation(rotation, angles);
          latest.set([angles[1], angles[2], angles[0]], 4);
          times[1] = Date.now();
        }
        return;
      }
      value = gyroVector(v[0], v[1], v[2]);
      time = Date.now();
    },
  });
  if (motion)
    for (const id of [S.TYPE_LINEAR_ACCELERATION, S.TYPE_GRAVITY, S.TYPE_ROTATION_VECTOR]) {
      const device = manager.getDefaultSensor(id);
      if (device) manager.registerListener(listener, device, android.hardware.SensorManager.SENSOR_DELAY_GAME);
    }
  sensor && manager.registerListener(listener, sensor, android.hardware.SensorManager.SENSOR_DELAY_GAME);
  return {
    motion(out: Float32Array) {
      for (let i = 0; i < 3; i++) if (Date.now() - times[i]! < 500) out.set(latest.subarray(i * 4, i * 4 + 3), i * 4);
    },
    read: () => (Date.now() - time < 500 ? value : NO_GYRO),
    stop() {
      manager.unregisterListener(listener);
    },
  };
}
