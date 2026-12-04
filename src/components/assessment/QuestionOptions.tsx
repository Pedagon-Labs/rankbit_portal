import type { Question } from "../../types";
import { RichContent } from "./QuestionContent";

export function QuestionOptions({ question, value, onChange, accepted, incorrect = false }: {
  question: Question; value?: string; onChange?: (value: string) => void;
  accepted?: string[]; incorrect?: boolean;
}) {
  if (!question.options) return null;
  const selected = value?.split(",") ?? [];
  const correct = new Set(accepted?.flatMap(key => key.split(",")));
  return (
    <ol className="study-options">
      {question.options.map((option, index) => {
        const key = String(index);
        const checked = selected.includes(key);
        const optionClass = correct.has(key) ? "correct" : checked && incorrect ? "incorrect" : "";
        const content = <><strong>{question.optionLabels?.[index] ?? String.fromCharCode(65 + index)}.</strong><RichContent html={option} /></>;
        return <li key={index} className={optionClass}>
          {onChange ? <label>
            <input type={question.multiple ? "checkbox" : "radio"} name={"study-option-" + question.id}
              checked={checked} onChange={() => onChange(question.multiple
                ? (checked ? selected.filter(option => option !== key) : [...selected, key]).sort((a,b) => Number(a)-Number(b)).join(",")
                : key)} />
            {content}
          </label> : <div>{content}</div>}
          {optionClass && <small>{optionClass === "correct" ? "Accepted answer" : "Your selection"}</small>}
        </li>;
      })}
    </ol>
  );
}
