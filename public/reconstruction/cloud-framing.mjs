// Preserve the photograph's perspective for the initial/front view. Fit the
// angular coverage instead of moving the camera into the reconstructed scene.
export function frameCamera(positions, count, aspect, zLimit) {
  const rays = [], depths = [];
  const stride = Math.max(1, Math.ceil(count / 12000));
  for (let i = 0; i < count; i += stride) {
    const x = positions[i * 3], y = -positions[i * 3 + 1], z = positions[i * 3 + 2];
    if ([x, y, z].every(Number.isFinite) && z > 0 && z <= zLimit) {
      rays.push([x / z, y / z, -1]); depths.push(z);
    }
  }
  if (!rays.length) return null;
  const quantile = (values, q) => {
    values.sort((a, b) => a - b);
    return values[Math.floor((values.length - 1) * q)];
  };
  const center = [0, 1].map(axis => (quantile(rays.map(p => p[axis]), .005) + quantile(rays.map(p => p[axis]), .995)) / 2);
  const depth = quantile(depths, .5), target = [center[0] * depth, center[1] * depth, -depth];
  const distance = Math.hypot(...target), back = target.map(v => -v / distance);
  const rightLength = Math.hypot(back[0], back[2]);
  const right = [back[2] / rightLength, 0, -back[0] / rightLength];
  const up = [back[1] * right[2], back[2] * right[0] - back[0] * right[2], -back[1] * right[0]];
  const dot = (a, b) => a.reduce((sum, v, i) => sum + v * b[i], 0);
  const extents = rays.map(ray => {
    const forward = -dot(ray, back);
    return Math.max(Math.abs(dot(ray, right)) / Math.max(aspect, .01), Math.abs(dot(ray, up))) / Math.max(forward, .0001);
  });
  const fov = Math.max(1, Math.min(120, 2 * Math.atan(quantile(extents, .995) / .88) * 180 / Math.PI));
  return {target, position: [0, 0, 0], distance, fov};
}

// Fit the visible cloud in camera space. Distant sparse points must not force
// the camera back by half the entire depth range. This only changes framing.
export function frameCloud(positions, count, aspect, fov, zLimit, oblique = false) {
  const samples = [];
  const stride = Math.max(1, Math.ceil(count / 12000));
  for (let i = 0; i < count; i += stride) {
    const x = positions[i * 3], y = -positions[i * 3 + 1], z = -positions[i * 3 + 2];
    if ([x, y, z].every(Number.isFinite) && z < 0 && -z <= zLimit) samples.push([x, y, z]);
  }
  if (!samples.length) return null;
  const quantile = (values, q) => {
    values.sort((a, b) => a - b);
    return values[Math.floor((values.length - 1) * q)];
  };
  const direction = oblique ? [.65, .25, 1] : [0, 0, 1];
  const length = Math.hypot(...direction);
  const back = direction.map(v => v / length);
  const rightLength = Math.hypot(back[0], back[2]);
  const right = [back[2] / rightLength, 0, -back[0] / rightLength];
  const up = [back[1] * right[2], back[2] * right[0] - back[0] * right[2], -back[1] * right[0]];
  // Reserve a little breathing room on all sides of the perspective projection.
  const tanY = Math.tan(fov * Math.PI / 360) * .88, tanX = tanY * Math.max(aspect, .01);
  const dot = (a, b) => a.reduce((sum, v, i) => sum + v * b[i], 0);
  const projected = samples.map(p => [dot(p, right), dot(p, up), dot(p, back)]);
  // Solve the left/right and top/bottom frustum constraints together. Using
  // camera-space constraints keeps both near and distant geometry in balance.
  const bounds = (axis, tangent) => [
    quantile(projected.map(p => p[axis] + p[2] * tangent), .995),
    quantile(projected.map(p => p[axis] - p[2] * tangent), .005)
  ];
  const horizontal = bounds(0, tanX), vertical = bounds(1, tanY);
  const targetZ = quantile(projected.map(p => p[2]), .5);
  const cameraZ = Math.max(
    (horizontal[0] - horizontal[1]) / (2 * tanX),
    (vertical[0] - vertical[1]) / (2 * tanY),
    quantile(projected.map(p => p[2]), .995) + .1,
    targetZ + 1
  );
  const centerX = (horizontal[0] + horizontal[1]) / 2;
  const centerY = (vertical[0] + vertical[1]) / 2;
  const target = back.map((v, i) => right[i] * centerX + up[i] * centerY + v * targetZ);
  const distance = cameraZ - targetZ;
  return {target, position: target.map((v, i) => v + back[i] * distance), distance};
}
