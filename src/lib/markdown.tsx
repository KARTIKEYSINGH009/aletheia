'use client';

import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import {
  isSafeHttpUrl,
  splitTextWithCitations,
  stripInvalidCitations,
} from './citations';
import type { SourceItem } from './types';

interface MarkdownRendererProps {
  markdown: string;
  sources: SourceItem[];
  highlightedSourceIndex: number | null;
  onSelectSource: (index: number) => void;
}

function CodeBlock({ language, code }: { language: string; code: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <div className="my-3.5 overflow-hidden rounded-[3px] border border-[var(--border)] bg-[var(--surface-subtle)]">
      <div className="flex items-center justify-between border-b border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-1.5">
        <span className="font-mono text-[11px] font-medium text-[var(--text-muted)]">
          {language || 'text'}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--border)] hover:text-[var(--text)]"
        >
          {copied ? (
            <>
              <Check className="h-3 w-3 text-[var(--verified)]" />
              <span className="text-[var(--verified)]">Copied</span>
            </>
          ) : (
            <>
              <Copy className="h-3 w-3" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      <pre className="overflow-x-auto p-3.5 font-mono text-[12.5px] leading-relaxed text-[var(--text)]">
        <code>{code}</code>
      </pre>
    </div>
  );
}

function renderTextWithCitations(
  text: string,
  sources: SourceItem[],
  highlightedSourceIndex: number | null,
  onSelectSource: (index: number) => void,
  keyPrefix: string
): React.ReactNode[] {
  // Citations render as full-size buttons in the Audit Stream bands,
  // never as inline pills or hover popovers, so markers are dropped here.
  void highlightedSourceIndex;
  void onSelectSource;
  const segments = splitTextWithCitations(text, sources);
  return segments
    .filter((seg) => seg.type === 'text')
    .map((seg, idx) => (
      <React.Fragment key={`${keyPrefix}-t-${idx}`}>
        {seg.type === 'text' ? seg.value : ''}
      </React.Fragment>
    ));
}

