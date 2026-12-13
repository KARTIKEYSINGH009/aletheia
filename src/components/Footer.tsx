'use client';

import React from 'react';
import { Github, KeyRound } from 'lucide-react';

const REPO_URL = 'https://github.com/KARTIKEYSINGH009/aletheia';

export function Footer() {
  return (
    <footer className="border-t border-[var(--border)]">
      <div className="mx-auto flex w-full max-w-[760px] flex-col gap-4 px-4 py-8 sm:flex-row sm:items-start sm:justify-between sm:gap-6 lg:px-8">
        <div className="max-w-[420px]">
          <p className="font-display text-[18px] font-semibold tracking-[-0.01em] text-[var(--text)]">
            Aletheia
          </p>
          <p className="mt-1.5 text-[13px] leading-[1.65] text-[var(--text-muted)]">
            Aletheia is an AI answer engine. Every claim is traced to its
            source, so you can check the answer instead of taking it on trust.
          </p>
          <p className="mt-2.5 inline-flex items-start gap-1.5 text-[13px] leading-[1.65] text-[var(--text-muted)]">
            <KeyRound className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
            <span>
              Runs on your own API keys. No keys are stored on the server.
            </span>
          </p>
        </div>

        <div className="shrink-0">
          <a
            href={REPO_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-[3px] border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-[12.5px] font-medium text-[var(--text-soft)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
          >
            <Github className="h-3.5 w-3.5" />
            <span>View on GitHub</span>
          </a>
          <p className="mt-2.5 text-[12px] text-[var(--text-faint)]">
            Built by Kartikey Singh
          </p>
        </div>
      </div>
    </footer>
  );
}
