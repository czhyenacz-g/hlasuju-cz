import type { QuestionType } from "../../lib/polls/types.ts";

/** Malá ukázka, jak se na otázku daného typu odpovídá (výběr typu v editoru). Jen dekorace. */
export default function TypeSample({ type }: { type: QuestionType }) {
  return (
    <svg viewBox="0 0 96 52" aria-hidden="true" className="h-auto w-full max-w-[120px]">
      <rect x="0.5" y="0.5" width="95" height="51" rx="8" className="fill-cream stroke-gray-200" />
      <Sample type={type} />
    </svg>
  );
}

const ROWS = [8, 21, 34];

function Sample({ type }: { type: QuestionType }) {
  switch (type) {
    case "single":
      return ROWS.map((y, index) => (
        <g key={y}>
          <circle cx="15" cy={y + 5} r="4.5" strokeWidth="1.5" className={index === 1 ? "fill-brand stroke-brand" : "fill-white stroke-gray-400"} />
          <rect x="26" y={y + 2.5} width={[52, 44, 36][index]} height="5" rx="2.5" className={index === 1 ? "fill-brand" : "fill-gray-300"} />
        </g>
      ));
    case "multiple":
      return ROWS.map((y, index) => (
        <g key={y}>
          <rect x="10.5" y={y + 0.5} width="9" height="9" rx="2" strokeWidth="1.5" className={index !== 1 ? "fill-brand stroke-brand" : "fill-white stroke-gray-400"} />
          {index !== 1 && <path d={`M12.5 ${y + 5}l2 2 3.5-4`} fill="none" strokeWidth="1.5" className="stroke-white" />}
          <rect x="26" y={y + 2.5} width={[52, 44, 36][index]} height="5" rx="2.5" className={index !== 1 ? "fill-brand" : "fill-gray-300"} />
        </g>
      ));
    case "open":
      return (
        <g>
          <rect x="9" y="8" width="78" height="36" rx="4" strokeWidth="1.5" className="fill-white stroke-gray-400" />
          <rect x="15" y="15" width="60" height="4" rx="2" className="fill-brand" />
          <rect x="15" y="23" width="48" height="4" rx="2" className="fill-brand" />
          <rect x="15" y="31" width="22" height="4" rx="2" className="fill-brand" />
          <rect x="40" y="29.5" width="1.5" height="7" className="fill-gray-900" />
        </g>
      );
    case "ranking":
      return ROWS.map((y, index) => (
        <g key={y}>
          <rect x="9" y={y - 1} width="78" height="11.5" rx="3" className={index === 0 ? "fill-brand-light stroke-brand" : "fill-white stroke-gray-300"} />
          <text x="15" y={y + 7.5} fontSize="8" fontWeight="700" className="fill-brand-dark">
            {index + 1}
          </text>
          <rect x="25" y={y + 2.5} width={[40, 32, 36][index]} height="5" rx="2.5" className="fill-gray-300" />
          <path d={`M76 ${y + 3}l3-2.5 3 2.5M76 ${y + 6.5}l3 2.5 3-2.5`} fill="none" strokeWidth="1.3" className="stroke-gray-500" />
        </g>
      ));
    case "rating":
      return [0, 1, 2, 3, 4].map((index) => (
        <path
          key={index}
          transform={`translate(${7 + index * 16.6} 18) scale(0.66)`}
          d="M12 2.8l2.9 5.9 6.5.9-4.7 4.6 1.1 6.4L12 17.6l-5.8 3 1.1-6.4L2.6 9.6l6.5-.9z"
          className={index < 4 ? "fill-amber-400 stroke-amber-600" : "fill-white stroke-gray-400"}
        />
      ));
    case "scale":
      return (
        <g>
          {[0, 1, 2, 3, 4, 5].map((index) => (
            <g key={index}>
              <rect x={8 + index * 13.5} y="15" width="11.5" height="14" rx="3" className={index === 4 ? "fill-brand" : "fill-white stroke-gray-300"} />
              <text x={13.75 + index * 13.5} y="25" fontSize="8" fontWeight="700" textAnchor="middle" className={index === 4 ? "fill-white" : "fill-gray-700"}>
                {index}
              </text>
            </g>
          ))}
          <rect x="8" y="35" width="18" height="3" rx="1.5" className="fill-gray-300" />
          <rect x="69" y="35" width="18" height="3" rx="1.5" className="fill-gray-300" />
        </g>
      );
    case "number":
      return (
        <g>
          <rect x="10" y="24" width="76" height="4" rx="2" className="fill-gray-300" />
          <rect x="10" y="24" width="44" height="4" rx="2" className="fill-brand" />
          <circle cx="54" cy="26" r="6" strokeWidth="2" className="fill-white stroke-brand" />
          <rect x="40" y="6" width="28" height="12" rx="3" className="fill-brand-light" />
          <text x="54" y="15" fontSize="8" fontWeight="700" textAnchor="middle" className="fill-brand-dark">
            55
          </text>
          <text x="10" y="42" fontSize="7" className="fill-gray-600">5</text>
          <text x="86" y="42" fontSize="7" textAnchor="end" className="fill-gray-600">400</text>
        </g>
      );
    case "pin_on_image":
      return (
        <g>
          <rect x="9" y="7" width="78" height="38" rx="4" className="fill-pastel-blue" />
          <path d="M9 41l22-18 16 13 12-9 28 16a4 4 0 0 1-4 2H13a4 4 0 0 1-4-4z" className="fill-pastel-green stroke-gray-300" strokeWidth="0.8" />
          <circle cx="60" cy="21" r="5.5" strokeWidth="2" className="fill-brand stroke-white" />
          <circle cx="60" cy="21" r="7" fill="none" strokeWidth="1" className="stroke-gray-900" />
        </g>
      );
  }
}