function renderInline(
  text: string,
  sources: SourceItem[],
  highlightedSourceIndex: number | null,
  onSelectSource: (index: number) => void,
  keyPrefix: string
): React.ReactNode[] {
  // Tokenize inline code, links, bold, and italic safely without raw HTML injection
  const tokenRegex =
    /(`[^`\n]+`|\[[^\]]+\]\((https?:\/\/[^\s)]+)\)|\*\*[^*\n]+\*\*|\*[^*\n]+\*)/g;
  const nodes: React.ReactNode[] = [];
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  let partIdx = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIdx) {
      const plain = text.slice(lastIdx, match.index);
      nodes.push(
        ...renderTextWithCitations(
          plain,
          sources,
          highlightedSourceIndex,
          onSelectSource,
          `${keyPrefix}-p-${partIdx++}`
        )
      );
    }

    const token = match[0];

    if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code
          key={`${keyPrefix}-code-${partIdx++}`}
          className="rounded border border-[var(--border)] bg-[var(--surface-subtle)] px-1 py-0.5 font-mono text-[0.86em] text-[var(--text)]"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <strong
          key={`${keyPrefix}-b-${partIdx++}`}
          className="font-semibold text-[var(--text)]"
        >
          {renderInline(
            token.slice(2, -2),
            sources,
            highlightedSourceIndex,
            onSelectSource,
            `${keyPrefix}-bi-${partIdx}`
          )}
        </strong>
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      nodes.push(
        <em key={`${keyPrefix}-i-${partIdx++}`} className="italic">
          {renderInline(
            token.slice(1, -1),
            sources,
            highlightedSourceIndex,
            onSelectSource,
            `${keyPrefix}-ii-${partIdx}`
          )}
        </em>
      );
    } else if (token.startsWith('[')) {
      const linkMatch = token.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/);
      if (linkMatch && isSafeHttpUrl(linkMatch[2])) {
        nodes.push(
          <a
            key={`${keyPrefix}-a-${partIdx++}`}
            href={linkMatch[2]}
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-[var(--accent)] underline decoration-[var(--accent-border)] underline-offset-2 hover:text-[var(--accent-hover)] hover:decoration-[var(--accent)]"
          >
            {linkMatch[1]}
          </a>
        );
      } else {
        nodes.push(
          ...renderTextWithCitations(
            token,
            sources,
            highlightedSourceIndex,
            onSelectSource,
            `${keyPrefix}-fb-${partIdx++}`
          )
        );
      }
    }

    lastIdx = match.index + token.length;
  }

  if (lastIdx < text.length) {
    nodes.push(
      ...renderTextWithCitations(
        text.slice(lastIdx),
        sources,
        highlightedSourceIndex,
        onSelectSource,
        `${keyPrefix}-tail-${partIdx++}`
      )
    );
  }

  return nodes;
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|')) return false;
  const cells = trimmed
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());
  return cells.length >= 2 && cells.every((c) => /^:?-{3,}:?$/.test(c));
}

function parseTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());
}

export function MarkdownRenderer({
  markdown,
  sources,
  highlightedSourceIndex,
  onSelectSource,
}: MarkdownRendererProps) {
  // Enforce strict grounding: strip any [n] outside 1..sources.length before rendering
  const sanitized = stripInvalidCitations(markdown, sources.length);
  const lines = sanitized.replace(/\r\n/g, '\n').split('\n');
  const blocks: React.ReactNode[] = [];

  let i = 0;
  let blockKey = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Fenced code block
    if (trimmed.startsWith('```')) {
      const language = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      blocks.push(
        <CodeBlock
          key={`block-${blockKey++}`}
          language={language}
          code={codeLines.join('\n')}
        />
      );
      continue;
    }

    // Headings
    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const content = headingMatch[2];
      const rendered = renderInline(
        content,
        sources,
        highlightedSourceIndex,
        onSelectSource,
        `h-${blockKey}`
      );
      if (level === 1) {
        blocks.push(
          <h1
            key={`block-${blockKey++}`}
            className="mt-5 mb-2.5 text-[19px] font-semibold tracking-tight text-[var(--text)] first:mt-0"
          >
            {rendered}
          </h1>
        );
      } else if (level === 2) {
        blocks.push(
          <h2
            key={`block-${blockKey++}`}
            className="mt-5 mb-2 border-b border-[var(--border)] pb-1.5 text-[16px] font-semibold tracking-tight text-[var(--text)] first:mt-0"
          >
            {rendered}
          </h2>
        );
      } else {
        blocks.push(
          <h3
            key={`block-${blockKey++}`}
            className="mt-4 mb-1.5 text-[14.5px] font-semibold text-[var(--text)] first:mt-0"
          >
            {rendered}
          </h3>
        );
      }
      i++;
      continue;
    }

    // Horizontal rule
    if (/^([-*_])\1{2,}$/.test(trimmed)) {
      blocks.push(
        <hr key={`block-${blockKey++}`} className="my-4 border-[var(--border)]" />
      );
      i++;
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      const quoteText = quoteLines.join(' ');
      const isNotice =
        /extractive mode|unsourced notice/i.test(quoteText);
      blocks.push(
        <blockquote
          key={`block-${blockKey++}`}
          className={`my-3.5 rounded-[3px] border px-3.5 py-2.5 text-[13.5px] leading-relaxed ${
            isNotice
              ? 'border-[var(--warning-border)] bg-[var(--warning-subtle)] text-[var(--warning)]'
              : 'border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-soft)]'
          }`}
        >
          {renderInline(
            quoteText,
            sources,
            highlightedSourceIndex,
            onSelectSource,
            `q-${blockKey}`
          )}
        </blockquote>
      );
      continue;
    }

    // GFM Table
    if (
      trimmed.includes('|') &&
      i + 1 < lines.length &&
      isTableSeparator(lines[i + 1])
    ) {
      const headers = parseTableRow(lines[i]);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().includes('|')) {
        rows.push(parseTableRow(lines[i]));
        i++;
      }

      blocks.push(
        <div
          key={`block-${blockKey++}`}
          className="my-4 overflow-x-auto rounded-[3px] border border-[var(--border)]"
        >
          <table className="w-full border-collapse text-left text-[13.5px]">
            <thead>
              <tr className="border-b border-[var(--border)] bg-[var(--surface-subtle)]">
                {headers.map((header, colIdx) => (
                  <th
                    key={`th-${colIdx}`}
                    className="px-3 py-2 font-semibold text-[var(--text)]"
                  >
                    {renderInline(
                      header,
                      sources,
                      highlightedSourceIndex,
                      onSelectSource,
                      `th-${blockKey}-${colIdx}`
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)] bg-[var(--surface)]">
              {rows.map((row, rowIdx) => (
                <tr key={`tr-${rowIdx}`} className="hover:bg-[var(--surface-subtle)]">
                  {headers.map((_, colIdx) => {
                    const cell = row[colIdx] ?? '';
                    const isNumeric = /^[\d.,%$+\-\sKMB]+$/.test(cell.replace(/\[\d+\]/g, '').trim());
                    return (
                      <td
                        key={`td-${rowIdx}-${colIdx}`}
                        className={`px-3 py-2 align-top text-[var(--text-soft)] ${
                          isNumeric ? 'font-mono tabular-nums' : ''
                        }`}
                      >
                        {renderInline(
                          cell,
                          sources,
                          highlightedSourceIndex,
                          onSelectSource,
                          `td-${blockKey}-${rowIdx}-${colIdx}`
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // Unordered list
    if (/^[-*+]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*+]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*+]\s+/, ''));
        i++;
      }
      blocks.push(
        <ul
          key={`block-${blockKey++}`}
          className="my-3 list-disc space-y-1.5 pl-5 text-[15px] leading-[1.65] text-[var(--text-soft)]"
        >
          {items.map((item, idx) => (
            <li key={`ul-${idx}`} className="pl-0.5">
              {renderInline(
                item,
                sources,
                highlightedSourceIndex,
                onSelectSource,
                `ul-${blockKey}-${idx}`
              )}
            </li>
          ))}
        </ul>
      );
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ''));
        i++;
      }
      blocks.push(
        <ol
          key={`block-${blockKey++}`}
          className="my-3 list-decimal space-y-1.5 pl-5 text-[15px] leading-[1.65] text-[var(--text-soft)]"
        >
          {items.map((item, idx) => (
            <li key={`ol-${idx}`} className="pl-0.5">
              {renderInline(
                item,
                sources,
                highlightedSourceIndex,
                onSelectSource,
                `ol-${blockKey}-${idx}`
              )}
            </li>
          ))}
        </ol>
      );
      continue;
    }

    // Paragraph (collect consecutive plain lines)
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !lines[i].trim().startsWith('```') &&
      !/^#{1,4}\s+/.test(lines[i].trim()) &&
      !lines[i].trim().startsWith('>') &&
      !/^[-*+]\s+/.test(lines[i].trim()) &&
      !/^\d+\.\s+/.test(lines[i].trim()) &&
      !(lines[i].trim().includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
    ) {
      paraLines.push(lines[i].trim());
      i++;
    }

    blocks.push(
      <p
        key={`block-${blockKey++}`}
        className="my-3 text-[15px] leading-[1.68] text-[var(--text-soft)] first:mt-0"
      >
        {renderInline(
          paraLines.join(' '),
          sources,
          highlightedSourceIndex,
          onSelectSource,
          `p-${blockKey}`
        )}
      </p>
    );
  }

  return <div className="max-w-[70ch]">{blocks}</div>;
}
