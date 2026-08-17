"use client";

import { use, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import { ArrowLeft, ArrowUp, Loader2, Sparkles } from "lucide-react";
import { API_BASE_URL } from "@/lib/config";
import { useAuthStore } from "@/lib/store";
import type { SourceLensUIMessage } from "@/lib/chat";
import { ChatMarkdown } from "@/components/chat/ChatMarkdown";
import { ChatSources } from "@/components/chat/ChatSources";
import { TypingIndicator } from "@/components/chat/TypingIndicator";

type Repository = {
  id: string;
  name: string;
  owner: string;
};

const SUGGESTED_PROMPTS = [
  "Where is authentication handled?",
  "How does the indexing pipeline work?",
  "Explain the retrieval flow for chat.",
  "What database models exist?",
];

export default function RepositoryChatPage(props: PageProps<"/dashboard/[id]/chat">) {
  const { id: repositoryId } = use(props.params);
  const { accessToken } = useAuthStore();
  const [input, setInput] = useState("");
  const [repository, setRepository] = useState<Repository | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!accessToken) return;
    let cancelled = false;

    (async () => {
      try {
        const response = await fetch(`${API_BASE_URL}/api/repos`, {
          headers: { Authorization: `Bearer ${accessToken}` },
        });
        if (!response.ok) return;
        const repos = (await response.json()) as Repository[];
        if (!cancelled) {
          setRepository(repos.find((repo) => repo.id === repositoryId) ?? null);
        }
      } catch {
        // Non-critical — header just falls back to a generic label.
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [accessToken, repositoryId]);

  const transport = useMemo(
    () =>
      new DefaultChatTransport<SourceLensUIMessage>({
        api: `${API_BASE_URL}/api/repos/${repositoryId}/chat`,
        headers: () => ({ Authorization: `Bearer ${accessToken ?? ""}` }),
        // Backend expects { question, n_results }, not the default
        // { messages: UIMessage[] } shape — there's no server-side
        // conversation state to resume, only the latest question.
        prepareSendMessagesRequest: ({ messages }) => {
          const last = messages[messages.length - 1];
          const question =
            last?.parts
              .filter((part) => part.type === "text")
              .map((part) => part.text)
              .join("\n") ?? "";

          return { body: { question, n_results: 5 } };
        },
      }),
    [repositoryId, accessToken],
  );

  const { messages, sendMessage, status, error } = useChat<SourceLensUIMessage>({ transport });
  const isBusy = status === "submitted" || status === "streaming";

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, status]);

  function submitQuestion(text: string) {
    if (!text.trim() || isBusy) return;
    sendMessage({ text });
    setInput("");
    requestAnimationFrame(() => textareaRef.current?.focus());
  }

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    submitQuestion(input);
  }

  return (
    <main className="mx-auto flex h-dvh w-full max-w-3xl flex-col px-4 pt-24 sm:px-6">
      <div className="mb-2 flex shrink-0 items-center gap-3">
        <Link
          href="/dashboard"
          aria-label="Back to dashboard"
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <div className="min-w-0">
          <h1 className="truncate text-base font-semibold text-foreground">
            {repository ? `${repository.owner}/${repository.name}` : "Chat with repository"}
          </h1>
          <p className="text-xs text-muted-foreground">Answers are grounded in this repository&apos;s indexed code.</p>
        </div>
      </div>

      <div ref={scrollRef} className="flex-1 overflow-y-auto" role="log" aria-live="polite">
        {messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-5 text-center">
            <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
              <Sparkles className="h-5 w-5" />
            </span>
            <div className="space-y-1">
              <p className="text-sm font-medium text-foreground">Ask anything about this codebase</p>
              <p className="text-xs text-muted-foreground">Try one of these, or type your own question below.</p>
            </div>
            <div className="flex flex-wrap justify-center gap-2">
              {SUGGESTED_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => submitQuestion(prompt)}
                  className="rounded-full border border-border bg-card px-3.5 py-2 text-xs font-medium text-foreground transition-colors hover:border-foreground/20 hover:bg-muted"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-8 py-6">
            {messages.map((message) => {
              const sourcesPart = message.parts.find((part) => part.type === "data-sources");
              const text = message.parts
                .filter((part) => part.type === "text")
                .map((part) => part.text)
                .join("");

              if (message.role === "user") {
                return (
                  <div key={message.id} className="flex justify-end">
                    <div className="max-w-[80%] rounded-3xl bg-muted px-4 py-2.5 text-sm leading-relaxed text-foreground">
                      <p className="whitespace-pre-wrap">{text}</p>
                    </div>
                  </div>
                );
              }

              return (
                <div key={message.id} className="text-foreground">
                  {sourcesPart && <ChatSources sources={sourcesPart.data} />}
                  {text ? <ChatMarkdown text={text} /> : <TypingIndicator />}
                </div>
              );
            })}

            {status === "submitted" && <TypingIndicator />}
          </div>
        )}

        {error && (
          <p className="mt-4 text-center text-sm text-destructive">
            Something went wrong. Please try again.
          </p>
        )}
      </div>

      <div className="shrink-0 bg-gradient-to-t from-background via-background to-transparent pb-6 pt-4">
        <form onSubmit={handleSubmit} className="relative">
          <label htmlFor="chat-input" className="sr-only">
            Ask about this codebase
          </label>
          <div className="flex items-end gap-2 rounded-3xl border border-border bg-card px-3.5 py-2.5 shadow-[0_1px_2px_rgba(24,24,27,0.04),0_12px_32px_-16px_rgba(24,24,27,0.12)] transition-shadow focus-within:border-foreground/20 focus-within:ring-2 focus-within:ring-ring">
            <textarea
              id="chat-input"
              ref={textareaRef}
              value={input}
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  handleSubmit(event);
                }
              }}
              placeholder="Ask about this codebase…"
              rows={1}
              disabled={isBusy}
              className="max-h-40 min-h-[2.25rem] flex-1 resize-none bg-transparent py-1.5 text-sm outline-none placeholder:text-muted-foreground disabled:opacity-60"
            />
            <button
              type="submit"
              disabled={!input.trim() || isBusy}
              aria-label="Send message"
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground transition-all hover:bg-primary/90 disabled:opacity-40"
            >
              {isBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowUp className="h-4 w-4" />}
            </button>
          </div>
        </form>
        <p className="mt-2 text-center text-[11px] text-muted-foreground">
          SourceLens answers are grounded in indexed code, but can still be wrong. Verify anything critical.
        </p>
      </div>
    </main>
  );
}
