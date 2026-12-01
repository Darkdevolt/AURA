"use client";

import { useState, useTransition } from "react";
import { undoAudit } from "@/app/admin/grid-actions";

export default function UndoButton({ id, label }: { id: number; label: string }) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState("");
  return (
    <span className="inline-flex flex-col items-end">
      <button type="button" disabled={pending}
        onClick={() => { if (confirm(`Annuler : ${label} ?`)) start(async () => { const r = await undoAudit(id); setErr(r.ok ? "" : r.error); }); }}
        className="min-h-9 border border-line px-3 text-[11px] font-semibold uppercase tracking-[0.04em] hover:border-ink disabled:opacity-50">
        {pending ? "…" : "Annuler"}
      </button>
      {err && <span className="mt-1 max-w-[12rem] text-right text-[11px] text-rose-700">{err}</span>}
    </span>
  );
}
