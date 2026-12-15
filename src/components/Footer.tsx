'use client';

import React from 'react';
import { Github, KeyRound, Search, ShieldCheck } from 'lucide-react';

const REPO_URL = 'https://github.com/KARTIKEYSINGH009/aletheia';

type AboutUsProps = {
  hasFreeStack: boolean | null;
  ownKeySet: boolean;
  searchProviders: string[];
  onBackToAsk: () => void;
  onOpenKeys: () => void;
};

/*
  About Us lives in its own sidebar section. The GitHub link and
  builder credit used to sit in a footer under the composer, which
  pushed the sticky composer up at the end of a thread. Nothing
  renders below the composer now.
*/
export function AboutUs({ hasFreeStack, ownKeySet, searchProviders, onBackToAsk, onOpenKeys }: AboutUsProps) {
  return (
    <main className="mx-auto w-full max-w-[800px] flex-1 px-4 pt-16 pb-16 md:px-6 lg:pt-14">
      <section aria-label="About Aletheia">
        <div className="flex items-center gap-4 pl-12 lg:pl-0">
          <span className="micro-label shrink-0 text-[var(--text-faint)]">About Us</span>
          <span className="h-px flex-1 bg-[var(--border-strong)]" aria-hidden="true" />
          <button type="button" onClick={onBackToAsk} className="header-btn shrink-0">
            Back to Ask
          </button>
        </div>

        <h1 className="display-type mt-8 text-[30px] leading-[1.15] font-semibold tracking-[-0.02em] min-[560px]:text-[38px]">
          The AI answer engine that proves every step from live sources and admits what it cannot verify.
        </h1>
        <p className="mt-4 max-w-[64ch] text-[15.5px] leading-relaxed text-[var(--text-muted)]">
          Ask a factual question, or paste any text. Aletheia searches live sources first, answers from what she
          fetched, then checks each claim against the exact passage it cites. If a question rests on a false
          premise, she corrects that first. If the sources do not support a claim, she says so instead of
          sounding sure.
        </p>

        <div className="mt-10 grid gap-8 sm:grid-cols-3">
          <div>
            <ShieldCheck className="h-5 w-5 text-[var(--accent)]" aria-hidden="true" />
            <h2 className="mt-2 text-[15px] font-semibold text-[var(--text)]">Checked, not just cited</h2>
            <p className="mt-1.5 text-[13.5px] leading-relaxed text-[var(--text-muted)]">
              Numbers, years, names and scope are checked against the cited passage. A true quote stretched
              beyond its place, people or time is marked as a scope breach, never verified.
            </p>
          </div>
          <div>
            <Search className="h-5 w-5 text-[var(--accent)]" aria-hidden="true" />
            <h2 className="mt-2 text-[15px] font-semibold text-[var(--text)]">Live sources</h2>
            <p className="mt-1.5 text-[13.5px] leading-relaxed text-[var(--text-muted)]">
              {searchProviders.length > 0
                ? `Search currently runs through ${searchProviders.join(', ')}.`
                : 'Search runs through live web sources, with primary-source routing for academic and medical questions.'}{' '}
              Every receipt links to the exact quoted passage.
            </p>
          </div>
          <div>
            <KeyRound className="h-5 w-5 text-[var(--accent)]" aria-hidden="true" />
            <h2 className="mt-2 text-[15px] font-semibold text-[var(--text)]">Free stack, honest limits</h2>
            <p className="mt-1.5 text-[13.5px] leading-relaxed text-[var(--text-muted)]">
              {hasFreeStack
                ? 'A free provider stack is ready, so you can ask without a key. It rotates free providers with strict shared limits, and falls back to extractive answers from fetched sources when they run out.'
                : hasFreeStack === false
                  ? 'No shared free provider stack is active right now. Extractive mode answers keyless from fetched sources, and your own free key unlocks full answers.'
                  : 'Checking which providers are ready. Extractive mode always answers keyless from fetched sources.'}{' '}
              Your own key is optional, stays in your browser, and is never stored on the server. Deep mode
              needs your own key.
            </p>
            <button
              type="button"
              onClick={onOpenKeys}
              className="mt-2 inline-flex min-h-[36px] items-center text-[13.5px] font-medium text-[var(--accent)] transition-colors hover:text-[var(--accent-hover)]"
            >
              {ownKeySet ? 'Your key is set. Manage keys' : 'Add your own key'}
            </button>
          </div>
        </div>

        <div className="mt-12 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-[var(--border)] pt-6 text-[13.5px] text-[var(--text-muted)]">
          <span className="font-medium text-[var(--text)]">Built by Kartikey Singh</span>
          <a
            href={REPO_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[36px] items-center gap-1.5 font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text)]"
          >
            <Github className="h-4 w-4" aria-hidden="true" />
            GitHub
          </a>
          <span>Conversations and memory stay in your browser, deletable any time.</span>
        </div>
      </section>
    </main>
  );
}
