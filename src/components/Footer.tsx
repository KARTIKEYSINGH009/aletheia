'use client';

import React from 'react';
import { Github } from 'lucide-react';

const REPO_URL = 'https://github.com/KARTIKEYSINGH009/aletheia';

/*
  Quiet footer only. Her name lives in the sidebar wordmark and under
  the fox; model/key status lives on the composer label. Repeating
  either here was the duplicate clutter.
*/
export function Footer() {
  return (
    <footer>
      <div className="mx-auto flex w-full max-w-[800px] flex-wrap items-center gap-x-4 gap-y-1 px-4 py-6 text-[12.5px] text-[var(--text-faint)] md:px-6">
        <span className="ml-auto inline-flex items-center gap-4">
          <a
            href={REPO_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[36px] items-center gap-1.5 font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text)]"
          >
            <Github className="h-3.5 w-3.5" aria-hidden="true" />
            GitHub
          </a>
          <span>Built by Kartikey Singh</span>
        </span>
      </div>
    </footer>
  );
}
