/**
 * Tři stavy Hlasovacího semaforu — pořadí = pořadí odpovědí (options.position)
 * slajdu "semaphore". Sdílí server (lib/polls/semaphore.ts) i obrazovky.
 * Barva nikdy není jediný nosič informace: vždy i text.
 */
export const SEMAPHORE_STATES = [
  { key: "green", label: "Rozumím", button: "bg-green-600 text-white hover:bg-green-700", light: "bg-green-500" },
  { key: "yellow", label: "Zpomalte", button: "bg-yellow-400 text-gray-900 hover:bg-yellow-500", light: "bg-yellow-400" },
  { key: "red", label: "Nerozumím", button: "bg-red-600 text-white hover:bg-red-700", light: "bg-red-500" },
] as const;

export type SemaphoreStateKey = (typeof SEMAPHORE_STATES)[number]["key"];

export function formatPublicCode(code: string) {
  return `${code.slice(0, 3)} ${code.slice(3)}`;
}
