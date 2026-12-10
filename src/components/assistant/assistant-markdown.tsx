import { Fragment, type ReactNode } from "react";

/**
 * Renders the small Markdown subset the assistant is told to use (its
 * prompt allows "short lists, bold", never HTML): paragraphs, line breaks,
 * `-`/`*`/`•` and `1.` lists, `#` headings (shown as bold lines), **bold**,
 * *italic* / _italic_ and `code`.
 *
 * Safe by construction: it only ever creates React elements and text
 * nodes — no `dangerouslySetInnerHTML` — so any HTML in the model's
 * output (or echoed from a job description) is shown as literal text.
 * Links are shown as their text only: the bot is told not to print URLs,
 * and job cards carry the real links.
 */
export function AssistantMarkdown({ content }: { content: string }) {
  return <div className="space-y-2 break-words">{renderBlocks(content)}</div>;
}

type Block =
  | { kind: "p"; lines: string[] }
  | { kind: "h"; text: string }
  | { kind: "ul"; items: string[] }
  | { kind: "ol"; items: string[]; start: number };

const UL_ITEM = /^\s*[-*•]\s+(.*)$/;
const OL_ITEM = /^\s*(\d+)[.)]\s+(.*)$/;
const HEADING = /^\s*#{1,6}\s+(.*)$/;

function parseBlocks(content: string): Block[] {
  const blocks: Block[] = [];
  let current: Block | null = null;
  const flush = () => {
    if (current) blocks.push(current);
    current = null;
  };

  for (const line of content.replace(/\r\n/g, "\n").split("\n")) {
    if (!line.trim()) {
      flush();
      continue;
    }
    const heading = HEADING.exec(line);
    const ul = UL_ITEM.exec(line);
    const ol = OL_ITEM.exec(line);
    if (heading) {
      flush();
      blocks.push({ kind: "h", text: heading[1] });
    } else if (ul) {
      if (current?.kind !== "ul") flush();
      if (!current) current = { kind: "ul", items: [] };
      (current as Extract<Block, { kind: "ul" }>).items.push(ul[1]);
    } else if (ol) {
      if (current?.kind !== "ol") flush();
      if (!current) current = { kind: "ol", items: [], start: Number(ol[1]) };
      (current as Extract<Block, { kind: "ol" }>).items.push(ol[2]);
    } else if (current && current.kind !== "p" && /^\s{2,}\S/.test(line)) {
      // An indented continuation of the last list item.
      const items: string[] = current.items;
      items[items.length - 1] += ` ${line.trim()}`;
    } else {
      if (current?.kind !== "p") flush();
      if (!current) current = { kind: "p", lines: [] };
      (current as Extract<Block, { kind: "p" }>).lines.push(line);
    }
  }
  flush();
  return blocks;
}

function renderBlocks(content: string): ReactNode[] {
  return parseBlocks(content).map((block, i) => {
    switch (block.kind) {
      case "h":
        return (
          <p key={i} className="font-semibold">
            {renderInline(block.text)}
          </p>
        );
      case "ul":
        return (
          <ul key={i} className="list-disc space-y-1 pl-5">
            {block.items.map((item, j) => (
              <li key={j}>{renderInline(item)}</li>
            ))}
          </ul>
        );
      case "ol":
        return (
          <ol key={i} start={block.start} className="list-decimal space-y-1 pl-5">
            {block.items.map((item, j) => (
              <li key={j}>{renderInline(item)}</li>
            ))}
          </ol>
        );
      case "p":
        return (
          <p key={i}>
            {block.lines.map((line, j) => (
              <Fragment key={j}>
                {j > 0 && <br />}
                {renderInline(line)}
              </Fragment>
            ))}
          </p>
        );
    }
  });
}

// `code`, **bold**, __bold__, *italic*, _italic_, [text](url).
const INLINE =
  /(`[^`]+`)|(\*\*[^*]+\*\*)|(__[^_]+__)|(\*[^*\s][^*]*\*)|(_[^_\s][^_]*_)|(\[[^\]]+\]\([^)]+\))/g;

export function renderInline(text: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let last = 0;
  let key = 0;
  for (const match of text.matchAll(INLINE)) {
    const token = match[0];
    const index = match.index ?? 0;
    if (index > last) nodes.push(text.slice(last, index));
    if (token.startsWith("`")) {
      nodes.push(
        <code key={key++} className="bg-muted rounded px-1 py-0.5 text-[0.85em]">
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith("**") || token.startsWith("__")) {
      nodes.push(<strong key={key++}>{renderInline(token.slice(2, -2))}</strong>);
    } else if (token.startsWith("[")) {
      nodes.push(token.slice(1, token.indexOf("](")));
    } else {
      nodes.push(<em key={key++}>{token.slice(1, -1)}</em>);
    }
    last = index + token.length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}
