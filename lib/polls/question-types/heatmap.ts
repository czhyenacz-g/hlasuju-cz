import type { PinPoint } from "../types.ts";

/**
 * Teplotní mapa bodů v obrázku. Počítá se na pevné mřížce odvozené jen
 * z poměru stran obrázku (ne z velikosti na obrazovce), takže na mobilu,
 * plátně i ve staženém PNG vypadá stejně — plátno se jen roztáhne.
 *
 * Je to odhad hustoty (Gaussovo jádro, normalizovaný na maximum), ne
 * procenta hlasů; tak se i popisuje v UI.
 */
export const HEATMAP_LONG_SIDE = 320;
/** Poloměr vlivu bodu (sigma) jako podíl delší strany obrázku. */
const SIGMA = 0.03;

export function heatmapSize(aspect: number): { width: number; height: number } {
  return aspect >= 1
    ? { width: HEATMAP_LONG_SIDE, height: Math.max(1, Math.round(HEATMAP_LONG_SIDE / aspect)) }
    : { width: Math.max(1, Math.round(HEATMAP_LONG_SIDE * aspect)), height: HEATMAP_LONG_SIDE };
}

/** Intenzita 0–1 po řádcích mřížky (1 = místo s největší koncentrací). */
export function computeHeatmap(points: PinPoint[], width: number, height: number): Float32Array {
  const grid = new Float32Array(width * height);
  const sigma = SIGMA * Math.max(width, height);
  const reach = Math.ceil(sigma * 3);
  for (const point of points) {
    const cx = point.x * width - 0.5;
    const cy = point.y * height - 0.5;
    for (let y = Math.max(0, Math.floor(cy - reach)); y <= Math.min(height - 1, Math.ceil(cy + reach)); y++) {
      for (let x = Math.max(0, Math.floor(cx - reach)); x <= Math.min(width - 1, Math.ceil(cx + reach)); x++) {
        grid[y * width + x] += Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / (2 * sigma * sigma));
      }
    }
  }
  let max = 0;
  for (const value of grid) if (value > max) max = value;
  if (max > 0) for (let i = 0; i < grid.length; i++) grid[i] /= max;
  return grid;
}

// Světlá → tmavá (čitelné i bez rozlišení barev), průhledná u nuly.
const STOPS: [number, number, number][] = [
  [255, 237, 120],
  [253, 160, 50],
  [226, 60, 30],
  [128, 10, 40],
];

/** Pixely RGBA pro ImageData. */
export function heatmapPixels(grid: Float32Array): Uint8ClampedArray<ArrayBuffer> {
  const pixels = new Uint8ClampedArray(grid.length * 4);
  grid.forEach((value, index) => {
    const position = value * (STOPS.length - 1);
    const from = Math.min(STOPS.length - 2, Math.floor(position));
    const t = position - from;
    for (let channel = 0; channel < 3; channel++) {
      pixels[index * 4 + channel] = STOPS[from][channel] + (STOPS[from + 1][channel] - STOPS[from][channel]) * t;
    }
    pixels[index * 4 + 3] = Math.min(1, value * 4) * 205;
  });
  return pixels;
}
