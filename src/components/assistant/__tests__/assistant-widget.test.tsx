import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AssistantWidget } from "@/components/assistant/assistant-widget";
import {
  createAssistantConversation,
  getAssistantMessages,
  listAssistantConversations,
  sendAssistantMessage,
} from "@/lib/services/assistant.service";
import type { AssistantJobCard, AssistantMessage } from "@/lib/types/assistant";

type Listener = (...args: unknown[]) => void;

function createMockSocket() {
  const listeners: Record<string, Listener[]> = {};
  const managerListeners: Record<string, Listener[]> = {};
  return {
    connect: jest.fn(),
    disconnect: jest.fn(),
    on: jest.fn((event: string, cb: Listener) => {
      (listeners[event] ??= []).push(cb);
    }),
    off: jest.fn((event: string, cb: Listener) => {
      listeners[event] = (listeners[event] ?? []).filter((l) => l !== cb);
    }),
    io: {
      on: jest.fn((event: string, cb: Listener) => {
        (managerListeners[event] ??= []).push(cb);
      }),
      off: jest.fn(),
    },
    trigger(event: string, payload: unknown) {
      for (const cb of listeners[event] ?? []) cb(payload);
    },
  };
}

const mockSocket = createMockSocket();

jest.mock("@/lib/realtime/assistant-socket", () => ({
  getAssistantSocket: () => mockSocket,
}));

jest.mock("@/lib/services/assistant.service", () => ({
  listAssistantConversations: jest.fn(),
  createAssistantConversation: jest.fn(),
  getAssistantMessages: jest.fn(),
  sendAssistantMessage: jest.fn(),
  deleteAssistantConversation: jest.fn(),
}));

const status = { enabled: true, dailyMessageLimit: 50, usedToday: 3 };
const conversation = {
  id: "c1",
  title: null,
  createdAt: "2026-12-10T00:00:00Z",
  updatedAt: "2026-12-10T00:00:00Z",
};

function message(overrides: Partial<AssistantMessage>): AssistantMessage {
  return {
    id: "m",
    conversationId: "c1",
    role: "USER",
    status: "COMPLETED",
    content: "",
    jobIds: [],
    jobs: [],
    clientMessageId: null,
    replyToId: null,
    errorCode: null,
    createdAt: "2026-12-10T00:00:00Z",
    ...overrides,
  };
}

const job: AssistantJobCard = {
  id: "j1",
  title: "Frontend Developer",
  company: { id: "co1", name: "Acme", logoUrl: null },
  location: "Hồ Chí Minh",
  employmentType: "FULL_TIME",
  workMode: "HYBRID",
  level: "JUNIOR",
  salaryMin: 20_000_000,
  salaryMax: 30_000_000,
  currency: "VND",
  expiresAt: null,
  isOpen: true,
};

const question = message({ id: "q1", role: "USER", content: "Tìm job React" });
const pendingAnswer = message({ id: "a1", role: "ASSISTANT", status: "PENDING", replyToId: "q1" });

beforeAll(() => {
  Object.defineProperty(globalThis, "crypto", {
    value: { randomUUID: () => "00000000-0000-4000-8000-000000000001" },
    configurable: true,
  });
});

beforeEach(() => {
  jest.clearAllMocks();
  (listAssistantConversations as jest.Mock).mockResolvedValue([]);
  (getAssistantMessages as jest.Mock).mockResolvedValue([]);
  (createAssistantConversation as jest.Mock).mockResolvedValue(conversation);
  (sendAssistantMessage as jest.Mock).mockResolvedValue({
    ok: true,
    turn: { turnId: "a1", userMessage: question, assistantMessage: pendingAnswer },
  });
});

async function openWidget() {
  render(<AssistantWidget status={status} />);
  fireEvent.click(screen.getByRole("button", { name: "Mở trợ lý tìm việc" }));
  await waitFor(() => expect(listAssistantConversations).toHaveBeenCalled());
  expect(mockSocket.connect).toHaveBeenCalled();
}

async function ask(text: string) {
  fireEvent.change(screen.getByLabelText("Câu hỏi cho trợ lý"), { target: { value: text } });
  fireEvent.click(screen.getByRole("button", { name: "Gửi câu hỏi" }));
  await waitFor(() => expect(sendAssistantMessage).toHaveBeenCalled());
}

