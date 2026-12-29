"use client";

import { useState } from "react";

export function CopyMarkdownButton({ markdown }: { markdown: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      onClick={async () => {
        await navigator.clipboard.writeText(markdown);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }}
      className="rounded border border-black/20 px-2 py-0.5 text-xs hover:bg-black/5"
    >
      {copied ? "Copied ✓" : "Copy as Markdown"}
    </button>
  );
}
