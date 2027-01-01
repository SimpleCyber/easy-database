"use client";

import React, { useState } from "react";
import { Check, Copy } from "lucide-react";

export interface CodeBlockProps {
  code: string;
  title?: string;
  language?: string;
  className?: string;
  maxHeightClass?: string;
}

export function CodeBlock({
  code,
  title,
  language,
  className = "",
  maxHeightClass = "max-h-96",
}: CodeBlockProps) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard) {
        await navigator.clipboard.writeText(code);
        setCopied(true);
        setTimeout(() => setCopied(false), 1800);
      }
    } catch {
      // Ignore clipboard failures in restricted environments
    }
  }

  return (
    <div
      className={`overflow-hidden rounded-2xl border border-slate-200 bg-slate-950 dark:border-zinc-800 ${className}`}
    >
      <div className="flex items-center justify-between gap-2 border-b border-slate-800 bg-slate-900 px-3.5 py-2">
        <div className="flex min-w-0 items-center gap-2">
          {title ? (
            <span className="truncate text-xs font-medium text-slate-200">
              {title}
            </span>
          ) : null}
          {language ? (
            <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] uppercase text-slate-400">
              {language}
            </span>
          ) : null}
        </div>
        <button
          type="button"
          onClick={handleCopy}
          aria-label={copied ? "Copied code" : "Copy code"}
          className="inline-flex min-h-[32px] shrink-0 items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-700"
        >
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
              <span className="text-emerald-300">Copied</span>
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      <div className={`overflow-auto p-3.5 ${maxHeightClass}`}>
        <pre className="font-mono text-xs leading-relaxed text-slate-100 whitespace-pre">
          <code>{code}</code>
        </pre>
      </div>
    </div>
  );
}
