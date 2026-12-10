// Candidate chat assistant — mirrors the backend's assistant module
// (src/modules/assistant in recruitment-platform-be, API_GUIDE.md §4.15).

export type AssistantMessageRole = "USER" | "ASSISTANT";
export type AssistantMessageStatus = "PENDING" | "COMPLETED" | "FAILED";

/** What the bot is doing right now — sent over the socket as `assistant:status`. */
export type AssistantPhase =
  | "thinking"
  | "searching_jobs"
  | "reading_job"
  | "reading_company"
  | "reading_recommendations"
  | "reading_applications"
  | "reading_interviews"
  | "reading_taxonomy";

export interface AssistantStatus {
  enabled: boolean;
  dailyMessageLimit: number;
  usedToday: number;
}

export interface AssistantConversation {
  id: string;
  title: string | null;
  createdAt: string;
  updatedAt: string;
}

/** A job card under an answer. */
export interface AssistantJobCard {
  id: string;
  title: string;
  company: { id: string; name: string; logoUrl: string | null } | null;
  location: string;
  employmentType: string;
  workMode: string;
  level: string | null;
  salaryMin: number | null;
  salaryMax: number | null;
  currency: string;
  expiresAt: string | null;
  /** Open and not expired — whether "Ứng tuyển" still makes sense. */
  isOpen: boolean;
}

export interface AssistantMessage {
  id: string;
  conversationId: string;
  role: AssistantMessageRole;
  status: AssistantMessageStatus;
  content: string;
  jobIds: string[];
  jobs: AssistantJobCard[];
  clientMessageId: string | null;
  replyToId: string | null;
  errorCode: string | null;
  createdAt: string;
}

export interface AssistantTurn {
  turnId: string;
  userMessage: AssistantMessage;
  assistantMessage: AssistantMessage;
}

/**
 * Result of sending a question. A plain object rather than a thrown error:
 * Next.js strips the message of an error thrown from a Server Action in
 * production builds, and the widget needs the status to explain a 429
 * (daily limit) or 409 (an answer is still being written).
 */
export type SendAssistantMessageResult =
  { ok: true; turn: AssistantTurn } | { ok: false; status: number; code?: string; message: string };

// Socket payloads (server → client, only to the asker's own sockets).
export interface AssistantStatusPayload {
  conversationId: string;
  turnId: string;
  phase: AssistantPhase;
}
export interface AssistantDeltaPayload {
  conversationId: string;
  turnId: string;
  text: string;
}
export interface AssistantDonePayload {
  conversationId: string;
  turnId: string;
  message: AssistantMessage;
}
export interface AssistantErrorPayload {
  conversationId: string;
  turnId: string;
  code: string;
  message: string;
}
