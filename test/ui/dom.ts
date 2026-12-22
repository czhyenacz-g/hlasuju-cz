// Globální DOM pro Reactové testy — importovat jako první (před Reactem).
import { JSDOM } from "jsdom";

export const dom = new JSDOM("<!doctype html><body></body>", { url: "https://hlasuju.test/123456", pretendToBeVisual: true });
for (const key of ["window", "document", "localStorage", "HTMLElement", "Element", "Node", "Event"] as const) {
  Object.defineProperty(globalThis, key, { value: key === "window" ? dom.window : dom.window[key], configurable: true });
}
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
