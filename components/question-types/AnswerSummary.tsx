import { formatAnswer } from "../../lib/polls/question-types/answers.ts";
import { plural } from "../../lib/polls/question-types/catalog.ts";
import type { Answer, QuestionType } from "../../lib/polls/types.ts";

/** Vlastní odeslaná odpověď účastníka. */
export default function AnswerSummary({
  questionType,
  answer,
  options,
  className = "",
}: {
  questionType: QuestionType;
  answer: Answer;
  options: { id: number; text: string }[];
  className?: string;
}) {
  const text = (id: number) => options.find((option) => option.id === id)?.text;
  let content;
  if ("points" in answer) {
    const count = answer.points.length;
    content = <span className="font-semibold">{`${count} ${plural(count, "označený bod", "označené body", "označených bodů")}`}</span>;
  } else if ("optionIds" in answer) {
    const List = questionType === "ranking" ? "ol" : "ul";
    content = (
      <List className={`mt-1 pl-6 font-semibold ${questionType === "ranking" ? "list-decimal" : "list-disc"}`}>
        {answer.optionIds.map((id) => (
          <li key={id} className="break-words">
            {text(id)}
          </li>
        ))}
      </List>
    );
  } else {
    content = (
      <span dir="auto" className="whitespace-pre-wrap break-words font-semibold">
        {formatAnswer(questionType, answer, text)}
      </span>
    );
  }
  return (
    <div className={`rounded-xl bg-pastel-green px-4 py-3 text-left text-gray-800 ${className}`}>
      Vaše odpověď: {content}
    </div>
  );
}
