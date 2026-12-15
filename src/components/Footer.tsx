'use client';

import React from 'react';
import { Github } from 'lucide-react';

const REPO_URL = 'https://github.com/KARTIKEYSINGH009/aletheia';

export function Footer({ hasSharedGroqKey = null, hasFreeStack = null, ownKeySet = false }: { hasSharedGroqKey?: boolean | null; hasFreeStack?: boolean | null; ownKeySet?: boolean }) {
  return (
    <footer className="border-t border-[var(--border-strong)]">
      <div className="mx-auto flex w-full max-w-[1360px] flex-col gap-4 px-4 py-5 sm:flex-row sm:items-start sm:justify-between sm:gap-6 md:px-6">
        <div className="max-w-[520px]">
          <p className="micro-label text-[var(--text)]">Aletheia · follow the trail</p>
          <p className="mt-2 text-[13.5px] leading-[1.65] text-[var(--text-muted)]">
            The AI answer engine that proves every step from live sources and
            admits what it cannot verify.
          </p>
          <p className="mt-2 font-mono text-[11.5px] leading-relaxed text-[var(--text-faint)]">
            {ownKeySet
              ? 'Using your own key, stored only in this browser. Extractive mode is ready keyless.'
              : hasFreeStack
                ? 'Ready by default on a capped free provider stack. Your own key is optional and is never stored on the server.'
                : hasFreeStack === null
                  ? 'Checking free provider stack availability. Extractive mode is ready keyless, and your own key is optional.'
                  : 'No server free provider stack is active. Extractive mode is ready keyless, and your own free key is optional.'}
          </p>
        </div>

        <div className="shrink-0 sm:text-right">
          <a
            href={REPO_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[36px] items-center gap-1.5 border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-[12.5px] font-medium text-[var(--text-soft)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)] active:bg-[var(--surface-subtle)]"
          >
            <Github className="h-3.5 w-3.5" aria-hidden="true" />
            <span>View on GitHub</span>
          </a>
          <p className="mt-2.5 font-mono text-[11.5px] text-[var(--text-faint)]">
            Built by Kartikey Singh
          </p>
        </div>
      </div>
    </footer>
  );
}
