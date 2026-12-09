'use client';

import React, { useEffect, useRef, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { getDomainLabel, getFaviconUrl, isSafeHttpUrl } from '@/lib/citations';
import type { SourceItem } from '@/lib/types';

interface CitationPillProps {
  sources: SourceItem[];
  highlightedSourceIndex: number | null;
  onSelectSource: (index: number) => void;
}

function DomainFavicon({ domain }: { domain: string }) {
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

export function CitationPill({
  sources,
  highlightedSourceIndex,
  onSelectSource,
}: CitationPillProps) {
  const [open, setOpen] = useState(false);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    };
  }, []);

  if (!sources || sources.length === 0) return null;

  const primary = sources[0];
  const extraCount = sources.length - 1;
  const domainLabel = getDomainLabel(primary.domain);
  const isHighlighted = sources.some((s) => s.index === highlightedSourceIndex);

  const handleEnter = () => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    setOpen(true);
  };

  const handleLeave = () => {
    closeTimerRef.current = setTimeout(() => {
      setOpen(false);
    }, 150);
  };

  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    onSelectSource(primary.index);
    setOpen((prev) => !prev);
  };

  return (
    <>
      {'\u00A0'}
      <span
        className="relative inline-block align-baseline"
        onMouseEnter={handleEnter}
        onMouseLeave={handleLeave}
      >
        <button
          type="button"
          onClick={handleClick}
          onFocus={handleEnter}
          onBlur={handleLeave}
          aria-label={`Source ${primary.index}: ${primary.domain}${extraCount > 0 ? ` and ${extraCount} more` : ''}`}
          className={`inline-flex items-center rounded border px-1.5 py-[1px] font-mono text-[11px] leading-[1.35] font-medium tabular-nums whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#0F766E] ${
            isHighlighted
              ? 'border-[#0F766E] bg-[#F0FDFA] text-[#0F766E]'
              : 'border-[#CBD5E1] bg-[#F1F5F9] text-[#334155] hover:border-[#0F766E] hover:bg-[#F0FDFA] hover:text-[#0F766E]'
          }`}
        >
          <span>{domainLabel}</span>
          {extraCount > 0 && (
            <span className="ml-1 text-[#0F766E]">+{extraCount}</span>
          )}
        </button>

        {open && (
          <div
            role="tooltip"
            onMouseEnter={handleEnter}
            onMouseLeave={handleLeave}
            className="absolute bottom-full left-0 z-40 mb-1.5 w-80 max-w-[85vw] rounded-[6px] border border-[#CBD5E1] bg-[#FFFFFF] p-2.5 text-left shadow-sm"
          >
            <div className="divide-y divide-[#E2E8F0]">
              {sources.map((src) => {
                const safeHref = isSafeHttpUrl(src.url) ? src.url : undefined;
                return (
                  <div key={src.index} className="py-2 first:pt-0 last:pb-0">
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <DomainFavicon domain={src.domain} />
                        <span className="truncate font-mono text-[11px] text-[#475569]">
                          {src.domain}
                        </span>
                      </div>
                      <span className="shrink-0 font-mono text-[11px] font-medium tabular-nums text-[#0F766E]">
                        [{src.index}]
                      </span>
                    </div>
                    {safeHref ? (
                      <a
                        href={safeHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => onSelectSource(src.index)}
                        className="group flex items-start justify-between gap-2 text-[12.5px] font-semibold leading-snug text-[#0F172A] hover:text-[#0F766E]"
                      >
                        <span className="line-clamp-2">{src.title}</span>
                        <ExternalLink className="mt-0.5 h-3 w-3 shrink-0 text-[#64748B] group-hover:text-[#0F766E]" />
                      </a>
                    ) : (
                      <div className="text-[12.5px] font-semibold leading-snug text-[#0F172A]">
                        {src.title}
                      </div>
                    )}
                    {src.snippet && (
                      <p className="mt-1 line-clamp-2 text-[12px] leading-relaxed text-[#475569]">
                        {src.snippet}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </span>
    </>
  );
}
