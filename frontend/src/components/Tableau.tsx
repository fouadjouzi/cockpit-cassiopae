import { useMemo, useState, type ReactNode } from "react";
import clsx from "clsx";
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Search } from "lucide-react";
import { nombre } from "@/lib/format";

export interface Colonne<T> {
  cle: string;
  titre: ReactNode;
  rendu?: (l: T) => ReactNode;
  valeur?: (l: T) => string | number | null | undefined;
  num?: boolean;
  classe?: string;
}

/* Tableau générique : recherche, tri, pagination, sélection (cases à cocher) facultative. */
export function Tableau<T extends Record<string, any>>({
  lignes, colonnes, cleLigne, recherche = true, parPage = 50, selection, onSelection, desactivee, filtres, vide = "Aucune ligne.",
  hauteur = "max-h-[560px]", onLigne, classeLigne,
}: {
  lignes: T[]; colonnes: Colonne<T>[]; cleLigne: (l: T) => string | number; recherche?: boolean; parPage?: number;
  selection?: Set<string | number>; onSelection?: (s: Set<string | number>) => void; desactivee?: (l: T) => boolean;
  filtres?: ReactNode; vide?: ReactNode; hauteur?: string; onLigne?: (l: T) => void; classeLigne?: (l: T) => string;
}) {
  const [q, setQ] = useState("");
  const [tri, setTri] = useState<{ cle: string; sens: 1 | -1 } | null>(null);
  const [page, setPage] = useState(0);

  const val = (l: T, c: Colonne<T>) => (c.valeur ? c.valeur(l) : l[c.cle]);
  const filtrees = useMemo(() => {
    const s = q.trim().toLowerCase();
    let r = s ? lignes.filter((l) => colonnes.some((c) => String(val(l, c) ?? "").toLowerCase().includes(s))) : lignes;
    if (tri) {
      const c = colonnes.find((x) => x.cle === tri.cle)!;
      r = [...r].sort((a, b) => {
        const x = val(a, c), y = val(b, c);
        if (x == null) return 1;
        if (y == null) return -1;
        return (x > y ? 1 : x < y ? -1 : 0) * tri.sens;
      });
    }
    return r;
  }, [lignes, q, tri, colonnes]);
  const pages = Math.max(1, Math.ceil(filtrees.length / parPage));
  const p = Math.min(page, pages - 1);
  const visibles = filtrees.slice(p * parPage, (p + 1) * parPage);
  const selectionnables = lignes.filter((l) => !desactivee?.(l));
  const tout = selection && selectionnables.length > 0 && selectionnables.every((l) => selection.has(cleLigne(l)));

  const basculer = (k: string | number) => {
    if (!selection || !onSelection) return;
    const s = new Set(selection);
    s.has(k) ? s.delete(k) : s.add(k);
    onSelection(s);
  };

  return (
    <div>
      {(recherche || filtres) && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">{filtres}</div>
          {recherche && (
            <div className="relative w-full sm:w-72">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
              <input className="input h-9 pl-9" placeholder="Rechercher…" value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} />
            </div>
          )}
        </div>
      )}
      <div className={clsx("overflow-auto rounded-xl border border-ink-200/80 dark:border-ink-800", hauteur)}>
        <table className="table-base">
          <thead>
            <tr>
              {selection && (
                <th className="w-10">
                  <input type="checkbox" className="h-4 w-4 accent-brand-600" checked={!!tout} aria-label="Tout sélectionner"
                    onChange={() => onSelection?.(tout ? new Set() : new Set(selectionnables.map(cleLigne)))} />
                </th>
              )}
              {colonnes.map((c) => (
                <th key={c.cle} className={clsx("cursor-pointer select-none hover:text-ink-800 dark:hover:text-ink-200", c.num && "text-right")}
                  onClick={() => setTri((t) => (t?.cle === c.cle ? { cle: c.cle, sens: (t.sens * -1) as 1 | -1 } : { cle: c.cle, sens: 1 }))}>
                  <span className="inline-flex items-center gap-1">{c.titre}
                    {tri?.cle === c.cle && (tri.sens > 0 ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />)}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visibles.map((l) => {
              const k = cleLigne(l);
              const off = selection && !selection.has(k);
              return (
                <tr key={k} onClick={onLigne ? () => onLigne(l) : undefined}
                  className={clsx(onLigne && "cursor-pointer", off && "opacity-45", classeLigne?.(l))}>
                  {selection && (
                    <td onClick={(e) => e.stopPropagation()}>
                      <input type="checkbox" className="h-4 w-4 accent-brand-600" checked={selection.has(k)} disabled={desactivee?.(l)} onChange={() => basculer(k)} aria-label="Inclure" />
                    </td>
                  )}
                  {colonnes.map((c) => (
                    <td key={c.cle} className={clsx(c.num && "tnum text-right", c.classe)}>{c.rendu ? c.rendu(l) : (l[c.cle] ?? "")}</td>
                  ))}
                </tr>
              );
            })}
            {!visibles.length && (
              <tr><td colSpan={colonnes.length + (selection ? 1 : 0)} className="py-10 text-center text-ink-500">{vide}</td></tr>
            )}
          </tbody>
        </table>
      </div>
      {filtrees.length > parPage && (
        <div className="mt-3 flex items-center justify-between text-[13px] text-ink-500">
          <span className="tnum">{nombre(p * parPage + 1)}–{nombre(Math.min(filtrees.length, (p + 1) * parPage))} sur {nombre(filtrees.length)}</span>
          <div className="flex items-center gap-1">
            <button className="rounded-lg p-1.5 hover:bg-ink-100 disabled:opacity-40 dark:hover:bg-ink-800" disabled={p === 0} onClick={() => setPage(p - 1)} aria-label="Page précédente"><ChevronLeft className="h-4 w-4" /></button>
            <span className="tnum px-2">{p + 1} / {pages}</span>
            <button className="rounded-lg p-1.5 hover:bg-ink-100 disabled:opacity-40 dark:hover:bg-ink-800" disabled={p >= pages - 1} onClick={() => setPage(p + 1)} aria-label="Page suivante"><ChevronRight className="h-4 w-4" /></button>
          </div>
        </div>
      )}
    </div>
  );
}
