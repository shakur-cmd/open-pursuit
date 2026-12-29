"use client";

export function PrintButton() {
  return (
    <div className="mb-6 flex items-center justify-between rounded border border-black/10 bg-black/[.03] px-3 py-2 print:hidden">
      <p className="text-sm text-black/60">Print → “Save as PDF” produces the PDF package.</p>
      <button
        onClick={() => window.print()}
        className="rounded bg-accent px-3 py-1.5 text-sm text-white"
      >
        Print / Save as PDF
      </button>
    </div>
  );
}
