import assert from 'node:assert/strict';
import {frameCamera,frameCloud} from '../../public/reconstruction/cloud-framing.mjs';

// A compact near subject plus a few distant points used to push the camera
// hundreds of metres back. The subject should now occupy most of the viewport.
const points = [];
for (let y = -10; y <= 10; y++) for (let x = -20; x <= 20; x++) points.push(x, y, 100);
points.push(0, 0, 1000, 0, 0, 1200);
const positions = new Float32Array(points), count = points.length / 3;
const wide = frameCloud(positions, count, 2, 48, 1000);
assert(wide.distance < 40, 'Distant points must not shrink the near subject');
const narrow = frameCloud(positions, count, .6, 48, 1000);
assert(narrow.distance > wide.distance, 'Portrait view must fit the horizontal extent');
for (const oblique of [false, true]) {
  const frame = frameCloud(positions, count, 2, 48, 1000, oblique);
  const back = frame.position.map((v, i) => (v - frame.target[i]) / frame.distance);
  const length = Math.hypot(back[0], back[2]);
  const right = [back[2] / length, 0, -back[0] / length];
  const up = [back[1] * right[2], back[2] * right[0] - back[0] * right[2], -back[1] * right[0]];
  const dot = (a, b) => a.reduce((sum, v, i) => sum + v * b[i], 0);
  let visible = 0;
  for (let i = 0; i < count - 2; i++) {
    const offset = [positions[i * 3], -positions[i * 3 + 1], -positions[i * 3 + 2]].map((v, j) => v - frame.position[j]);
    const depth = -dot(offset, back), halfHeight = depth * Math.tan(48 * Math.PI / 360);
    if (depth > 0 && Math.abs(dot(offset, right)) <= halfHeight * 2 && Math.abs(dot(offset, up)) <= halfHeight) visible++;
  }
  assert(visible / (count - 2) > .99, 'Fit must preserve the subject in both presets');
}
assert.equal(frameCloud(positions, count, 2, 48, 50), null);
assert.equal(frameCloud(new Float32Array(), 0, 2, 48, 1000), null);
const filtered = frameCloud(new Float32Array([0, 0, 20, 0, 0, 800]), 2, 2, 48, 100);
assert.equal(filtered.target[2], -20, 'Reset must respect the depth filter');
const cameraFrame = frameCamera(positions, count, 2, 1000);
assert.deepEqual(cameraFrame.position, [0, 0, 0], 'Initial view must preserve the capture perspective');
assert(cameraFrame.fov > 12 && cameraFrame.fov < 16, 'Telephoto content must fill the view instead of using a fixed 48 degree lens');
assert(frameCamera(positions, count, .6, 1000).fov > cameraFrame.fov, 'Portrait must widen the field of view');
assert.equal(frameCamera(positions, count, 2, 50), null);
assert.equal(frameCamera(new Float32Array(), 0, 2, 1000), null);
assert.equal(frameCamera(new Float32Array([NaN, 0, 1]), 1, 2, 1000), null);
console.log('Cloud framing passed: capture perspective, adaptive field of view, distant outliers, portrait, oblique visibility, empty/invalid data and depth filter.');
