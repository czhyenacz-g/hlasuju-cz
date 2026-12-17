export type ResultOption = { id: number; text: string; votes: number };

// Pořadí možností se NEPŘEŘAZUJE podle počtu hlasů — zachovává se
// pořadí zadané moderátorem (často stupnice typu Výborné → Špatné,
// kterou by přerovnání podle hlasů rozbilo).
//
// `selectedOptionId` je volitelné — když je zadané, zvýrazní se daná
// možnost jako "Vaše odpověď" (účastnický finální pohled) a ostatní
// pruhy se mírně ztlumí. Bez něj (moderátorský pohled) se nic nemění
// oproti původnímu vzhledu.
//
// `correctOptionId` (nepovinné) = vyhodnocení otázky se správnou
// odpovědí: správná zeleně s ✓, ostatní jemně červeně s ×. Kromě barvy
// vždy i ikona a text, aby to bylo srozumitelné i pro barvoslepé.
// Volající ho smí předat jen u UKONČENÉ otázky.
export function votesLabel(count: number): string {
  if (count === 1) return "hlas";
  return count >= 2 && count <= 4 ? "hlasy" : "hlasů";
}

// `large` = promítací režim (čitelné ze zadní řady) s písmeny odpovědí.
const LETTERS = "ABCDEFGHIJ";

