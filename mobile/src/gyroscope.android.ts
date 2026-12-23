import { Application } from '@nativescript/core';
import { gyroVector, NO_GYRO, type GyroVector } from '../../shared/dist/domain/gyroscope.js';

export function startGyroscope() {
  const manager: android.hardware.SensorManager = Application.android.context.getSystemService(
    android.content.Context.SENSOR_SERVICE,
  );
  const sensor = manager.getDefaultSensor(android.hardware.Sensor.TYPE_GYROSCOPE);
  let value: GyroVector = NO_GYRO;
  let time = -Infinity;
  const listener = new android.hardware.SensorEventListener({
    onAccuracyChanged() {},
    onSensorChanged(event: android.hardware.SensorEvent) {
      const v = event.values;
      value = gyroVector(v[0], v[1], v[2]);
      time = Date.now();
    },
  });
  const active = sensor && manager.registerListener(listener, sensor, android.hardware.SensorManager.SENSOR_DELAY_GAME);
  return {
    read: () => (Date.now() - time < 500 ? value : NO_GYRO),
    stop() {
      if (active) manager.unregisterListener(listener);
    },
  };
}
