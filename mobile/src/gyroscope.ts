// NativeScript resolves the platform implementation. Browser-based runtime tests have no sensor.
import { NO_GYRO, type GyroVector } from '../../shared/dist/domain/gyroscope.js';

export function startGyroscope(_motion = false): {
  motion?(out: Float32Array): void;
  read(): GyroVector;
  stop(): void;
} {
  return { read: () => NO_GYRO, stop() {} };
}
