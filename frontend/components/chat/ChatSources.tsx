"use client";

import { useState } from "react";
import { ChevronDown, FileCode2 } from "lucide-react";

type Source = { file: string; path: string; startLine: number; endLine: number };

export function ChatSources({ sources }: { sources: Source[] }) {
  const [expanded, setExpanded] = useState(false);

  if (sources.length === 0) return null;

  return (
    <div className="mb-3">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        aria-expanded={expanded}
        className="inline-flex min-h-[32px] items-center gap-1.5 rounded-full border border-border bg-background/70 px-3 py-1 text-xs font-medium text-muted-foreground transition-colors hover:border-foreground/20 hover:text-foreground"
      >
        <FileCode2 className="h-3.5 w-3.5" />
        {sources.length} source{sources.length === 1 ? "" : "s"}
        <ChevronDown className={`h-3.5 w-3.5 transition-transform ${expanded ? "rotate-180" : ""}`} />
      </button>

      {expanded && (
        <ul className="mt-2 flex flex-wrap gap-1.5">
          {sources.map((source, index) => (
            <li
              key={`${source.path}-${index}`}
              title={`${source.path}:${source.startLine}-${source.endLine}`}
              className="flex max-w-full items-center gap-1.5 rounded-lg border border-border bg-background/70 px-2.5 py-1.5 text-xs"
            >
              <FileCode2 className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              <span className="truncate font-medium text-foreground">{source.file}</span>
              <span className="truncate text-muted-foreground/70">{source.path}</span>
              <span className="shrink-0 whitespace-nowrap font-mono text-muted-foreground/70">
                {source.startLine}-{source.endLine}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
