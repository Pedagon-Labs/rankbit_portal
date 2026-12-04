import DOMPurify from "dompurify";
import { apiImage } from "../../services/api";
import { memo, useMemo } from "react";
import type { Question, ReviewedQuestion } from "../../types";

const allowedTags = [
  "div",
  "p",
  "br",
  "span",
  "strong",
  "b",
  "em",
  "i",
  "u",
  "sub",
  "sup",
  "ol",
  "ul",
  "li",
  "table",
  "caption",
  "thead",
  "tbody",
  "tfoot",
  "tr",
  "th",
  "td",
  "blockquote",
  "img",
  "svg",
  "defs",
  "g",
  "path",
  "use",
  "rect",
  "line",
  "circle",
  "ellipse",
  "polyline",
  "polygon",
  "text",
  "tspan",
  "title",
  "desc",
  "h2",
  "h3",
  "h4",
  "h5",
  "hr",
  "pre",
  "code",
  "colgroup",
  "col",
];
const allowedAttributes = [
  "colspan",
  "rowspan",
  "scope",
  "alt",
  "src",
  "loading",
  "role",
  "id",
  "height",
  "width",
  "viewBox",
  "d",
  "fill",
  "stroke",
  "stroke-width",
  "fill-rule",
  "clip-rule",
  "points",
  "transform",
  "x",
  "y",
  "x1",
  "x2",
  "y1",
  "y2",
  "cx",
  "cy",
  "rx",
  "ry",
  "r",
  "href",
  "xlink:href",
  "text-anchor",
  "dominant-baseline",
  "font-size",
  "font-family",
  "stroke-dasharray",
  "stroke-linecap",
  "stroke-linejoin",
  "preserveAspectRatio",
  "opacity",
  "fill-opacity",
  "stroke-opacity",
  "span",
];

const bankImage = /^\/?assets\/images\/([a-f0-9]{32}\.(?:png|webp|jpe?g|gif))$/i;

DOMPurify.addHook("uponSanitizeAttribute", (node, attribute) => {
  const tag = node.nodeName.toLowerCase();
  if (attribute.attrName === "src") {
    const match = bankImage.exec(attribute.attrValue);
    attribute.keepAttr = tag === "img" && !!match;
    if (match) attribute.attrValue = apiImage(match[1]);
  }
  if (attribute.attrName === "href" || attribute.attrName === "xlink:href")
    attribute.keepAttr =
      tag === "use" && /^#rb-[\w-]+$/.test(attribute.attrValue);
  if (attribute.attrName === "id")
    attribute.keepAttr = /^rb-[\w-]+$/.test(attribute.attrValue);
  if (attribute.attrName === "fill" || attribute.attrName === "stroke")
    attribute.keepAttr = !/url\s*\(/i.test(attribute.attrValue);
});
DOMPurify.addHook("afterSanitizeAttributes", (node) => {
  if (node.nodeName.toLowerCase() === "img")
    node.setAttribute("loading", "lazy");
});

export const RichContent = memo(function RichContent({
  html,
}: {
  html: string;
}) {
  const clean = useMemo(
    () =>
      DOMPurify.sanitize(html, {
        ALLOWED_TAGS: allowedTags,
        ALLOWED_ATTR: allowedAttributes,
        ALLOW_DATA_ATTR: false,
      }),
    [html],
  );
  return (
    <div
      className="math-scroll rich-content"
      dangerouslySetInnerHTML={{ __html: clean }}
    />
  );
});

function safeAsset(url: string) {
  return /^\/assets\/[\w/-]+\.(?:svg|png|webp|jpe?g)$/i.test(url)
    ? url
    : undefined;
}

export function questionImageUrls(question: Question) {
  const urls = new Set<string>();
  for (const html of [question.html, ...(question.options ?? [])]) {
    for (const [, src] of html.matchAll(/<img\b[^>]*?\ssrc\s*=\s*["']([^"']+)["']/gi)) {
      const match = bankImage.exec(src);
      if (match) urls.add(apiImage(match[1]));
    }
  }
  for (const asset of question.assets ?? []) {
    const url = safeAsset(asset.url);
    if (url) urls.add(url);
  }
  return urls;
}

export function QuestionContent({ question }: { question: Question }) {
  return (
    <div className="question-content">
      <RichContent html={question.html} />
      {question.assets?.map((asset, index) => {
        const src = safeAsset(asset.url);
        return (
          src && (
            <span
              key={index}
              className={asset.inline ? "asset inline" : "asset math-scroll"}
            >
              <img
                src={src}
                alt={asset.alt}
                loading="lazy"
                className={asset.type === "equation" ? "equation" : ""}
              />
            </span>
          )
        );
      })}
    </div>
  );
}

export function answerLabel(question: Question, value?: string) {
  if (!value) return "Unanswered";
  if (question.kind === "numerical") return value;
  return value
    .split(",")
    .map(
      (index) =>
        question.optionLabels?.[Number(index)] ??
        String.fromCharCode(65 + Number(index)),
    )
    .join(", ");
}
export function AnswerKey({ question }: { question: ReviewedQuestion }) {
  if (typeof question.bonusMarks === "number") return <span>Dropped by NTA</span>;
  const keys =
    question.acceptedAnswers ?? (question.answer ? [question.answer] : []);
  return (
    <span>
      {keys.length
        ? keys.map((key) => answerLabel(question, key)).join(" or ")
        : "Answer key pending"}
    </span>
  );
}
export function Explanation({ question }: { question: ReviewedQuestion }) {
  return question.explanationHtml ? (
    <RichContent html={question.explanationHtml} />
  ) : (
    <p>{question.explanation ?? "Explanation unavailable."}</p>
  );
}
