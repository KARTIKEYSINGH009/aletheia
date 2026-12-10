'use client';

import React, { useEffect, useRef, useState } from 'react';
import { ExternalLink, X } from 'lucide-react';
import { getFaviconUrl, isSafeHttpUrl } from '@/lib/citations';
import type { SourceItem } from '@/lib/types';

interface SourcesSidebarProps {
  sources: SourceItem[];
  highlightedSourceIndex: number | null;
  onSelectSource: (index: number | null) => void;
  variant?: 'sidebar' | 'tab';
  onClose?: () => void;
}

function SourceFavicon({ domain }: { domain: string }) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <span
        aria-hidden="true"
        className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border border-[#CBD5E1] bg-[#F1F5F9] font-mono text-[9px] font-medium uppercase text-[#475569]"
      >
        {domain.slice(0, 1) || '?'}
      </span>
    );
  }

  return (
    <img
      src={getFaviconUrl(domain)}
      alt=""
      width={14}
      height={14}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className="h-3.5 w-3.5 shrink-0 rounded-[2px] object-contain"
    />
  );
}

export function SourcesSidebar({
  sources,
  highlightedSourceIndex,
  onSelectSource,
  variant = 'sidebar',
  onClose,
}: SourcesSidebarProps) {
  const itemRefs = useRef<Map<number, HTMLLIElement>>(new Map());

  useEffect(() => {
    if (highlightedSourceIndex == null) return;
    const el = itemRefs.current.get(highlightedSourceIndex);
    if (el) {
      el.scrollIntoView({ behavior: 'auto', block: 'nearest' });
    }
  }, [highlightedSourceIndex]);

  const content =
    sources.length === 0 ? (
      <div className="rounded-[6px] border border-[#E2E8F0] bg-[#F8FAFC] p-4 text-[13px] text-[#475569]">
        No verified web sources for this turn yet.
      </div>
    ) : (
      <ol className="space-y-2.5">
        {sources.map((src) => {
          const isHighlighted = highlightedSourceIndex === src.index;
          const safeHref = isSafeHttpUrl(src.url) ? src.url : undefined;

          return (
            <li
              key={src.index}
              ref={(node) => {
                if (node) {
                  itemRefs.current.set(src.index, node);
                } else {
                  itemRefs.current.delete(src.index);
                }
              }}
              onClick={() => onSelectSource(src.index)}
              className={`rounded-[6px] border p-3 transition-shadow ${
                isHighlighted
                  ? 'border-[#0F766E] bg-[#F0FDFA] shadow-[0_1px_3px_rgba(15,23,42,0.08)]'
                  : 'border-[#E2E8F0] bg-[#FFFFFF] hover:border-[#CBD5E1] hover:shadow-[0_1px_3px_rgba(15,23,42,0.08)]'
              }`}
            >
              <div className="mb-1 flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-1.5">
                  <span
                    className={`inline-flex h-5 min-w-5 items-center justify-center rounded px-1 font-mono text-[11px] font-medium tabular-nums ${
                      isHighlighted
                        ? 'bg-[#0F766E] text-[#FFFFFF]'
                        : 'bg-[#F1F5F9] text-[#334155]'
                    }`}
                  >
                    {src.index}
                  </span>
                  <SourceFavicon domain={src.domain} />
                  <span className="truncate font-mono text-[11.5px] text-[#475569]">
                    {src.domain}
                  </span>
                </div>
                {safeHref && (
                  <a
                    href={safeHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`Open ${src.title} in new tab`}
                    onClick={(e) => e.stopPropagation()}
                    className="shrink-0 rounded p-1 text-[#64748B] transition-colors hover:bg-[#F1F5F9] hover:text-[#0F766E]"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}
              </div>

              {safeHref ? (
                <a
                  href={safeHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  className="block text-[13px] font-semibold leading-snug text-[#0F172A] hover:text-[#0F766E] hover:underline"
                >
                  {src.title}
                </a>
              ) : (
                <div className="text-[13px] font-semibold leading-snug text-[#0F172A]">
                  {src.title}
                </div>
              )}

              {src.snippet && (
                <p className="mt-1 line-clamp-3 text-[12px] leading-relaxed text-[#475569]">
                  {src.snippet}
                </p>
              )}

              <div className="mt-1.5 truncate font-mono text-[10.5px] text-[#64748B]">
                {src.url}
              </div>
            </li>
          );
        })}
      </ol>
    );

  if (variant === 'tab') {
    return <div className="py-1">{content}</div>;
  }

  return (
    <aside
      aria-label="Verified Sources"
      className="flex h-full w-full flex-col border-l border-[#E2E8F0] bg-[#F8FAFC]"
    >
      <div className="flex items-center justify-between border-b border-[#E2E8F0] bg-[#FFFFFF] px-4 py-3">
        <div className="flex items-center gap-2">
          <h2 className="text-[13px] font-semibold text-[#0F172A]">Sources</h2>
          <span className="font-mono text-[11.5px] tabular-nums text-[#64748B]">
            ({sources.length})
          </span>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sources sidebar"
            className="rounded p-1 text-[#64748B] transition-colors hover:bg-[#F1F5F9] hover:text-[#0F172A]"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>
      <div className="flex-1 overflow-y-auto p-3">{content}</div>
    </aside>
  );
}
