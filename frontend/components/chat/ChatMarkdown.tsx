import { memo, useMemo, type ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { CITATION_HREF_PREFIX, linkifyCitations, type ChatSource } from "@/lib/chat";
import { SourcePopover } from "@/components/chat/SourcePopover";

// Hand-styled instead of pulling @tailwindcss/typography — the answer
// text is short-form (a paragraph or two + a list of citations), not
// long-form prose, so a handful of element overrides covers it.
function ExternalLink({ href, children }: { href?: string; children?: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="font-medium text-primary underline underline-offset-2 hover:no-underline"
    >
      {children}
    </a>
  );
}

const baseComponents: Components = {
  p: ({ children }) => <p className="mb-2 last:mb-0">{children}</p>,
  strong: ({ children }) => <strong className="font-semibold text-foreground">{children}</strong>,
  em: ({ children }) => <em className="italic">{children}</em>,
  ul: ({ children }) => <ul className="mb-2 ml-4 list-disc space-y-1 last:mb-0">{children}</ul>,
  ol: ({ children }) => <ol className="mb-2 ml-4 list-decimal space-y-1 last:mb-0">{children}</ol>,
  li: ({ children }) => <li className="leading-relaxed">{children}</li>,
  a: ({ children, href }) => <ExternalLink href={href}>{children}</ExternalLink>,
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
export const ChatMarkdown = memo(function ChatMarkdown({
  text,
  sources = [],
}: {
  text: string;
  sources?: ChatSource[];
}) {
  const linkedText = useMemo(() => linkifyCitations(text, sources), [text, sources]);

  // Citation links ("#cite-n", produced by linkifyCitations) render as
  // numbered chips that open a preview of the cited chunk; everything
  // else falls through to the normal link renderer.
  const components = useMemo<Components>(() => {
    const byId = new Map(sources.map((source) => [source.id, source]));

    return {
      ...baseComponents,
      a: ({ href, children }) => {
        if (href?.startsWith(CITATION_HREF_PREFIX)) {
          const source = byId.get(Number(href.slice(CITATION_HREF_PREFIX.length)));
          if (source) {
            return (
              <SourcePopover
                source={source}
                label={`Source ${source.id}: ${source.path} lines ${source.startLine} to ${source.endLine}`}
                className="mx-0.5 inline-flex h-[1.15rem] min-w-[1.15rem] -translate-y-px cursor-pointer items-center justify-center rounded bg-primary/10 px-1 align-baseline text-[10px] font-semibold leading-none text-primary transition-colors hover:bg-primary/20"
              >
                {children}
              </SourcePopover>
            );
          }
        }
        return <ExternalLink href={href}>{children}</ExternalLink>;
      },
    };
  }, [sources]);

  return (
    <div className="text-sm leading-relaxed">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {linkedText}
      </ReactMarkdown>
    </div>
  );
});