export default function ResultsBarChart({
  options,
  totalVotes,
  selectedOptionId = null,
  selectedOptionIds,
  correctOptionId = null,
  correctOptionIds,
  leadingIds = [],
  large = false,
  columns = false,
}: {
  options: ResultOption[];
  totalVotes: number;
  selectedOptionId?: number | null;
  /** Vlastní výběr u otázky s více možnostmi (místo selectedOptionId). */
  selectedOptionIds?: number[];
  /** Nejúspěšnější možnosti ke zvýraznění; u vyhodnocené správné odpovědi se neukazují. */
  leadingIds?: number[];
  correctOptionId?: number | null;
  /** Více správných možností (více možností); má přednost před correctOptionId. */
  correctOptionIds?: number[];
  large?: boolean;
  /** Plátno s mnoha možnostmi: svislé sloupce vedle sebe, ať se vejdou všechny. */
  columns?: boolean;
}) {
  const selected = selectedOptionIds ?? (selectedOptionId === null ? [] : [selectedOptionId]);
  const highlightMode = selected.length > 0;
  const correctIds = (correctOptionIds ?? (correctOptionId === null ? [] : [correctOptionId])).filter((id) => options.some((option) => option.id === id));
  const evaluated = correctIds.length > 0;

  if (columns) return <ResultColumns options={options} totalVotes={totalVotes} correctIds={correctIds} leadingIds={evaluated ? [] : leadingIds} />;

  return (
    <div className={`flex flex-col ${large ? "gap-5 lg:gap-6" : "gap-4"}`}>
      {options.map((option, index) => {
        const percent = totalVotes > 0 ? Math.round((option.votes / totalVotes) * 100) : 0;
        const isSelected = selected.includes(option.id);
        const isLeading = !evaluated && leadingIds.includes(option.id);
        const isCorrect = evaluated && correctIds.includes(option.id);
        const wrapperClass = evaluated
          ? isCorrect
            ? "rounded-xl border-2 border-emerald-600 bg-emerald-50 p-3"
            : `rounded-xl border bg-red-50/60 p-3 ${isSelected ? "border-2 border-red-400" : "border-red-200"}`
          : isSelected
            ? "rounded-xl border-2 border-brand bg-brand/5 p-3"
            : "";
        const barClass = evaluated ? (isCorrect ? "bg-emerald-600" : "bg-red-300") : highlightMode && !isSelected && !isLeading ? "bg-brand/50" : "bg-brand";
        return (
          <div key={option.id} className={wrapperClass}>
            <div className={`mb-1 flex items-baseline justify-between ${large ? "flex-wrap gap-x-4 gap-y-1" : "gap-3"}`}>
              <span
                className={`${large ? "text-2xl lg:text-3xl" : "text-lg sm:text-xl"} ${
                  isSelected && !evaluated ? "font-bold text-brand" : isCorrect || isLeading ? "font-bold text-gray-900" : "font-medium text-gray-900"
                }`}
              >
                {evaluated && (
                  <span aria-hidden="true" className={`mr-2 font-bold ${isCorrect ? "text-emerald-700" : "text-red-700"}`}>
                    {isCorrect ? "✓" : "×"}
                  </span>
                )}
                {large && <span className="mr-3 font-bold text-brand">{LETTERS[index]}</span>}
                {option.text}
                {evaluated && !isCorrect && <span className="sr-only"> (nesprávná odpověď)</span>}
                {isCorrect && (
                  <span
                    className={`ml-2 inline-block whitespace-nowrap rounded-full bg-emerald-700 px-2 py-0.5 align-middle font-semibold text-white ${large ? "text-base 2xl:text-xl" : "text-xs"}`}
                  >
                    Správná odpověď
                  </span>
                )}
                {isLeading && (
                  <span
                    className={`ml-2 inline-block whitespace-nowrap rounded-full bg-brand-light px-2 py-0.5 align-middle font-semibold text-brand-dark ${large ? "text-base 2xl:text-xl" : "text-xs"}`}
                  >
                    {leadingIds.length > 1 ? "Shodně nejvíc" : "Nejvíc hlasů"}
                  </span>
                )}
                {isSelected && (
                  <span className="ml-2 rounded-full bg-brand px-2 py-0.5 align-middle text-xs font-semibold text-white">
                    Vaše odpověď
                  </span>
                )}
              </span>
              <span className={`shrink-0 font-mono ${large ? "text-xl font-semibold text-gray-700 lg:text-2xl" : "text-sm text-gray-500 sm:text-base"}`}>
                {percent} % · {option.votes} {votesLabel(option.votes)}
              </span>
            </div>
            <div className={`w-full overflow-hidden rounded-full bg-gray-100 ${large ? "h-6 lg:h-8" : "h-5 sm:h-7"}`}>
              <div
                className={`h-full rounded-full transition-all duration-500 ease-out ${barClass}`}
                style={{ width: `${percent}%` }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

/**
 * Sloupce vedle sebe pro plátno (5 a víc možností): počet a procenta nad
 * sloupcem, písmeno a text pod ním. Správné zeleně s ✓, ostatní × —
 * nikdy jen barvou.
 */
function ResultColumns({ options, totalVotes, correctIds, leadingIds }: { options: ResultOption[]; totalVotes: number; correctIds: number[]; leadingIds: number[] }) {
  const max = Math.max(1, ...options.map((option) => option.votes));
  const evaluated = correctIds.length > 0;
  return (
    <ul className="flex items-stretch gap-2 lg:gap-4">
      {options.map((option, index) => {
        const percent = totalVotes > 0 ? Math.round((option.votes / totalVotes) * 100) : 0;
        const isCorrect = correctIds.includes(option.id);
        const isLeading = leadingIds.includes(option.id);
        const bar = evaluated ? (isCorrect ? "bg-emerald-600" : "bg-red-300") : isLeading ? "bg-brand" : "bg-brand/70";
        return (
          <li key={option.id} className="flex min-w-0 flex-1 flex-col items-center">
            <span className="flex h-[clamp(9rem,38vh,26rem)] w-full flex-col items-center justify-end">
              <span className="mb-1 flex items-center gap-1 text-xl font-bold tabular-nums text-gray-900 lg:text-3xl">
                {evaluated && (
                  <span aria-hidden="true" className={isCorrect ? "text-emerald-700" : "text-red-700"}>
                    {isCorrect ? "✓" : "×"}
                  </span>
                )}
                {option.votes}
              </span>
              <span className="mb-1 text-base tabular-nums text-gray-600 lg:text-xl">{percent} %</span>
              <span
                className={`w-full max-w-[9rem] rounded-t-xl transition-all duration-500 ease-out ${option.votes === 0 ? "bg-gray-200" : bar}`}
                style={{ height: option.votes === 0 ? 4 : `${(option.votes / max) * 70}%` }}
              />
            </span>
            <span className="mt-2 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand text-base font-bold text-white lg:h-10 lg:w-10 lg:text-xl">{LETTERS[index]}</span>
            <span className={`mt-1 line-clamp-3 w-full break-words text-center text-base leading-snug lg:text-xl ${isCorrect || isLeading ? "font-bold text-gray-900" : "font-medium text-gray-800"}`}>
              {option.text}
            </span>
            <span className="sr-only">
              {`${option.votes} ${votesLabel(option.votes)}, ${percent} %`}
              {evaluated ? (isCorrect ? " (správná odpověď)" : " (nesprávná odpověď)") : ""}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
