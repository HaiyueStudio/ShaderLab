import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as gyro from '../../shared/dist/domain/gyroscope.js';

function nativeSource(platform, globals, core = {}) {
  const source = readFileSync(new URL('../src/gyroscope.' + platform + '.ts', import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  });
  const exports = {};
  vm.runInNewContext(outputText, {
    ...globals,
    exports,
    require: name => name === '@nativescript/core' ? core : gyro,
  });
  return exports.startGyroscope();
}

test('Android gyro preserves signed rates, drops stale samples and unregisters the same listener', () => {
  let listener, time = 1000;
  const sensor = {};
  const manager = {
    getDefaultSensor: () => sensor,
    registerListener(value, target) {
      assert.equal(target, sensor);
      listener = value;
      return true;
    },
    unregisterListener(value) {
      assert.equal(listener, value);
      listener = null;
    },
  };
  const hardware = {
    Sensor: { TYPE_GYROSCOPE: 4 },
    SensorManager: { SENSOR_DELAY_GAME: 1 },
    SensorEventListener: class { constructor(events) { Object.assign(this, events); } },
  };
  const source = nativeSource('android', {
    android: { hardware, content: { Context: { SENSOR_SERVICE: 'sensor' } } },
    Date: { now: () => time },
  }, { Application: { android: { context: { getSystemService: () => manager } } } });
  assert.deepEqual(source.read(), gyro.NO_GYRO);
  listener.onSensorChanged({ values: [-1, 0.5, 3] });
  assert.deepEqual(source.read(), [-1, 0.5, 3]);
  time += 501;
  assert.deepEqual(source.read(), gyro.NO_GYRO);
  source.stop();
  assert.equal(listener, null);
});

test('iOS gyro samples Core Motion in radians and discards old readings', () => {
  let running = false;
  const manager = {
    gyroAvailable: true,
    startGyroUpdates() { running = true; },
    stopGyroUpdates() { running = false; },
  };
  const processInfo = { systemUptime: 10 };
  const source = nativeSource('ios', {
    CMMotionManager: { new: () => manager },
    NSProcessInfo: { processInfo },
  });
  assert.ok(running);
  assert.deepEqual(source.read(), gyro.NO_GYRO);
  manager.gyroData = { timestamp: 10, rotationRate: { x: 2, y: -0.25, z: 0.5 } };
  assert.deepEqual(source.read(), [2, -0.25, 0.5]);
  processInfo.systemUptime++;
  assert.deepEqual(source.read(), gyro.NO_GYRO);
  source.stop();
  assert.ok(!running);
});
