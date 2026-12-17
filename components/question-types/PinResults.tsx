"use client";

import { useEffect, useRef, useState } from "react";
import { computeHeatmap, heatmapPixels, heatmapSize } from "../../lib/polls/question-types/heatmap.ts";
import { pinStyle } from "../../lib/polls/question-types/pins.ts";
import type { CorrectArea, PinAnswers, PinPoint, QuestionImage } from "../../lib/polls/types.ts";

type View = "points" | "heatmap" | "image";
const VIEWS: { view: View; label: string }[] = [
  { view: "points", label: "Jednotlivé body" },
  { view: "heatmap", label: "Teplotní mapa" },
  { view: "image", label: "Původní obrázek" },
];

/** Teplotní mapa na plátno v rozlišení mřížky; CSS (nebo PNG) ji jen roztáhne. */
function heatmapCanvas(points: PinPoint[], aspect: number): HTMLCanvasElement {
  const { width, height } = heatmapSize(aspect);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.getContext("2d")?.putImageData(new ImageData(heatmapPixels(computeHeatmap(points, width, height)), width, height), 0, 0);
  return canvas;
}

/**
 * Výsledky „Bod v obrázku“: body / teplotní mapa / samotný obrázek.
 * `imageProxyUrl` (jen moderátor) = tentýž obrázek z vlastní domény, bez
 * něj prohlížeč nedovolí uložit PNG.
 */
export default function PinResults({
  image,
  endpoint,
  respondents,
  imageProxyUrl,
  fitHeight,
  fileName = "bod-v-obrazku",
  correctArea = null,
}: {
  image: QuestionImage | undefined;
  endpoint: string;
  respondents: number;
  imageProxyUrl?: string;
  fitHeight?: string;
  fileName?: string;
  /** Vyznačená správná oblast (jen u ukončené otázky). */
  correctArea?: CorrectArea | null;
}) {
  const [view, setView] = useState<View>("points");
  const [points, setPoints] = useState<PinPoint[] | null>(null);
  const [error, setError] = useState(false);
  const [download, setDownload] = useState<"idle" | "working" | "error">("idle");
  const [reload, setReload] = useState(0);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    setError(false);
    fetch(endpoint, { cache: "no-store", signal: controller.signal })
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error())))
      .then((data: PinAnswers) => setPoints(data.points))
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, [endpoint, respondents, reload]);

  const aspect = image ? image.width / image.height : 1;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (view !== "heatmap" || !canvas || !points) return;
    const source = heatmapCanvas(points, aspect);
    canvas.width = source.width;
    canvas.height = source.height;
    canvas.getContext("2d")?.drawImage(source, 0, 0);
  }, [view, points, aspect]);

  async function downloadPng() {
    if (!image || !points || !imageProxyUrl) return;
    setDownload("working");
    try {
      const response = await fetch(imageProxyUrl);
      if (!response.ok) throw new Error();
      const bitmap = await createImageBitmap(await response.blob());
      const canvas = document.createElement("canvas");
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const context = canvas.getContext("2d");
      if (!context) throw new Error();
      context.drawImage(bitmap, 0, 0);
      if (view === "heatmap") {
        context.imageSmoothingQuality = "high";
        context.drawImage(heatmapCanvas(points, aspect), 0, 0, canvas.width, canvas.height);
      } else if (view === "points") {
        const radius = Math.max(5, Math.max(canvas.width, canvas.height) * 0.009);
        for (const point of points) {
          for (const [size, color] of [[1.5, "#293244"], [1.3, "#ffffff"], [0.9, "#6558B4"]] as const) {
            context.beginPath();
            context.arc(point.x * canvas.width, point.y * canvas.height, radius * size, 0, Math.PI * 2);
            context.fillStyle = color;
            context.fill();
          }
        }
      }
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
      if (!blob) throw new Error();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${fileName}-${view === "points" ? "body" : view === "heatmap" ? "teplotni-mapa" : "original"}.png`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setDownload("idle");
    } catch {
      setDownload("error");
    }
  }

  if (!image) return <p className="text-gray-600">Obrázek k otázce chybí.</p>;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label="Zobrazení výsledků" className="flex flex-wrap gap-1 rounded-xl bg-gray-100 p-1">
          {VIEWS.map((item) => (
            <button
              key={item.view}
              type="button"
              aria-pressed={view === item.view}
              onClick={() => setView(item.view)}
              className={`min-h-[40px] rounded-lg px-3 text-sm font-semibold focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand/30 ${
                view === item.view ? "bg-white text-brand-dark shadow-soft" : "text-gray-700 hover:text-brand"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
        {imageProxyUrl && (
          <button
            type="button"
            onClick={downloadPng}
            disabled={!points || download === "working"}
            className="min-h-[44px] rounded-xl border-2 border-gray-200 bg-white px-4 text-sm font-semibold text-gray-800 hover:border-brand hover:text-brand disabled:opacity-60"
          >
            {download === "working" ? "Připravuji…" : "Stáhnout PNG"}
          </button>
        )}
      </div>

      <div className="relative mx-auto w-full" style={fitHeight ? { width: `min(100%, calc(${fitHeight} * ${aspect}))` } : undefined}>
        {/* eslint-disable-next-line @next/next/no-img-element -- viz components/QuestionImage.tsx */}
        <img src={image.url} alt={image.alt || "Obrázek k otázce"} width={image.width} height={image.height} className="block h-auto w-full" />
        {correctArea && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute rounded border-[3px] border-dashed border-emerald-600 bg-emerald-400/15"
            style={{ left: `${correctArea.x * 100}%`, top: `${correctArea.y * 100}%`, width: `${correctArea.width * 100}%`, height: `${correctArea.height * 100}%` }}
          />
        )}
        {view === "heatmap" && <canvas ref={canvasRef} aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full" />}
        {view === "points" &&
          points?.map((point, index) => (
            <span
              key={index}
              data-result-pin
              aria-hidden="true"
              style={pinStyle(point)}
              className="pointer-events-none absolute h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-brand shadow-[0_0_0_1px_#293244]"
            />
          ))}
      </div>

      {correctArea && <p className="text-sm font-semibold text-emerald-800">✓ Správná oblast je vyznačená zelenou přerušovanou čarou.</p>}
      {view === "heatmap" && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-gray-600">
          <span>méně</span>
          <span aria-hidden="true" className="h-3 w-32 rounded-full bg-gradient-to-r from-[#FFED78] via-[#E23C1E] to-[#800A28]" />
          <span>více bodů</span>
          <span className="basis-full text-xs">Orientační znázornění, kde se body soustředí. Nejde o přesné podíly hlasů.</span>
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-700">
          Body se nepodařilo načíst.{" "}
          <button type="button" onClick={() => setReload((value) => value + 1)} className="font-semibold underline">
            Zkusit znovu
          </button>
        </p>
      )}
      {download === "error" && (
        <p role="alert" className="text-sm text-red-700">
          PNG se nepodařilo připravit. Zkuste to prosím znovu.
        </p>
      )}
    </div>
  );
}
