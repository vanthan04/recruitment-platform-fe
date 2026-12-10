"use server";

import { api, ApiError } from "@/lib/api";
import { ASSISTANT_ENDPOINT } from "@/lib/constants/endpoint";
import type {
  AssistantConversation,
  AssistantMessage,
  AssistantStatus,
  AssistantTurn,
  SendAssistantMessageResult,
} from "@/lib/types/assistant";

/**
 * Whether the assistant is on, and today's usage. Fail-soft: it's called
 * from the shared layout, so a backend hiccup (or the feature being off,
 * which the other routes answer with 503) just hides the widget — `null`.
 */
export async function getAssistantStatus(): Promise<AssistantStatus | null> {
  try {
    return await api.get<AssistantStatus>(ASSISTANT_ENDPOINT.STATUS);
  } catch {
    return null;
  }
}

export async function listAssistantConversations(page = 1, limit = 20): Promise<AssistantConversation[]> {
  const { items } = await api.getPaginated<AssistantConversation[]>(ASSISTANT_ENDPOINT.CONVERSATIONS, {
    searchParams: { page, limit },
  });
  return items;
}

export async function createAssistantConversation(): Promise<AssistantConversation> {
  return api.post<AssistantConversation>(ASSISTANT_ENDPOINT.CONVERSATIONS);
}

/** The conversation's latest messages, oldest first (the backend keeps the newest 100). */
export async function getAssistantMessages(conversationId: string): Promise<AssistantMessage[]> {
  return api.get<AssistantMessage[]>(ASSISTANT_ENDPOINT.MESSAGES(conversationId));
}

/**
 * Asks a question. The answer is not in the response: it streams over the
 * socket (`assistant:*`) and is saved, so `getAssistantMessages` returns it
 * once done. Safe to retry with the same `clientMessageId` — the backend
 * returns the turn it already started.
 */
export async function sendAssistantMessage(
  conversationId: string,
  content: string,
  clientMessageId: string,
): Promise<SendAssistantMessageResult> {
  try {
    const turn = await api.post<AssistantTurn>(ASSISTANT_ENDPOINT.MESSAGES(conversationId), {
      content,
      clientMessageId,
    });
    return { ok: true, turn };
  } catch (error) {
    if (error instanceof ApiError) {
      return { ok: false, status: error.status, code: error.code, message: error.message };
    }
    return { ok: false, status: 0, message: "" };
  }
}

export async function deleteAssistantConversation(id: string): Promise<void> {
  await api.delete(ASSISTANT_ENDPOINT.CONVERSATION_DETAIL(id));
}
