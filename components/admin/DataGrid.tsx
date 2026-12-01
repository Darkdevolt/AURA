"use client";

import { useMemo, useState, useTransition } from "react";
import { deleteRow, duplicateRow, insertRow, saveCell } from "@/app/admin/grid-actions";
import { GRID_TABLES, type GridCol } from "@/lib/grid";

type Row = Record<string, unknown> & { id: string };

const nf = (n: number) => Math.round(n).toLocaleString("fr-FR").replace(/ | /g, " ");

/** Valeur affichée dans un champ de saisie */
function toInput(col: GridCol, v: unknown): string {
  if (v === null || v === undefined) return "";
  if (col.type === "time") return String(v).slice(0, 5);
  if (col.type === "datetime") return String(v).slice(0, 16);
  return String(v);
}

function Cell({ col, value, onSave, disabled }: { col: GridCol; value: unknown; onSave: (v: unknown) => void; disabled?: boolean }) {
  const [draft, setDraft] = useState(toInput(col, value));
  const [synced, setSynced] = useState(toInput(col, value));
  // Valeur changée côté serveur (annulation, recalcul) : on resynchronise le champ
  if (toInput(col, value) !== synced) {
    setSynced(toInput(col, value));
    setDraft(toInput(col, value));
  }
  const base = "w-full min-w-0 bg-transparent px-2 py-2 text-[13px] outline-none focus:bg-amber-50 focus:shadow-[inset_0_-2px_0_var(--color-gold)] disabled:text-neutral-400";
  const commit = (v: string | boolean) => {
    if (typeof v === "boolean") return onSave(v);
    if (v !== toInput(col, value)) onSave(v);
  };
  if (col.type === "bool")
    return <input type="checkbox" checked={Boolean(value)} disabled={disabled} onChange={(e) => commit(e.target.checked)} className="mx-auto block h-5 w-5" aria-label={col.label} />;
  if (col.type === "select")
    return (
      <select value={draft} disabled={disabled} aria-label={col.label} className={`${base} appearance-none`}
        onChange={(e) => { setDraft(e.target.value); commit(e.target.value); }}>
        <option value="">—</option>
        {Object.entries(col.options ?? {}).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
      </select>
    );
  const type = col.type === "date" ? "date" : col.type === "time" ? "time" : col.type === "datetime" ? "datetime-local" : "text";
  return (
    <input type={type} value={draft} disabled={disabled} aria-label={col.label}
      inputMode={col.type === "int" ? "numeric" : col.type === "numeric" ? "decimal" : undefined}
      className={`${base} ${col.type === "int" || col.type === "numeric" ? "text-right tabular-nums" : ""}`}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => commit(draft)}
      onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); if (e.key === "Escape") setDraft(toInput(col, value)); }} />
  );
}

