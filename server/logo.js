/* FUWA POS — logo de la mascota para el encabezado del ticket, como bitmap
   monocromo listo para GS v 0 (ESC/POS raster).

   Sin librería de imágenes: el blob y la sonrisa son las mismas curvas
   Bézier del componente Mascot (src/components/Mascot.jsx) — los mismos
   números del atributo `d` del SVG, solo que aquí ya están convertidos a
   puntos de control absolutos y se rasterizan a mano con relleno por
   scanline. Es el mismo criterio que el resto de escpos.js: ~100 líneas
   sin dependencias en vez de tirar de una librería de gráficos para dibujar
   un blob y una sonrisa. */

function cubicPoint(p0, p1, p2, p3, t) {
  const mt = 1 - t;
  const a = mt * mt * mt, b = 3 * mt * mt * t, c = 3 * mt * t * t, d = t * t * t;
  return [
    a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0],
    a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1],
  ];
}

function outline(segs, stepsPerSeg = 20) {
  const pts = [segs[0][0]];
  for (const [p0, p1, p2, p3] of segs) {
    for (let i = 1; i <= stepsPerSeg; i++) pts.push(cubicPoint(p0, p1, p2, p3, i / stepsPerSeg));
  }
  return pts;
}

// Puntos de control absolutos del path del blob en Mascot.jsx (viewBox 100×100):
// "M50 14c20 0 32 14 32 30 0 10-6 14-14 16-6 1.5-12 2-18 2s-12-.5-18-2c-8-2-14-6-14-16 0-16 12-30 32-30z"
const BLOB_SEGS = [
  [[50, 14], [70, 14], [82, 28], [82, 44]],
  [[82, 44], [82, 54], [76, 58], [68, 60]],
  [[68, 60], [62, 61.5], [56, 62], [50, 62]],
  [[50, 62], [44, 62], [38, 61.5], [32, 60]],
  [[32, 60], [24, 58], [18, 54], [18, 44]],
  [[18, 44], [18, 28], [30, 14], [50, 14]],
];
// Sonrisa (trazo, no relleno): "M40 52c3 4 7 6 10 6s7-2 10-6"
const SMILE_SEGS = [
  [[40, 52], [43, 56], [47, 58], [50, 58]],
  [[50, 58], [53, 58], [57, 56], [60, 52]],
];

// Relleno por scanline, par-impar: para cada fila, ordena los cruces del
// polígono con esa altura y pinta entre cruces consecutivos de dos en dos.
function fillPolygon(grid, w, h, poly, value) {
  for (let y = 0; y < h; y++) {
    const xs = [];
    for (let i = 0; i < poly.length; i++) {
      const [x1, y1] = poly[i];
      const [x2, y2] = poly[(i + 1) % poly.length];
      if ((y1 <= y && y2 > y) || (y2 <= y && y1 > y)) xs.push(x1 + ((y - y1) / (y2 - y1)) * (x2 - x1));
    }
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const from = Math.max(0, Math.round(xs[i])), to = Math.min(w - 1, Math.round(xs[i + 1]));
      for (let x = from; x <= to; x++) grid[y * w + x] = value;
    }
  }
}

// Traza una polilínea con grosor, redondeando cada tramo a un disco. Se usa
// para "borrar" la sonrisa dentro del blob ya relleno (value = 0).
function strokePolyline(grid, w, h, pts, thickness, value) {
  const r = thickness / 2;
  const r2 = r * r;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [x1, y1] = pts[i], [x2, y2] = pts[i + 1];
    const steps = Math.ceil(Math.hypot(x2 - x1, y2 - y1)) + 1;
    for (let s = 0; s <= steps; s++) {
      const cx = x1 + (x2 - x1) * (s / steps), cy = y1 + (y2 - y1) * (s / steps);
      for (let dy = -Math.ceil(r); dy <= Math.ceil(r); dy++) {
        for (let dx = -Math.ceil(r); dx <= Math.ceil(r); dx++) {
          if (dx * dx + dy * dy > r2) continue;
          const px = Math.round(cx + dx), py = Math.round(cy + dy);
          if (px >= 0 && px < w && py >= 0 && py < h) grid[py * w + px] = value;
        }
      }
    }
  }
}

/* Bitmap monocromo (1 = tinta), escalado del viewBox 100×100 a `widthDots`.
   La caja 12,8 – 88,68 es el contorno del blob (18-82, 14-62) más un
   pequeño margen, igual que se ve recortado en la app. */
function buildBitmap(widthDots) {
  const BOX = { x0: 12, y0: 8, x1: 88, y1: 68 };
  const scale = widthDots / (BOX.x1 - BOX.x0);
  const heightDots = Math.round((BOX.y1 - BOX.y0) * scale);
  const toPx = ([x, y]) => [(x - BOX.x0) * scale, (y - BOX.y0) * scale];

  const grid = new Uint8Array(widthDots * heightDots);
  fillPolygon(grid, widthDots, heightDots, outline(BLOB_SEGS).map(toPx), 1);
  strokePolyline(grid, widthDots, heightDots, outline(SMILE_SEGS, 24).map(toPx), 3.5 * scale, 0);
  return { width: widthDots, height: heightDots, grid };
}

/* Empaqueta a bytes ESC/POS: 1 bit por punto, MSB primero, fila redondeada
   al byte. 200 se eligió porque es múltiplo de 8 (25 bytes por fila exactos,
   sin relleno) — cómodo, no obligatorio. Se calcula una sola vez al cargar
   el módulo: el logo no cambia entre tickets. */
function packRaster(widthDots = 200) {
  const { width, height, grid } = buildBitmap(widthDots);
  const bytesPerRow = Math.ceil(width / 8);
  const data = Buffer.alloc(bytesPerRow * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!grid[y * width + x]) continue;
      data[y * bytesPerRow + (x >> 3)] |= 0x80 >> (x & 7);
    }
  }
  return { width, height, bytesPerRow, data };
}

export const FUWA_LOGO = packRaster();