describe("AssistantWidget", () => {
  it("starts a conversation, streams the answer and shows job cards", async () => {
    await openWidget();
    await ask("Tìm job React");

    expect(createAssistantConversation).toHaveBeenCalled();
    expect(sendAssistantMessage).toHaveBeenCalledWith(
      "c1",
      "Tìm job React",
      "00000000-0000-4000-8000-000000000001",
    );
    expect(await screen.findByText("Tìm job React")).toBeInTheDocument();
    expect(screen.getByText("Đang suy nghĩ…")).toBeInTheDocument();

    act(() =>
      mockSocket.trigger("assistant:status", { conversationId: "c1", turnId: "a1", phase: "searching_jobs" }),
    );
    expect(screen.getByText("Đang tìm job…")).toBeInTheDocument();

    act(() =>
      mockSocket.trigger("assistant:delta", { conversationId: "c1", turnId: "a1", text: "Có **1 job**" }),
    );
    expect(screen.getByText("1 job").tagName).toBe("STRONG");

    act(() =>
      mockSocket.trigger("assistant:done", {
        conversationId: "c1",
        turnId: "a1",
        message: {
          ...pendingAnswer,
          status: "COMPLETED",
          content: "Có **1 job** phù hợp",
          jobs: [job],
          jobIds: ["j1"],
        },
      }),
    );
    expect(screen.queryByText("Đang tìm job…")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Frontend Developer" })).toHaveAttribute("href", "/jobs/j1");
    expect(screen.getByRole("link", { name: "Ứng tuyển" })).toHaveAttribute("href", "/jobs/j1");
    expect(screen.getByText(/Còn 46\/50 câu hỏi hôm nay/)).toBeInTheDocument();
  });

  it("keeps an answer that finished before the send call returned", async () => {
    let resolveSend: (v: unknown) => void = () => {};
    (sendAssistantMessage as jest.Mock).mockReturnValue(new Promise((r) => (resolveSend = r)));
    await openWidget();
    await ask("Tìm job React");

    act(() =>
      mockSocket.trigger("assistant:done", {
        conversationId: "c1",
        turnId: "a1",
        message: { ...pendingAnswer, status: "COMPLETED", content: "Xong rồi" },
      }),
    );
    await act(async () => {
      resolveSend({
        ok: true,
        turn: { turnId: "a1", userMessage: question, assistantMessage: pendingAnswer },
      });
    });

    expect(screen.getByText("Xong rồi")).toBeInTheDocument();
    expect(screen.queryByText("Đang suy nghĩ…")).not.toBeInTheDocument();
  });

  it("shows the daily-limit message and gives the question back", async () => {
    (sendAssistantMessage as jest.Mock).mockResolvedValue({
      ok: false,
      status: 429,
      code: "ASSISTANT_DAILY_LIMIT_EXCEEDED",
      message: "Bạn đã dùng hết 50 câu hỏi hôm nay.",
    });
    await openWidget();
    await ask("Tìm job React");

    expect(await screen.findByRole("alert")).toHaveTextContent("Bạn đã dùng hết 50 câu hỏi hôm nay.");
    expect(screen.getByLabelText("Câu hỏi cho trợ lý")).toHaveValue("Tìm job React");
    expect(screen.queryByText("Tìm job React", { selector: "p" })).not.toBeInTheDocument();
  });

  it("shows a safe error with retry when the answer fails, and retries the same question", async () => {
    await openWidget();
    await ask("Tìm job React");

    act(() =>
      mockSocket.trigger("assistant:error", {
        conversationId: "c1",
        turnId: "a1",
        code: "AI_PROVIDER_ERROR",
        message: "Trợ lý đang gặp sự cố, bạn thử lại sau nhé.",
      }),
    );
    expect(screen.getByText("Trợ lý đang gặp sự cố, bạn thử lại sau nhé.")).toBeInTheDocument();

    (sendAssistantMessage as jest.Mock).mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Thử lại" }));
    await waitFor(() =>
      expect(sendAssistantMessage).toHaveBeenCalledWith("c1", "Tìm job React", expect.any(String)),
    );
  });

  it("reopens the latest conversation with its saved messages", async () => {
    (listAssistantConversations as jest.Mock).mockResolvedValue([
      { ...conversation, title: "Tìm job React" },
    ]);
    (getAssistantMessages as jest.Mock).mockResolvedValue([
      question,
      message({ id: "a1", role: "ASSISTANT", content: "Đây là kết quả", replyToId: "q1" }),
    ]);
    await openWidget();

    expect(await screen.findByText("Đây là kết quả")).toBeInTheDocument();
    expect(getAssistantMessages).toHaveBeenCalledWith("c1");
  });

  it("disables asking once the daily limit is used up", async () => {
    render(<AssistantWidget status={{ ...status, usedToday: 50 }} />);
    fireEvent.click(screen.getByRole("button", { name: "Mở trợ lý tìm việc" }));
    await waitFor(() => expect(listAssistantConversations).toHaveBeenCalled());

    expect(screen.getByLabelText("Câu hỏi cho trợ lý")).toBeDisabled();
    expect(screen.getByText(/Còn 0\/50/)).toBeInTheDocument();
  });
});
