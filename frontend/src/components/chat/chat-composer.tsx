"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { Lock, MessageSquare, SendHorizontal } from "lucide-react";
import { createCommentAction, type CommentActionState } from "@/actions/comments";

const initialState: CommentActionState = {};

interface ChatComposerProps {
  ticketId: string;
  /** Agents and admins may write internal notes; customers may not. */
  canPostInternal: boolean;
}

/** Message composer shared by the customer chat and the staff panel. */
export function ChatComposer({ ticketId, canPostInternal }: ChatComposerProps) {
  const [state, formAction, pending] = useActionState(
    createCommentAction.bind(null, ticketId),
    initialState,
  );
  const [text, setText] = useState("");
  const [visibility, setVisibility] = useState<"PUBLIC" | "INTERNAL">("PUBLIC");
  const formRef = useRef<HTMLFormElement | null>(null);

  useEffect(() => {
    if (state.success) setText("");
  }, [state.success]);

  const canSend = text.trim().length > 0 && !pending;

  return (
    <form ref={formRef} className="chat-composer" action={formAction}>
      {canPostInternal ? (
        <div className="chat-visibility" role="group" aria-label="Message visibility">
          <button
            type="button"
            className={
              "chat-visibility-option" + (visibility === "PUBLIC" ? " is-active" : "")
            }
            onClick={() => setVisibility("PUBLIC")}
          >
            <MessageSquare size={13} aria-hidden="true" /> Public reply
          </button>
          <button
            type="button"
            className={
              "chat-visibility-option" + (visibility === "INTERNAL" ? " is-active" : "")
            }
            onClick={() => setVisibility("INTERNAL")}
          >
            <Lock size={13} aria-hidden="true" /> Internal note
          </button>
        </div>
      ) : null}
      <input type="hidden" name="visibility" value={visibility} />

      <div className="chat-composer-row">
        <textarea
          name="body"
          className="chat-input"
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.code === "Enter" && !event.shiftKey) {
              event.preventDefault();
              if (canSend) formRef.current?.requestSubmit();
            }
          }}
          placeholder={
            visibility === "INTERNAL" ? "Write an internal note..." : "Write a message..."
          }
          maxLength={5000}
          rows={1}
          required
        />
        <button
          className="btn btn--primary chat-send"
          type="submit"
          disabled={!canSend}
          aria-label="Send message"
        >
          <SendHorizontal size={16} aria-hidden="true" />
          <span>{pending ? "Sending" : state.error ? "Retry" : "Send"}</span>
        </button>
      </div>
      <p className="chat-hint">Enter to send, Shift + Enter for a new line.</p>
      {state.error ? (
        <p className="form-error" role="alert">
          {state.error}
        </p>
      ) : null}
      {state.success ? (
        <p className="form-success" role="status">
          {state.success}
        </p>
      ) : null}
    </form>
  );
}