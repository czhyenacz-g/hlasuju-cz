/** Náhodné pořadí (Fisher–Yates), vstup nemění. */
export function shuffle<T>(items: T[], random: () => number = Math.random): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

export function moveItem<T>(items: T[], from: number, to: number): T[] {
  const result = [...items];
  const [item] = result.splice(from, 1);
  result.splice(to, 0, item);
  return result;
}

/** Kam spadne řádek `from` posunutý o `offset` px: kolik středů ostatních řádků je nad ním. */
export function dropIndex(centers: number[], from: number, offset: number): number {
  const center = centers[from] + offset;
  return centers.filter((other, index) => index !== from && (index < from ? other < center : other <= center)).length;
}
