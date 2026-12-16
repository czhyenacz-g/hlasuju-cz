"use client";

import { useEffect } from "react";

/**
 * Dokud je `active`, displej nezhasne (telefon lektora při výkladu).
 * Prohlížeč zámek uvolní při přepnutí jinam — po návratu se vyžádá znovu.
 * Bez podpory se nestane nic.
 */
export function useWakeLock(active: boolean) {
  useEffect(() => {
    if (!active || !("wakeLock" in navigator)) return;
    let cancelled = false;
    let lock: WakeLockSentinel | null = null;
    async function acquire() {
      if (document.visibilityState !== "visible") return;
      try {
        const next = await navigator.wakeLock.request("screen");
        if (cancelled) void next.release();
        else lock = next;
      } catch {
        // Např. úsporný režim baterie — displej se prostě chová jako obvykle.
      }
    }
    void acquire();
    document.addEventListener("visibilitychange", acquire);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", acquire);
      void lock?.release();
    };
  }, [active]);
}
