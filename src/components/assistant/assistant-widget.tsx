"use client";

import {
  useCallback,
  useEffect,
  useReducer,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { Bot, History, Loader2, MessageSquarePlus, RotateCcw, Send, Trash2, X } from "lucide-react";
import { AssistantJobCard } from "@/components/assistant/assistant-job-card";
import { AssistantMarkdown } from "@/components/assistant/assistant-markdown";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { getAssistantSocket } from "@/lib/realtime/assistant-socket";
import {
  createAssistantConversation,
  deleteAssistantConversation,
  getAssistantMessages,
  listAssistantConversations,
  sendAssistantMessage,
} from "@/lib/services/assistant.service";
import type {
  AssistantConversation,
  AssistantDeltaPayload,
  AssistantDonePayload,
  AssistantErrorPayload,
  AssistantMessage,
  AssistantPhase,
  AssistantStatus,
  AssistantStatusPayload,
} from "@/lib/types/assistant";
import { cn } from "@/lib/utils";

/** Mirrors the backend's ASSISTANT_QUESTION_MAX_LENGTH. */
export const ASSISTANT_MAX_LENGTH = 2000;

export const PHASE_LABEL: Record<AssistantPhase, string> = {
  thinking: "Đang suy nghĩ…",
  searching_jobs: "Đang tìm job…",
  reading_job: "Đang đọc tin tuyển dụng…",
  reading_company: "Đang xem thông tin công ty…",
  reading_recommendations: "Đang xem job phù hợp với CV…",
  reading_applications: "Đang xem đơn ứng tuyển của bạn…",
  reading_interviews: "Đang xem lịch phỏng vấn…",
  reading_taxonomy: "Đang tra danh mục và kỹ năng…",
};

const SUGGESTIONS = [
  "Gợi ý job phù hợp với CV của mình",
  "Đơn ứng tuyển của mình đang thế nào?",
  "Mình có lịch phỏng vấn nào sắp tới không?",
];

const FAILED_ANSWER_TEXT = "Trợ lý chưa trả lời được câu này. Bạn thử lại nhé.";
/** While an answer is pending, re-read the conversation this often in case a socket event was missed. */
const PENDING_RESYNC_MS = 20_000;

interface Stream {
  text: string;
  phase: AssistantPhase | null;
}

interface State {
  conversations: AssistantConversation[] | null;
  activeId: string | null;
  messages: AssistantMessage[];
  /** Live text and phase of answers being written, by turn (answer message) id. */
  streams: Record<string, Stream>;
  /** Answers finished over the socket before the send call that started them returned. */
  finished: Record<string, AssistantMessage>;
  /** Safe error text per failed turn, from `assistant:error`. */
  turnErrors: Record<string, string>;
  usedToday: number;
}

type Action =
  | { type: "conversations"; conversations: AssistantConversation[] }
  | { type: "select"; id: string | null; messages: AssistantMessage[] }
  | { type: "resync"; conversationId: string; messages: AssistantMessage[] }
  | { type: "created"; conversation: AssistantConversation }
  | { type: "removed"; id: string }
  | { type: "optimistic"; message: AssistantMessage }
  | { type: "dropOptimistic"; id: string }
  | { type: "turnStarted"; tempId: string; user: AssistantMessage; answer: AssistantMessage; title: string }
  | { type: "status"; payload: AssistantStatusPayload }
  | { type: "delta"; payload: AssistantDeltaPayload }
  | { type: "done"; payload: AssistantDonePayload }
  | { type: "error"; payload: AssistantErrorPayload };

function replaceMessage(messages: AssistantMessage[], message: AssistantMessage): AssistantMessage[] {
  return messages.map((m) => (m.id === message.id ? message : m));
}

function withoutKey<T>(record: Record<string, T>, key: string): Record<string, T> {
  if (!(key in record)) return record;
  const next = { ...record };
  delete next[key];
  return next;
}

export function assistantReducer(state: State, action: Action): State {
  switch (action.type) {
    case "conversations":
      return { ...state, conversations: action.conversations };
    case "select":
      return { ...state, activeId: action.id, messages: action.messages };
    case "resync": {
      if (action.conversationId !== state.activeId) return state;
      // Keep optimistic (not yet saved) questions at the end.
      const local = state.messages.filter((m) => m.id.startsWith("local-"));
      return { ...state, messages: [...action.messages, ...local] };
    }
    case "created":
      return {
        ...state,
        activeId: action.conversation.id,
        messages: [],
        conversations: [action.conversation, ...(state.conversations ?? [])],
      };
    case "removed":
      return {
        ...state,
        conversations: (state.conversations ?? []).filter((c) => c.id !== action.id),
        ...(state.activeId === action.id ? { activeId: null, messages: [] } : {}),
      };
    case "optimistic":
      return { ...state, messages: [...state.messages, action.message] };
    case "dropOptimistic":
      return { ...state, messages: state.messages.filter((m) => m.id !== action.id) };
    case "turnStarted": {
      const answer = state.finished[action.answer.id] ?? action.answer;
      const messages = state.messages.filter(
        (m) => m.id !== action.tempId && m.id !== action.user.id && m.id !== action.answer.id,
      );
      return {
        ...state,
        messages: [...messages, action.user, answer],
        finished: withoutKey(state.finished, action.answer.id),
        usedToday: state.usedToday + 1,
        conversations: (state.conversations ?? []).map((c) =>
          c.id === action.user.conversationId ? { ...c, title: c.title ?? action.title } : c,
        ),
      };
    }
    case "status": {
      const { turnId, phase } = action.payload;
      const stream = state.streams[turnId] ?? { text: "", phase: null };
      return { ...state, streams: { ...state.streams, [turnId]: { ...stream, phase } } };
    }
    case "delta": {
      const { turnId, text } = action.payload;
      const stream = state.streams[turnId] ?? { text: "", phase: null };
      return { ...state, streams: { ...state.streams, [turnId]: { ...stream, text: stream.text + text } } };
    }
    case "done": {
      const { turnId, message } = action.payload;
      const known = state.messages.some((m) => m.id === turnId);
      return {
        ...state,
        streams: withoutKey(state.streams, turnId),
        messages: known ? replaceMessage(state.messages, message) : state.messages,
        finished:
          known || message.conversationId !== state.activeId
            ? state.finished
            : { ...state.finished, [turnId]: message },
      };
    }
    case "error": {
      const { turnId, code, message } = action.payload;
      return {
        ...state,
        streams: withoutKey(state.streams, turnId),
        turnErrors: { ...state.turnErrors, [turnId]: message },
        messages: state.messages.map((m) =>
          m.id === turnId ? { ...m, status: "FAILED" as const, errorCode: code } : m,
        ),
      };
    }
  }
}

function sendErrorMessage(status: number, code: string | undefined, message: string): string {
  if (code === "ASSISTANT_DAILY_LIMIT_EXCEEDED") return message || "Bạn đã dùng hết lượt hỏi hôm nay.";
  if (status === 429) return "Bạn gửi hơi nhanh, đợi một chút rồi thử lại nhé.";
  if (status === 409) return "Trợ lý đang trả lời câu trước, chờ một chút nhé.";
  if (status === 503 || status === 0) return "Trợ lý đang tạm thời không hoạt động, vui lòng thử lại sau.";
  if (status === 400 && message) return message;
  return "Không gửi được câu hỏi, vui lòng thử lại.";
}

function localQuestion(conversationId: string, content: string, clientMessageId: string): AssistantMessage {
  return {
    id: `local-${clientMessageId}`,
    conversationId,
    role: "USER",
    status: "COMPLETED",
    content,
    jobIds: [],
    jobs: [],
    clientMessageId,
    replyToId: null,
    errorCode: null,
    createdAt: new Date().toISOString(),
  };
}

/**
 * Floating chat with the read-only job-search assistant, for candidates.
 * Rendered by MainLayout only when `GET /assistant/status` says it's on.
 *
 * Asking is a REST call (202); the answer streams over the socket
 * (`assistant:status` → `assistant:delta`… → `assistant:done` or
 * `assistant:error`) and is also saved, so a missed event is recovered by
 * re-reading the conversation.
 */
export function AssistantWidget({ status }: { status: AssistantStatus }) {
  const [open, setOpen] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [state, dispatch] = useReducer(assistantReducer, {
    conversations: null,
    activeId: null,
    messages: [],
    streams: {},
    finished: {},
    turnErrors: {},
    usedToday: status.usedToday,
  });
  const activeIdRef = useRef<string | null>(null);
  activeIdRef.current = state.activeId;
  const bottomRef = useRef<HTMLDivElement>(null);
  const initialized = useRef(false);

  const loadConversation = useCallback(async (id: string | null) => {
    setNotice(null);
    if (!id) {
      dispatch({ type: "select", id: null, messages: [] });
      return;
    }
    setLoading(true);
    try {
      dispatch({ type: "select", id, messages: await getAssistantMessages(id) });
    } catch {
      setNotice("Không tải được hội thoại, vui lòng thử lại.");
    } finally {
      setLoading(false);
    }
  }, []);

  const resync = useCallback(async () => {
    const id = activeIdRef.current;
    if (!id) return;
    try {
      dispatch({ type: "resync", conversationId: id, messages: await getAssistantMessages(id) });
    } catch {
      // Next tick or the next socket event will catch up.
    }
  }, []);

  // First open: connect the socket and pick up the latest conversation.
  useEffect(() => {
    if (!open || initialized.current) return;
    initialized.current = true;
    const socket = getAssistantSocket();
    socket.connect();
    void (async () => {
      setLoading(true);
      try {
        const conversations = await listAssistantConversations();
        dispatch({ type: "conversations", conversations });
        if (conversations[0]) {
          dispatch({
            type: "select",
            id: conversations[0].id,
            messages: await getAssistantMessages(conversations[0].id),
          });
        }
      } catch {
        dispatch({ type: "conversations", conversations: [] });
        setNotice("Không tải được lịch sử trò chuyện.");
      } finally {
        setLoading(false);
      }
    })();
  }, [open]);

  // Socket events, for the life of the widget once connected.
  useEffect(() => {
    const socket = getAssistantSocket();
    const onStatus = (payload: AssistantStatusPayload) => dispatch({ type: "status", payload });
    const onDelta = (payload: AssistantDeltaPayload) => dispatch({ type: "delta", payload });
    const onDone = (payload: AssistantDonePayload) => dispatch({ type: "done", payload });
    const onError = (payload: AssistantErrorPayload) => dispatch({ type: "error", payload });
    // A reconnect may have dropped events in between: re-read.
    const onReconnect = () => void resync();
    socket.on("assistant:status", onStatus);
    socket.on("assistant:delta", onDelta);
    socket.on("assistant:done", onDone);
    socket.on("assistant:error", onError);
    socket.io.on("reconnect", onReconnect);
    return () => {
      socket.off("assistant:status", onStatus);
      socket.off("assistant:delta", onDelta);
      socket.off("assistant:done", onDone);
      socket.off("assistant:error", onError);
      socket.io.off("reconnect", onReconnect);
    };
  }, [resync]);

  useEffect(() => () => void getAssistantSocket().disconnect(), []);

  const hasPending = state.messages.some((m) => m.status === "PENDING");
  useEffect(() => {
    if (!hasPending) return;
    const timer = setInterval(() => void resync(), PENDING_RESYNC_MS);
    return () => clearInterval(timer);
  }, [hasPending, resync]);

  const lastStream = Object.values(state.streams)
    .map((s) => s.text.length)
    .join(",");
  useEffect(() => {
    bottomRef.current?.scrollIntoView?.({ block: "end" });
  }, [state.messages.length, lastStream, open, showHistory]);

  async function ask(content: string) {
    const text = content.trim();
    if (!text || sending) return;
    setSending(true);
    setNotice(null);
    setDraft("");
    let conversationId = state.activeId;
    const clientMessageId = crypto.randomUUID();
    const tempId = `local-${clientMessageId}`;
    try {
      if (!conversationId) {
        const conversation = await createAssistantConversation();
        dispatch({ type: "created", conversation });
        conversationId = conversation.id;
      }
      dispatch({ type: "optimistic", message: localQuestion(conversationId, text, clientMessageId) });
      const result = await sendAssistantMessage(conversationId, text, clientMessageId);
      if (result.ok) {
        dispatch({
          type: "turnStarted",
          tempId,
          user: result.turn.userMessage,
          answer: result.turn.assistantMessage,
          title: text.slice(0, 80),
        });
      } else {
        dispatch({ type: "dropOptimistic", id: tempId });
        setDraft(text);
        setNotice(sendErrorMessage(result.status, result.code, result.message));
        if (result.status === 404) void loadConversation(null);
      }
    } catch {
      dispatch({ type: "dropOptimistic", id: tempId });
      setDraft(text);
      setNotice("Không gửi được câu hỏi, vui lòng thử lại.");
    } finally {
      setSending(false);
    }
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    void ask(draft);
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void ask(draft);
    }
  }

  async function removeConversation(id: string) {
    try {
      await deleteAssistantConversation(id);
      dispatch({ type: "removed", id });
    } catch {
      setNotice("Không xoá được hội thoại, vui lòng thử lại.");
    }
  }

  const remaining = Math.max(0, status.dailyMessageLimit - state.usedToday);
  const busy = sending || hasPending;
  const close = () => setOpen(false);

  if (!open) {
    return (
      <Button
        type="button"
        onClick={() => setOpen(true)}
        className="fixed right-4 bottom-4 z-50 size-14 rounded-full shadow-lg sm:right-6 sm:bottom-6"
        aria-label="Mở trợ lý tìm việc"
      >
        <Bot className="size-6" />
      </Button>
    );
  }

  return (
    <section
      role="dialog"
      aria-label="Trợ lý tìm việc"
      onKeyDown={(e) => e.key === "Escape" && close()}
      className="bg-background border-border fixed inset-x-0 bottom-0 z-50 flex h-[85dvh] flex-col border shadow-2xl sm:inset-x-auto sm:right-6 sm:bottom-6 sm:h-[min(640px,calc(100dvh-3rem))] sm:w-[400px] sm:rounded-2xl"
    >
      <header className="border-border flex items-center gap-2 border-b px-4 py-3">
        <Bot className="text-primary size-5" />
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold">Trợ lý tìm việc</h2>
          <p className="text-muted-foreground text-xs">Chỉ đọc dữ liệu, không thao tác thay bạn</p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={showHistory ? "Quay lại trò chuyện" : "Lịch sử trò chuyện"}
          aria-pressed={showHistory}
          onClick={() => setShowHistory((v) => !v)}
        >
          <History className="size-4" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Cuộc trò chuyện mới"
          disabled={busy}
          onClick={() => {
            setShowHistory(false);
            void loadConversation(null);
          }}
        >
          <MessageSquarePlus className="size-4" />
        </Button>
        <Button type="button" variant="ghost" size="icon" aria-label="Đóng trợ lý" onClick={close}>
          <X className="size-4" />
        </Button>
      </header>

      {showHistory ? (
        <ConversationHistory
          conversations={state.conversations}
          activeId={state.activeId}
          onSelect={(id) => {
            setShowHistory(false);
            void loadConversation(id);
          }}
          onDelete={(id) => void removeConversation(id)}
        />
      ) : (
        <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3" aria-live="polite">
          {loading && (
            <p className="text-muted-foreground flex items-center gap-2 text-sm">
              <Loader2 className="size-4 animate-spin" /> Đang tải…
            </p>
          )}
          {!loading && state.messages.length === 0 && (
            <div className="space-y-3 pt-2">
              <p className="text-sm">
                Chào bạn! Mình giúp tìm job đang tuyển, xem đơn ứng tuyển và lịch phỏng vấn của bạn.
              </p>
              <div className="flex flex-col items-start gap-2">
                {SUGGESTIONS.map((s) => (
                  <Button
                    key={s}
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-auto rounded-full py-1.5 text-left text-xs whitespace-normal"
                    disabled={busy || remaining === 0}
                    onClick={() => void ask(s)}
                  >
                    {s}
                  </Button>
                ))}
              </div>
            </div>
          )}
          {state.messages.map((message) => (
            <MessageView
              key={message.id}
              message={message}
              stream={state.streams[message.id]}
              error={state.turnErrors[message.id]}
              retryDisabled={busy || remaining === 0}
              onRetry={() => {
                const question = state.messages.find((m) => m.id === message.replyToId);
                if (question) void ask(question.content);
              }}
              onNavigate={close}
            />
          ))}
          <div ref={bottomRef} />
        </div>
      )}

      <form onSubmit={onSubmit} className="border-border space-y-2 border-t p-3">
        {notice && (
          <p role="alert" className="text-destructive text-xs">
            {notice}
          </p>
        )}
        <div className="flex items-end gap-2">
          <Textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={onKeyDown}
            maxLength={ASSISTANT_MAX_LENGTH}
            rows={1}
            placeholder={
              remaining === 0 ? "Bạn đã hết lượt hỏi hôm nay" : "Hỏi về job, đơn ứng tuyển, lịch phỏng vấn…"
            }
            aria-label="Câu hỏi cho trợ lý"
            disabled={remaining === 0}
            className="max-h-32 min-h-10 resize-none text-sm"
          />
          <Button
            type="submit"
            size="icon"
            aria-label="Gửi câu hỏi"
            disabled={busy || remaining === 0 || !draft.trim()}
          >
            {sending ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
          </Button>
        </div>
        <p className="text-muted-foreground text-[11px]">
          Còn {remaining}/{status.dailyMessageLimit} câu hỏi hôm nay · Trợ lý có thể nhầm, hãy kiểm tra lại
          tin tuyển dụng.
        </p>
      </form>
    </section>
  );
}

function MessageView({
  message,
  stream,
  error,
  retryDisabled,
  onRetry,
  onNavigate,
}: {
  message: AssistantMessage;
  stream?: Stream;
  error?: string;
  retryDisabled: boolean;
  onRetry: () => void;
  onNavigate: () => void;
}) {
  if (message.role === "USER") {
    return (
      <div className="flex justify-end">
        <p className="bg-primary text-primary-foreground max-w-[85%] rounded-2xl rounded-br-sm px-3 py-2 text-sm whitespace-pre-wrap">
          {message.content}
        </p>
      </div>
    );
  }

  if (message.status === "FAILED") {
    return (
      <div className="bg-muted max-w-[90%] space-y-2 rounded-2xl rounded-bl-sm px-3 py-2 text-sm">
        <p>{error ?? FAILED_ANSWER_TEXT}</p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-7 rounded-full text-xs"
          disabled={retryDisabled}
          onClick={onRetry}
        >
          <RotateCcw className="size-3" /> Thử lại
        </Button>
      </div>
    );
  }

  const pending = message.status === "PENDING";
  const text = pending ? (stream?.text ?? "") : message.content;
  return (
    <div className="max-w-[90%] space-y-2">
      {(text || !pending) && (
        <div className={cn("bg-muted rounded-2xl rounded-bl-sm px-3 py-2 text-sm")}>
          <AssistantMarkdown content={text} />
        </div>
      )}
      {pending && (
        <p className="text-muted-foreground flex items-center gap-2 text-xs" role="status">
          <Loader2 className="size-3 animate-spin" />
          {PHASE_LABEL[stream?.phase ?? "thinking"]}
        </p>
      )}
      {!pending && message.jobs.length > 0 && (
        <div className="space-y-2">
          {message.jobs.map((job) => (
            <AssistantJobCard key={job.id} job={job} onNavigate={onNavigate} />
          ))}
        </div>
      )}
    </div>
  );
}

function ConversationHistory({
  conversations,
  activeId,
  onSelect,
  onDelete,
}: {
  conversations: AssistantConversation[] | null;
  activeId: string | null;
  onSelect: (id: string) => void;
  onDelete: (id: string) => void;
}) {
  if (!conversations) {
    return <p className="text-muted-foreground flex-1 px-4 py-3 text-sm">Đang tải…</p>;
  }
  if (conversations.length === 0) {
    return <p className="text-muted-foreground flex-1 px-4 py-3 text-sm">Chưa có cuộc trò chuyện nào.</p>;
  }
  return (
    <ul className="flex-1 overflow-y-auto py-1" aria-label="Lịch sử trò chuyện">
      {conversations.map((c) => (
        <li key={c.id} className="group flex items-center gap-1 px-2">
          <button
            type="button"
            onClick={() => onSelect(c.id)}
            aria-current={c.id === activeId ? "true" : undefined}
            className={cn(
              "hover:bg-muted min-w-0 flex-1 rounded-md px-2 py-2 text-left text-sm",
              c.id === activeId && "bg-muted font-medium",
            )}
          >
            <span className="line-clamp-1">{c.title ?? "Cuộc trò chuyện mới"}</span>
            <span className="text-muted-foreground text-xs">
              {new Date(c.updatedAt).toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" })}
            </span>
          </button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={`Xoá cuộc trò chuyện ${c.title ?? ""}`.trim()}
            onClick={() => onDelete(c.id)}
          >
            <Trash2 className="size-4" />
          </Button>
        </li>
      ))}
    </ul>
  );
}
