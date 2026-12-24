"use client";

import { useState } from "react";
import { ChevronDown, FileCode2 } from "lucide-react";
import type { ChatSource } from "@/lib/chat";
import { SourcePopover } from "@/components/chat/SourcePopover";

type ChatSourcesProps = {
  sources: ChatSource[];
  /** Ids the answer actually cited. Empty means the model cited nothing valid. */
  citedIds: number[];
};

/*
 * "Sources" are only the chunks the answer cited. If the model cited
 * nothing valid we say so and label the list "retrieved context"
 * instead — showing retrieval as if it were citation is what this
 * component exists to avoid.
 */
export function ChatSources({ sources, citedIds }: ChatSourcesProps) {
  const [expanded, setExpanded] = useState(false);

  if (sources.length === 0) return null;

  const hasCitations = citedIds.length > 0;
  const byId = new Map(sources.map((source) => [source.id, source]));
  const shown = hasCitations
    ? citedIds.flatMap((id) => byId.get(id) ?? [])
    : sources;
  const noun = hasCitations ? "source" : "retrieved chunk";

  return (
    <div className="mt-3">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        aria-expanded={expanded}
        className="inline-flex min-h-[32px] items-center gap-1.5 rounded-full border border-border bg-background/70 px-3 py-1 text-xs font-medium text-muted-foreground transition-colors hover:border-foreground/20 hover:text-foreground"
      >
        <FileCode2 className="h-3.5 w-3.5" />
        {shown.length} {noun}
        {shown.length === 1 ? "" : "s"}
        {!hasCitations && " (not cited)"}
        <ChevronDown className={`h-3.5 w-3.5 transition-transform ${expanded ? "rotate-180" : ""}`} />
      </button>

      {expanded && (
        <ul className="mt-2 flex flex-wrap gap-1.5">
          {shown.map((source) => (
            <li key={source.id} className="max-w-full">
              <SourcePopover
                source={source}
                label={`Preview ${source.path} lines ${source.startLine} to ${source.endLine}`}
                className="flex max-w-full items-center gap-1.5 rounded-lg border border-border bg-background/70 px-2.5 py-1.5 text-left text-xs transition-colors hover:border-foreground/20"
              >
                <span className="inline-flex h-4 min-w-4 shrink-0 items-center justify-center rounded bg-primary/10 px-1 text-[10px] font-semibold text-primary">
                  {source.id}
                </span>
                <span className="truncate font-medium text-foreground">{source.file}</span>
                <span className="truncate text-muted-foreground/70">{source.path}</span>
                <span className="shrink-0 whitespace-nowrap font-mono text-muted-foreground/70">
                  {source.startLine}-{source.endLine}
                </span>
              </SourcePopover>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
