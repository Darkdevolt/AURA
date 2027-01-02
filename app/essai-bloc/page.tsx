"use client";
import { useState } from "react";
import MonthSimple, { type MonthSimpleProps } from "@/components/admin/MonthSimple";

export default function Essai() {
  const [t, setT] = useState("");
  let p: MonthSimpleProps | null = null;
  try { p = JSON.parse(t) as MonthSimpleProps; } catch { p = null; }
  return (
    <div className="bg-white">
      {!p && <textarea aria-label="donnees" className="input" value={t} onChange={(e) => setT(e.target.value)} />}
      {p && <div style={{ width: 375 }} className="px-4 py-4"><MonthSimple {...p} /></div>}
    </div>
  );
}
