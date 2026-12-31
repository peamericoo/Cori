// Cori is built from rotated ellipsoids. Cast orthographic rays into each solid's
// screen bounds, keep the closest hit and light it using the actual surface normal.
export function flight(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const n = canvas.width;
  const frame = ctx.createImageData(n, n);
  const pixels = frame.data;
  const z = new Float32Array(n * n);
  const scale = n / 255;
  const smooth = (x: number) => {
    x = Math.min(1, Math.max(0, x));
    return x * x * (3 - 2 * x);
  };
  return (time: number) => {
    pixels.fill(0);
    z.fill(-Infinity);
    const relief = smooth((time - 260) / 790);
    const turn =
      relief *
      (0.61 * Math.sin(Math.PI * smooth((time - 230) / 1250)) -
        0.18 * Math.sin(Math.PI * smooth((time - 1300) / 990)));
    const c = Math.cos(turn),
      s = Math.sin(turn);
    const hop = Math.sin(Math.PI * smooth((time - 590) / 1070));
    const lift = 11 * hop + 1.3 * Math.sin(time * 0.004);
    const tilt = 0.115 * Math.sin(Math.PI * smooth((time - 1240) / 1120));
    const wave = Math.sin(Math.PI * smooth((time - 1150) / 1280));
    function solid(
      x: number,
      y: number,
      d: number,
      a: number,
      b: number,
      h: number,
      color: number,
      angle = 0,
      head = false,
    ) {
      if (head) {
        const ct = Math.cos(tilt),
          st = Math.sin(tilt);
        const dx = x * ct - (y + 25) * st;
        y = x * st + (y + 25) * ct - 25;
        x = dx;
        angle += tilt;
      }
      const ox = n * 0.5 + (x * c + d * s) * scale,
        oy = n * 0.5 + (y - lift) * scale,
        oz = d * c - x * s;
      const u = Math.cos(angle),
        v = Math.sin(angle);
      const aa = 1 / (a * a),
        bb = 1 / (b * b),
        hh = 1 / (h * h);
      const k = u * u * aa + v * v * bb,
        l = u * v * (aa - bb);
      const xx = c * c * k + s * s * hh,
        xy = c * l,
        xz = c * s * (hh - k),
        yy = v * v * aa + u * u * bb,
        yz = -s * l,
        zz = s * s * k + c * c * hh;
      const width = scale * Math.sqrt(c * c * (a * a * u * u + b * b * v * v) + s * s * h * h);
      const height = scale * Math.sqrt(a * a * v * v + b * b * u * u);
      const right = Math.min(n, Math.ceil(ox + width)),
        bottom = Math.min(n, Math.ceil(oy + height));
      const left = Math.max(0, Math.floor(ox - width));
      const red = color >> 16,
        green = (color >> 8) & 255,
        blue = color & 255;
      for (let row = Math.max(0, Math.floor(oy - height)); row < bottom; row++) {
        const dy = (row + 0.5 - oy) / scale;
        for (let col = left; col < right; col++) {
          const dx = (col + 0.5 - ox) / scale;
          const linear = xz * dx + yz * dy;
          const delta = linear * linear - zz * (xx * dx * dx + 2 * xy * dx * dy + yy * dy * dy - 1);
          if (delta < 0) continue;
          const dz = (Math.sqrt(delta) - linear) / zz;
          const i = row * n + col;
          if (oz + dz <= z[i]) continue;
          z[i] = oz + dz;
          let gain = 1,
            light = 0;
          // The opening silhouette has flat colors. Its projection and
          // occlusion are identical, but it does not need surface lighting.
          if (relief) {
            const nx = xx * dx + xy * dy + xz * dz,
              ny = xy * dx + yy * dy + yz * dz,
              nz = linear + zz * dz;
            const norm = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
            const diffuse = Math.max(0, (-0.49 * nx - 0.62 * ny + 0.61 * nz) * norm);
            // Keep the original powers for the 3D shader without per-pixel
            // calls to Math.pow. These are the hot loops on the main thread.
            const rimBase = 1 - nz * norm;
            const rim = rimBase * rimBase * rimBase;
            const specular = Math.max(0, (-0.27 * nx - 0.32 * ny + 0.906 * nz) * norm);
            const specular3 = specular * specular * specular;
            const specular6 = specular3 * specular3;
            const shine = specular6 * specular6;
            gain += relief * (0.365 * diffuse - 0.3);
            light = relief * (rim * 47 + shine * 13);
          }
          // A single cream heart follows the head surface, even in profile.
          let paint = 0;
          if (color === 0x75886c) {
            const localX = dx * c - dz * s;
            const lx = Math.abs(localX * u + dy * v);
            const ly = dy * u - localX * v;
            const edge = Math.sqrt(Math.max(0, 1 - ((lx - 26) / 34) ** 2));
            const top = -4 - 34 * edge;
            const curve = lx / 61;
            const curve3 = curve * curve * curve;
            const bottom = 52 - 0.14 * lx - 0.006 * lx * lx - 18 * curve3 * curve3 * curve3;
            paint = smooth(Math.min(ly - top, bottom - ly, 61 - lx, dx * s + dz * c) * 0.65);
          }
          pixels[4 * i] = (red + paint * 138) * gain + light;
          pixels[4 * i + 1] = (green + paint * 93) * gain + light * 0.93;
          pixels[4 * i + 2] = (blue + paint * 89) * gain + light * 0.75;
          pixels[4 * i + 3] = 255;
        }
      }
    }
    const blink =
      1 -
      0.94 *
        Math.max(
          0,
          Math.cos((time - 505) * 0.019) * (Math.abs(time - 505) < 85 ? 1 : 0),
          Math.cos((time - 1940) * 0.019) * (Math.abs(time - 1940) < 85 ? 1 : 0),
        );
    for (const sign of [-1, 1]) {
      for (let j = -1; j <= 1; j++)
        solid(17 * sign + j * 7, 95 + sign * hop * 4, 12, 6, 8, 13, 0xda8a24, 0.15 * sign);
      const angle =
        sign * (0.39 + 0.68 * hop + (sign > 0 ? wave * (1.76 + 0.26 * Math.sin(time * 0.016)) : 0));
      for (let j = -1; j <= 1; j++) {
        const reach = 28 - j * j * 5;
        solid(
          sign * 46 + reach * Math.sin(angle) + j * 9 * Math.cos(angle),
          17 + reach * Math.cos(angle) - j * 9 * Math.sin(angle),
          8,
          12,
          31 - j * j * 4,
          17,
          0x205951,
          -angle,
        );
      }
      solid(
        sign * 46 + 13 * Math.sin(angle),
        17 + 13 * Math.cos(angle),
        12,
        21,
        29,
        22,
        0x285e58,
        -angle,
      );
    }
    solid(0, 35, 0, 50, 61, 39, 0x7b896b);
    solid(0, 44, 16, 38, 46, 27, 0xffe9c7);
    for (const [x, y] of [
      [0, 34],
      [-12, 42],
      [12, 42],
      [0, 50],
    ])
      solid(x, y, 42 - x * x * 0.012, 3.5, 4, 2, 0xcb8430);
    const face = (
      x: number,
      y: number,
      d: number,
      a: number,
      b: number,
      h: number,
      color: number,
      angle = 0,
    ) => solid(x, y, d, a, b, h, color, angle, true);
    face(0, -28, 6, 71, 55, 52, 0x75886c);
    face(-5, -87, 5, 5, 17, 6, 0x637957, -0.62);
    face(4, -86, 5, 5, 13, 6, 0x829878, 0.39);
    face(42, -71, 30, 17, 7, 5, 0xe19528, -0.46);
    face(41, -72, 34, 11, 1.05, 1.4, 0xbd6915, -0.46);
    const surface = (x: number, y: number) =>
      6 + 52 * Math.sqrt(Math.max(0, 1 - (x / 71) ** 2 - ((y + 28) / 55) ** 2));
    for (const sign of [-1, 1]) {
      // Sweep short arcs over the forehead, tapered at their ends.
      for (let j = -6; j <= 6; j++) {
        const x = sign * (29 + j * 1.95),
          y = -46 + 0.086 * j * j + j * 0.09;
        face(x, y, surface(x, y), 2.6, 2.2 - 0.04 * j * j, 1.4, 0x263c3c, sign * j * 0.09);
      }
      const ex = 25 * sign;
      face(ex, -20, 52, 13.9, 15.5 * blink, 8, 0x14313b);
      if (blink > 0.42) {
        face(27 * sign, -23, 54, 14, 12 * blink, 5, 0x14313b);
        face(39 * sign, -29, 49, 6, 1.8, 2, 0x163234, -sign * 0.48);
        face(ex, -19, 58, 10, 11 * blink, 4, 0x0d2431);
        face(ex - 3.3, -25, 61, 3.7, 3.8 * blink, 2, 0xfffcf3);
        face(ex + 4, -15, 61, 1.65, 1.65, 1.4, 0xc9e3de);
      }
      face(sign * 38, -5, surface(38, -5), 7.5, 3.3, 2.4, 0xf9b58f, -sign * 0.16);
    }
    for (let j = 0; j < 21; j++) {
      const width = 8.3 - 0.36 * j;
      face(0, -9 + j * 0.69, 56 + j * 0.05, width, 4.5 - j * 0.135, 4.6, 0xd58a22);
    }
    face(0, -10, 57, 8.3, 4.9, 5, 0xf3a738);
    ctx.putImageData(frame, 0, 0);
  };
}
