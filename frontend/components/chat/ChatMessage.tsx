import { memo } from "react";
import type { SourceLensUIMessage } from "@/lib/chat";
import { ChatMarkdown } from "@/components/chat/ChatMarkdown";
import { ChatSources } from "@/components/chat/ChatSources";
import { TypingIndicator } from "@/components/chat/TypingIndicator";

function ChatMessageImpl({ message }: { message: SourceLensUIMessage }) {
  const sourcesPart = message.parts.find((part) => part.type === "data-sources");
  const text = message.parts
    .filter((part) => part.type === "text")
    .map((part) => part.text)
    .join("");

  if (message.role === "user") {
    return (
      <div className="flex justify-end">
        <div className="max-w-[80%] rounded-3xl bg-muted px-4 py-2.5 text-sm leading-relaxed text-foreground">
          <p className="whitespace-pre-wrap">{text}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="text-foreground">
      {sourcesPart && <ChatSources sources={sourcesPart.data} />}
      {text ? <ChatMarkdown text={text} /> : <TypingIndicator />}
    </div>
  );
}

/*
 * react-markdown re-parses its entire input string from scratch on
 * every render — during streaming that's every ~token, and without
 * memoization every *earlier, already-finished* message re-parses
 * too (useChat's messages array gets a new reference each chunk, and
 * a plain .map() re-renders every row on that). Memoizing per message
 * means only the row whose own `message` object actually changed
 * (the one currently streaming) does any work.
 */
export const ChatMessage = memo(ChatMessageImpl);
