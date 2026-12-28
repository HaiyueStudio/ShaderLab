/// <reference types="@nativescript/types-ios/lib/ios/objc-x86_64/objc!CoreMotion" />
import { gyroVector, NO_GYRO } from '../../shared/dist/domain/gyroscope.js';

export function startGyroscope(motion = false) {
  const manager = CMMotionManager.new();
  if (manager.gyroAvailable) {
    manager.gyroUpdateInterval = 1 / 60;
    manager.startGyroUpdates();
  }
  if (motion && manager.deviceMotionAvailable) {
    manager.deviceMotionUpdateInterval = 1 / 60;
    manager.startDeviceMotionUpdates();
  }
  return {
    motion(out: Float32Array) {
      const data = manager.deviceMotion;
      if (!data || NSProcessInfo.processInfo.systemUptime - data.timestamp > 0.5) return;
      const a = data.userAcceleration,
        g = data.gravity,
        r = data.attitude;
      out.set([a.x * 9.80665, a.y * 9.80665, a.z * 9.80665], 0);
      out.set([r.pitch, r.roll, r.yaw], 4);
      out.set([g.x, g.y, g.z], 8);
    },
    read() {
      const sample = manager.gyroData;
      if (!sample || NSProcessInfo.processInfo.systemUptime - sample.timestamp >= 0.5) return NO_GYRO;
      const { x, y, z } = sample.rotationRate;
      return gyroVector(x, y, z);
    },
    stop() {
      manager.stopGyroUpdates();
      if (motion) manager.stopDeviceMotionUpdates();
    },
  };
}
