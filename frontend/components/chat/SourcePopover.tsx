"use client";

import type { ReactNode } from "react";
import { Popover } from "@base-ui/react/popover";
import { FileCode2 } from "lucide-react";
import type { ChatSource } from "@/lib/chat";

type SourcePopoverProps = {
  source: ChatSource;
  className?: string;
  label: string;
  children: ReactNode;
};

/*
 * Click-to-open preview of a cited chunk: path, line range and the
 * code itself, so a citation can be checked without leaving the chat.
 * Shared by the inline [n] chips and the footer source list.
 */
export function SourcePopover({ source, className, label, children }: SourcePopoverProps) {
  return (
    <Popover.Root>
      <Popover.Trigger aria-label={label} className={className}>
        {children}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={6} className="isolate z-50">
          <Popover.Popup className="w-[min(32rem,calc(100vw-2rem))] rounded-xl border border-border bg-card p-3 text-xs shadow-lg outline-none">
            <div className="mb-2 flex items-center gap-1.5 text-muted-foreground">
              <FileCode2 className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate font-medium text-foreground">{source.path}</span>
              <span className="shrink-0 font-mono">
                {source.startLine}-{source.endLine}
              </span>
            </div>
            <pre className="max-h-64 overflow-auto rounded-lg bg-background/60 p-2.5 font-mono text-[12px] leading-relaxed">
              {source.snippet}
            </pre>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
