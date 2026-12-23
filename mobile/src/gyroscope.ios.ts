/// <reference types="@nativescript/types-ios/lib/ios/objc-x86_64/objc!CoreMotion" />
import { gyroVector, NO_GYRO } from '../../shared/dist/domain/gyroscope.js';

export function startGyroscope() {
  const manager = CMMotionManager.new();
  if (manager.gyroAvailable) {
    manager.gyroUpdateInterval = 1 / 60;
    manager.startGyroUpdates();
  }
  return {
    read() {
      const sample = manager.gyroData;
      if (!sample || NSProcessInfo.processInfo.systemUptime - sample.timestamp >= 0.5) return NO_GYRO;
      const { x, y, z } = sample.rotationRate;
      return gyroVector(x, y, z);
    },
    stop() {
      manager.stopGyroUpdates();
    },
  };
}