export default function DataGrid({ tableName, initialRows, vehicleId, today }: { tableName: string; initialRows: Row[]; vehicleId: string | null; today: string }) {
  const def = GRID_TABLES[tableName];
  const [rows, setRows] = useState<Row[]>(initialRows);
  const [q, setQ] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const [draft, setDraft] = useState<Record<string, unknown> | null>(null);
  const [dirty, setDirty] = useState<Set<string>>(new Set());

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return rows;
    return rows.filter((r) => def.cols.some((c) => {
      const v = r[c.key];
      const txt = c.type === "select" && v ? `${v} ${c.options?.[String(v)] ?? ""}` : String(v ?? "");
      return txt.toLowerCase().includes(s);
    }));
  }, [rows, q, def.cols]);

  const flash = (ok: boolean, text: string) => {
    setMsg({ ok, text });
    if (ok) setTimeout(() => setMsg(null), 2500);
  };

  const save = (row: Row, col: GridCol, v: unknown) =>
    start(async () => {
      setDirty((d) => new Set(d).add(`${row.id}:${col.key}`));
      const r = await saveCell(def.table, row.id, col.key, v);
      setDirty((d) => { const n = new Set(d); n.delete(`${row.id}:${col.key}`); return n; });
      if (!r.ok) return flash(false, r.error);
      setRows((all) => all.map((x) => (x.id === row.id ? (r.row as Row) : x)));
      flash(true, "Enregistré");
    });

  const add = () =>
    start(async () => {
      const r = await insertRow(def.table, draft ?? {}, vehicleId, today);
      if (!r.ok) return flash(false, r.error);
      setRows((all) => [r.row as Row, ...all]);
      setDraft(null);
      flash(true, "Ligne ajoutée");
    });

  const dup = (row: Row) =>
    start(async () => {
      const r = await duplicateRow(def.table, row.id);
      if (!r.ok) return flash(false, r.error);
      setRows((all) => { const i = all.findIndex((x) => x.id === row.id); const n = [...all]; n.splice(i + 1, 0, r.row as Row); return n; });
      flash(true, "Ligne dupliquée");
    });

  const del = (row: Row) => {
    if (!confirm("Supprimer cette ligne ? (vous pourrez l'annuler dans l'historique)")) return;
    start(async () => {
      const r = await deleteRow(def.table, row.id);
      if (!r.ok) return flash(false, r.error);
      setRows((all) => all.filter((x) => x.id !== row.id));
      flash(true, "Ligne supprimée");
    });
  };

  const sums = def.cols.map((c) => (c.sum ? shown.reduce((t, r) => t + (Number(r[c.key]) || 0), 0) : null));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Rechercher…" className="input min-h-11 max-w-xs flex-1 py-2" aria-label="Rechercher dans le tableau" />
        <button type="button" className="btn-primary min-h-11 px-4 text-[12px]" onClick={() => setDraft(draft ? null : {})}>
          {draft ? "Annuler l'ajout" : "+ Ajouter"}
        </button>
        <span className="text-[12px] text-neutral-500">{shown.length} ligne{shown.length > 1 ? "s" : ""}{pending ? " · enregistrement…" : ""}</span>
      </div>
      {msg && <p role="status" className={msg.ok ? "text-[13px] font-semibold text-emerald-700" : "alert-error"}>{msg.text}</p>}

      <div className="-mx-4 overflow-x-auto border-y border-line px-4 sm:mx-0 sm:border sm:px-0">
        <table className="w-max min-w-full border-collapse text-[13px]">
          <thead>
            <tr className="border-b border-ink bg-white text-left text-[10px] uppercase tracking-[0.05em] text-neutral-500">
              {def.cols.map((c, i) => (
                <th key={c.key} style={{ minWidth: `${c.w ?? 7}rem` }} className={`px-2 py-2 ${i === 0 ? "sticky left-0 z-[1] bg-white" : ""}`}>{c.label}</th>
              ))}
              <th className="px-2 py-2 text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {draft && (
              <tr className="border-b border-gold bg-amber-50/60">
                {def.cols.map((c, i) => (
                  <td key={c.key} className={`border-r border-line p-0 ${i === 0 ? "sticky left-0 z-[1] bg-amber-50" : ""}`}>
                    <Cell col={c} value={draft[c.key] ?? (c.type === "date" ? today : "")} onSave={(v) => setDraft((d) => ({ ...(d ?? {}), [c.key]: v }))} />
                  </td>
                ))}
                <td className="px-2 py-1 text-right">
                  <button type="button" onClick={add} disabled={pending} className="btn-gold min-h-9 px-3 text-[11px]">Enregistrer</button>
                </td>
              </tr>
            )}
            {shown.map((r) => (
              <tr key={r.id} className="border-b border-line hover:bg-neutral-50">
                {def.cols.map((c, i) => (
                  <td key={c.key} className={`border-r border-line p-0 ${i === 0 ? "sticky left-0 z-[1] bg-white" : ""} ${dirty.has(`${r.id}:${c.key}`) ? "opacity-60" : ""}`}>
                    <Cell col={c} value={r[c.key]} onSave={(v) => save(r, c, v)} disabled={c.readOnly} />
                  </td>
                ))}
                <td className="whitespace-nowrap px-1 text-right">
                  {def.table !== "luxus_days" && (
                    <button type="button" onClick={() => dup(r)} className="h-9 px-2 text-[11px] font-semibold uppercase text-neutral-500 hover:text-ink" title="Dupliquer">Dupliquer</button>
                  )}
                  <button type="button" onClick={() => del(r)} className="h-9 px-2 text-[16px] text-neutral-400 hover:text-rose-700" aria-label="Supprimer" title="Supprimer">×</button>
                </td>
              </tr>
            ))}
            {sums.some((s) => s !== null) && shown.length > 0 && (
              <tr className="border-t-2 border-ink font-bold tabular-nums">
                {sums.map((s, i) => (
                  <td key={def.cols[i].key} className={`px-2 py-2 ${s !== null ? "text-right" : ""} ${i === 0 ? "sticky left-0 z-[1] bg-white" : ""}`}>
                    {i === 0 ? "Total" : s !== null ? nf(s) : ""}
                  </td>
                ))}
                <td />
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {shown.length === 0 && !draft && <p className="text-[13px] text-neutral-500">Aucune ligne{q ? " pour cette recherche" : ""}.</p>}
    </div>
  );
}
