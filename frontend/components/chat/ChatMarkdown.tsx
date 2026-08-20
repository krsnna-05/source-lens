import { memo } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

// Hand-styled instead of pulling @tailwindcss/typography — the answer
// text is short-form (a paragraph or two + a list of citations), not
// long-form prose, so a handful of element overrides covers it.
const components: Components = {
  p: ({ children }) => <p className="mb-2 last:mb-0">{children}</p>,
  strong: ({ children }) => <strong className="font-semibold text-foreground">{children}</strong>,
  em: ({ children }) => <em className="italic">{children}</em>,
  ul: ({ children }) => <ul className="mb-2 ml-4 list-disc space-y-1 last:mb-0">{children}</ul>,
  ol: ({ children }) => <ol className="mb-2 ml-4 list-decimal space-y-1 last:mb-0">{children}</ol>,
  li: ({ children }) => <li className="leading-relaxed">{children}</li>,
  a: ({ children, href }) => (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="font-medium text-primary underline underline-offset-2 hover:no-underline"
    >
      {children}
    </a>
  ),
  code: ({ children, className }) => {
    // remark marks fenced code blocks with a "language-*" className;
    // inline code has none — style each differently.
    const isBlock = Boolean(className);
    if (isBlock) {
      return (
        <code className="block whitespace-pre-wrap break-words font-mono text-[13px]">
          {children}
        </code>
      );
    }
    return (
      <code className="rounded-md bg-foreground/10 px-1.5 py-0.5 font-mono text-[0.85em] text-foreground">
        {children}
      </code>
    );
  },
  pre: ({ children }) => (
    <pre className="mb-2 overflow-x-auto rounded-lg border border-border bg-background/60 p-3 last:mb-0">
      {children}
    </pre>
  ),
};

// react-markdown re-tokenizes its entire input on every render — cheap
// insurance against re-parsing when a parent re-renders but this
// message's text hasn't actually changed.
export const ChatMarkdown = memo(function ChatMarkdown({ text }: { text: string }) {
  return (
    <div className="text-sm leading-relaxed">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {text}
      </ReactMarkdown>
    </div>
  );
});
