import { render, screen } from "@testing-library/react";
import { AssistantMarkdown } from "@/components/assistant/assistant-markdown";

describe("AssistantMarkdown", () => {
  it("renders bold, italic, code and line breaks", () => {
    const { container } = render(
      <AssistantMarkdown content={"Lương **30 triệu**, làm *hybrid*\nDùng `React`"} />,
    );
    expect(container.querySelector("strong")).toHaveTextContent("30 triệu");
    expect(container.querySelector("em")).toHaveTextContent("hybrid");
    expect(container.querySelector("code")).toHaveTextContent("React");
    expect(container.querySelector("br")).not.toBeNull();
  });

  it("renders bullet and numbered lists", () => {
    const { container } = render(
      <AssistantMarkdown content={"Có 2 job:\n- Frontend\n- Backend\n\n1. Một\n2. Hai"} />,
    );
    expect(container.querySelectorAll("ul > li")).toHaveLength(2);
    expect(container.querySelectorAll("ol > li")).toHaveLength(2);
    expect(screen.getByText("Có 2 job:")).toBeInTheDocument();
  });

  it("shows headings as bold lines, not raw #", () => {
    render(<AssistantMarkdown content={"## Kết quả"} />);
    expect(screen.getByText("Kết quả")).toHaveClass("font-semibold");
  });

  it("never turns HTML in the answer into elements", () => {
    const { container } = render(
      <AssistantMarkdown content={'<img src=x onerror="alert(1)"> <script>alert(1)</script> **ok**'} />,
    );
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("script")).toBeNull();
    expect(container).toHaveTextContent('<img src=x onerror="alert(1)">');
  });

  it("shows links as their text only", () => {
    const { container } = render(<AssistantMarkdown content={"Xem [tin này](javascript:alert(1))"} />);
    expect(container.querySelector("a")).toBeNull();
    expect(container).toHaveTextContent("Xem tin này");
  });
});
