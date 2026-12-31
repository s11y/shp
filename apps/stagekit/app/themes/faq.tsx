import type { BlockOf } from "../../src/domain/section";

// Questions that open to their answers, without JavaScript. Each theme draws the box of a question.
export function Faq({ block, className }: { block: BlockOf<"faq">; className: string }) {
  return (
    <div className={`sk-faq ${className}`}>
      {block.items.map(({ id, question, answer }) =>
        // Only in the admin preview: a question just added has no text yet.
        question ? (
          <details key={id}>
            <summary>{question}</summary>
            <p>{answer}</p>
          </details>
        ) : null,
      )}
    </div>
  );
}
