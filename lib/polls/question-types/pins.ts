import type { PinPoint } from "../types.ts";

type Box = { left: number; top: number; width: number; height: number };

/**
 * Pozice kurzoru → souřadnice 0–1 vzhledem k obrázku právě vykreslenému
 * v `box` (getBoundingClientRect). Nezávisí na velikosti okna ani zoomu.
 */
export function toPinPoint(clientX: number, clientY: number, box: Box): PinPoint {
  const clamp = (value: number) => Math.min(1, Math.max(0, value));
  return {
    x: box.width > 0 ? clamp((clientX - box.left) / box.width) : 0,
    y: box.height > 0 ? clamp((clientY - box.top) / box.height) : 0,
  };
}

/** Posun bodu klávesnicí, vždy uvnitř obrázku. */
export function nudgePin(point: PinPoint, dx: number, dy: number): PinPoint {
  return { x: Math.min(1, Math.max(0, point.x + dx)), y: Math.min(1, Math.max(0, point.y + dy)) };
}

/** Umístění značky v CSS: střed značky přesně na bodě. */
export function pinStyle(point: PinPoint) {
  return { left: `${point.x * 100}%`, top: `${point.y * 100}%` };
}
