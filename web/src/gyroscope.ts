import { gyroVector, NO_GYRO, type GyroVector } from '../../shared/dist/domain/gyroscope.js';

type MotionAPI = { requestPermission?: () => Promise<string> };

export class WebGyroscope {
  acceleration: GyroVector = NO_GYRO;
  orientation: GyroVector = NO_GYRO;
  private readonly orient = (e: DeviceOrientationEvent) => {
    const k = Math.PI / 180;
    this.orientation = gyroVector((e.beta ?? 0) * k, (e.gamma ?? 0) * k, (e.alpha ?? 0) * k);
  };
  private listening = false;
  private enabled = false;
  private granted = false;
  private sample: GyroVector = NO_GYRO;
  private updated = -Infinity;

  constructor(
    private readonly host: Window = window,
    private readonly api: MotionAPI | undefined = globalThis.DeviceMotionEvent as MotionAPI | undefined,
  ) {}

  get needsPermission() {
    return !!this.api?.requestPermission && !this.granted;
  }

  async requestPermission() {
    if (!this.api?.requestPermission) return true;
    try {
      this.granted = (await this.api.requestPermission()) === 'granted';
    } catch {
      this.granted = false;
    }
    this.configure(this.enabled);
    return this.granted;
  }

  private readonly motion = (event: DeviceMotionEvent) => {
    const a = event.acceleration;
    this.acceleration = gyroVector(a?.x ?? 0, a?.y ?? 0, a?.z ?? 0);
    const rate = event.rotationRate;
    const radians = Math.PI / 180;
    this.sample =
      rate && rate.beta != null && rate.gamma != null && rate.alpha != null
        ? gyroVector(rate.beta * radians, rate.gamma * radians, rate.alpha * radians)
        : NO_GYRO;
    this.updated = performance.now();
  };

  configure(enabled: boolean) {
    this.enabled = enabled;
    const listen = enabled && !!this.api && !this.needsPermission;
    if (listen === this.listening) return;
    if (listen) {
      try {
        this.host.addEventListener('devicemotion', this.motion);
        this.host.addEventListener('deviceorientation', this.orient);
      } catch {
        this.host.removeEventListener('devicemotion', this.motion);
        return;
      } // Motion is unavailable in this browsing context.
    } else {
      this.host.removeEventListener('devicemotion', this.motion);
      this.host.removeEventListener('deviceorientation', this.orient);
      this.orientation = this.acceleration = NO_GYRO;
      this.sample = NO_GYRO;
    }
    this.listening = listen;
  }

  read(): GyroVector {
    return this.listening && performance.now() - this.updated < 500 ? this.sample : NO_GYRO;
  }
}
