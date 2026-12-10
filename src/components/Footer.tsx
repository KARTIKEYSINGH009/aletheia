'use client';

import React from 'react';
import { Github, KeyRound } from 'lucide-react';

const REPO_URL = 'https://github.com/KARTIKEYSINGH009/aletheia';

export function Footer() {
  return (
    <footer className="border-t border-[#E2E8F0] bg-[#F8FAFC]">
      <div className="mx-auto flex w-full max-w-[780px] flex-col gap-3 px-4 py-6 sm:flex-row sm:items-start sm:justify-between sm:gap-6 lg:px-8">
        <div className="max-w-[420px]">
          <p className="text-[13px] font-semibold tracking-tight text-[#0F172A]">
            About Aletheia
          </p>
          <p className="mt-1 text-[12.5px] leading-relaxed text-[#475569]">
            Aletheia is an AI answer engine. Every claim is traced to its
            source, so you can check the answer instead of taking it on trust.
          </p>
          <p className="mt-2 inline-flex items-start gap-1.5 text-[12.5px] leading-relaxed text-[#475569]">
            <KeyRound className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#0F766E]" />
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
            className="inline-flex items-center gap-1.5 rounded-[5px] border border-[#E2E8F0] bg-[#FFFFFF] px-3 py-1.5 text-[12.5px] font-medium text-[#334155] transition-colors hover:border-[#0F766E] hover:text-[#0F766E]"
          >
            <Github className="h-3.5 w-3.5" />
            <span>View on GitHub</span>
          </a>
          <p className="mt-2 text-[11.5px] text-[#64748B]">
            Built by Kartikey Singh
          </p>
        </div>
      </div>
    </footer>
  );
}
