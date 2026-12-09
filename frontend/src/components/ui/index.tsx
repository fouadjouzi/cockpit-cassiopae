import { forwardRef, useEffect, type ButtonHTMLAttributes, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import clsx from "clsx";
import { AlertTriangle, Ban, CheckCircle2, CircleDashed, Clock3, Loader2, X, XCircle } from "lucide-react";
import type { Statut } from "@/lib/types";

/* ------------------------------------------------------------------ boutons */
type Variante = "primaire" | "secondaire" | "fantome" | "danger" | "accent";
const VARIANTES: Record<Variante, string> = {
  primaire: "bg-brand-600 text-white shadow-sm shadow-brand-900/20 hover:bg-brand-500 active:bg-brand-700",
  secondaire: "border border-ink-200 bg-white text-ink-800 shadow-sm hover:border-brand-300 hover:text-brand-700 dark:border-ink-700 dark:bg-ink-850 dark:text-ink-100 dark:hover:border-brand-500",
  fantome: "text-ink-600 hover:bg-ink-100 dark:text-ink-300 dark:hover:bg-ink-800",
  danger: "bg-rose-600 text-white shadow-sm hover:bg-rose-500",
  accent: "bg-accent-500 text-brand-950 shadow-sm hover:bg-accent-400",
};

export const Bouton = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & {
  variante?: Variante; taille?: "sm" | "md" | "lg"; chargement?: boolean; icone?: ReactNode;
}>(({ variante = "primaire", taille = "md", chargement, icone, className, children, disabled, ...p }, ref) => (
  <button ref={ref} disabled={disabled || chargement}
    className={clsx("inline-flex select-none items-center justify-center gap-2 whitespace-nowrap rounded-xl font-semibold transition-all disabled:cursor-not-allowed disabled:opacity-55",
      taille === "sm" ? "h-8 px-3 text-[13px]" : taille === "lg" ? "h-12 px-6 text-[15px]" : "h-10 px-4 text-sm", VARIANTES[variante], className)} {...p}>
    {chargement ? <Loader2 className="h-4 w-4 animate-spin" /> : icone}
    {children}
  </button>
));

/* ------------------------------------------------------------------ badges */
export function Badge({ ton = "neutre", children, className, point }: { ton?: "neutre" | "info" | "succes" | "alerte" | "erreur" | "marque"; children: ReactNode; className?: string; point?: boolean }) {
  const t = {
    neutre: "bg-ink-100 text-ink-600 dark:bg-ink-800 dark:text-ink-300",
    info: "bg-sky-50 text-sky-700 ring-sky-600/15 dark:bg-sky-500/10 dark:text-sky-300",
    succes: "bg-emerald-50 text-emerald-700 ring-emerald-600/15 dark:bg-emerald-500/10 dark:text-emerald-300",
    alerte: "bg-amber-50 text-amber-800 ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-300",
    erreur: "bg-rose-50 text-rose-700 ring-rose-600/15 dark:bg-rose-500/10 dark:text-rose-300",
    marque: "bg-brand-50 text-brand-700 ring-brand-600/15 dark:bg-brand-500/15 dark:text-brand-200",
  }[ton];
  return (
    <span className={clsx("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[12px] font-semibold ring-1 ring-inset ring-transparent", t, className)}>
      {point && <span className="h-1.5 w-1.5 rounded-full bg-current" />}{children}
    </span>
  );
}

const STATUTS: Record<Statut, { ton: Parameters<typeof Badge>[0]["ton"]; libelle: string; icone: any }> = {
  preparation: { ton: "neutre", libelle: "En préparation", icone: CircleDashed },
  attente_validation: { ton: "alerte", libelle: "À valider", icone: Clock3 },
  valide: { ton: "info", libelle: "Validée", icone: CheckCircle2 },
  en_cours: { ton: "marque", libelle: "En cours", icone: Loader2 },
  termine: { ton: "succes", libelle: "Terminée", icone: CheckCircle2 },
  termine_alerte: { ton: "alerte", libelle: "Écarts à vérifier", icone: AlertTriangle },
  echec: { ton: "erreur", libelle: "Échec", icone: XCircle },
  annule: { ton: "neutre", libelle: "Annulée", icone: Ban },
};
export function StatutBadge({ statut }: { statut: Statut }) {
  const s = STATUTS[statut] || STATUTS.preparation;
  const I = s.icone;
  return <Badge ton={s.ton}><I className={clsx("h-3.5 w-3.5", statut === "en_cours" && "animate-spin")} />{s.libelle}</Badge>;
}
export const tonStatut = (s: Statut) => STATUTS[s]?.ton || "neutre";

/* ------------------------------------------------------------------ mise en page */
export function Carte({ children, className, titre, action, sousTitre, pad = true }: { children: ReactNode; className?: string; titre?: ReactNode; action?: ReactNode; sousTitre?: ReactNode; pad?: boolean }) {
  return (
    <section className={clsx("card", className)}>
      {(titre || action) && (
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-100 px-5 py-3.5 dark:border-ink-800 sm:px-6">
          <div><h3 className="text-[15px] font-semibold">{titre}</h3>{sousTitre && <p className="mt-0.5 text-[13px] text-ink-500">{sousTitre}</p>}</div>
          {action}
        </header>
      )}
      <div className={clsx(pad && "card-pad")}>{children}</div>
    </section>
  );
}

export function EnTete({ titre, sousTitre, action, retour, icone }: { titre: ReactNode; sousTitre?: ReactNode; action?: ReactNode; retour?: ReactNode; icone?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {retour}
        <div className="flex items-center gap-3">
          {icone && <div className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-brand-500 to-brand-700 text-white shadow-lift">{icone}</div>}
          <div className="min-w-0">
            <h1 className="truncate text-[24px] font-semibold tracking-tight">{titre}</h1>
            {sousTitre && <p className="mt-0.5 text-[14px] text-ink-500 dark:text-ink-400">{sousTitre}</p>}
          </div>
        </div>
      </div>
      {action && <div className="flex max-w-full min-w-0 flex-wrap items-center gap-2.5">{action}</div>}
    </header>
  );
}

export function Kpi({ libelle, valeur, detail, icone, ton = "marque", tendance }: { libelle: string; valeur: ReactNode; detail?: ReactNode; icone?: ReactNode; ton?: "marque" | "succes" | "alerte" | "erreur" | "accent"; tendance?: ReactNode }) {
  const fond = { marque: "from-brand-500 to-brand-700", succes: "from-emerald-500 to-emerald-700", alerte: "from-amber-400 to-amber-600", erreur: "from-rose-500 to-rose-700", accent: "from-accent-400 to-accent-600" }[ton];
  return (
    <div className="card group relative overflow-hidden p-5 transition hover:-translate-y-0.5 hover:shadow-lift">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[13px] font-medium text-ink-500 dark:text-ink-400">{libelle}</div>
          <div className={clsx("tnum mt-1.5 truncate font-semibold tracking-tight", typeof valeur === "string" && valeur.length > 9 ? "text-[21px]" : "text-[26px]")} title={typeof valeur === "string" ? valeur : undefined}>{valeur}</div>
          {detail && <div className="mt-1 text-[12.5px] text-ink-500 dark:text-ink-400">{detail}</div>}
        </div>
        {icone && <div className={clsx("grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br text-white shadow-md", fond)}>{icone}</div>}
      </div>
      {tendance && <div className="-mx-1 mt-3 h-10">{tendance}</div>}
      <div className={clsx("pointer-events-none absolute -bottom-10 -right-10 h-28 w-28 rounded-full bg-gradient-to-br opacity-[.07] blur-xl transition group-hover:opacity-[.14]", fond)} />
    </div>
  );
}

export function Segments<T extends string>({ valeur, options, onChange, className }: { valeur: T; options: { v: T; l: ReactNode; n?: number }[]; onChange: (v: T) => void; className?: string }) {
  return (
    <div className={clsx("inline-flex max-w-full overflow-x-auto rounded-xl border border-ink-200 bg-ink-100/70 p-1 [scrollbar-width:none] dark:border-ink-800 dark:bg-ink-900", className)}>
      {options.map((o) => (
        <button key={o.v} type="button" onClick={() => onChange(o.v)}
          className={clsx("relative shrink-0 whitespace-nowrap rounded-lg px-3 py-1.5 text-[13px] font-semibold transition", valeur === o.v ? "text-ink-900 dark:text-white" : "text-ink-500 hover:text-ink-800 dark:hover:text-ink-200")}>
          {valeur === o.v && <motion.span layoutId={`seg-${options.map((x) => x.v).join("")}`} className="absolute inset-0 rounded-lg bg-white shadow-sm dark:bg-ink-700" transition={{ type: "spring", stiffness: 500, damping: 38 }} />}
          <span className="relative flex items-center gap-1.5">{o.l}{o.n !== undefined && <span className="tnum rounded-md bg-ink-200/70 px-1.5 text-[11px] dark:bg-ink-600">{o.n}</span>}</span>
        </button>
      ))}
    </div>
  );
}

export function Fenetre({ ouverte, onClose, titre, children, pied, large }: { ouverte: boolean; onClose: () => void; titre: ReactNode; children: ReactNode; pied?: ReactNode; large?: boolean }) {
  useEffect(() => {
    if (!ouverte) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [ouverte, onClose]);
  return (
    <AnimatePresence>
      {ouverte && (
        <motion.div className="fixed inset-0 z-[80] grid place-items-center bg-ink-950/50 p-4 backdrop-blur-sm" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={onClose}>
          <motion.div role="dialog" aria-modal="true" onMouseDown={(e) => e.stopPropagation()}
            initial={{ opacity: 0, y: 18, scale: .97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 10, scale: .98 }} transition={{ type: "spring", stiffness: 420, damping: 34 }}
            className={clsx("card max-h-[90vh] w-full overflow-hidden shadow-2xl", large ? "max-w-3xl" : "max-w-lg")}>
            <div className="flex items-center justify-between border-b border-ink-100 px-6 py-4 dark:border-ink-800">
              <h2 className="text-[17px] font-semibold">{titre}</h2>
              <button onClick={onClose} className="rounded-lg p-1.5 text-ink-400 hover:bg-ink-100 hover:text-ink-700 dark:hover:bg-ink-800" aria-label="Fermer"><X className="h-4 w-4" /></button>
            </div>
            <div className="max-h-[65vh] overflow-y-auto px-6 py-5">{children}</div>
            {pied && <div className="flex flex-wrap justify-end gap-2.5 border-t border-ink-100 bg-ink-50/60 px-6 py-4 dark:border-ink-800 dark:bg-ink-900/60">{pied}</div>}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function Vide({ icone, titre, texte, action }: { icone?: ReactNode; titre: string; texte?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      {icone && <div className="mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-brand-50 text-brand-600 dark:bg-brand-500/10 dark:text-brand-300">{icone}</div>}
      <div className="text-[15px] font-semibold">{titre}</div>
      {texte && <div className="mt-1 max-w-md text-[13.5px] text-ink-500">{texte}</div>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function Squelette({ className }: { className?: string }) {
  return <div className={clsx("relative overflow-hidden rounded-xl bg-ink-100 dark:bg-ink-800", className)}><div className="absolute inset-0 -translate-x-full animate-shimmer bg-gradient-to-r from-transparent via-white/50 to-transparent dark:via-white/5" /></div>;
}

export function Champ({ libelle, aide, children, className }: { libelle: string; aide?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={clsx("block", className)}>
      <span className="mb-1.5 block text-[13px] font-semibold text-ink-700 dark:text-ink-300">{libelle}</span>
      {children}
      {aide && <span className="mt-1.5 block text-[12.5px] text-ink-500">{aide}</span>}
    </label>
  );
}

export function Barre({ pct, ton = "marque" }: { pct: number; ton?: "marque" | "succes" | "alerte" | "erreur" }) {
  const c = { marque: "from-brand-500 to-sky-400", succes: "from-emerald-500 to-emerald-400", alerte: "from-amber-500 to-amber-400", erreur: "from-rose-600 to-rose-400" }[ton];
  return (
    <div className="h-2 overflow-hidden rounded-full bg-ink-100 dark:bg-ink-800">
      <motion.div className={clsx("relative h-full rounded-full bg-gradient-to-r", c)} initial={false} animate={{ width: `${Math.max(2, Math.min(100, pct))}%` }} transition={{ duration: .6, ease: "easeOut" }}>
        {ton === "marque" && pct < 100 && <div className="absolute inset-0 -translate-x-full animate-shimmer bg-gradient-to-r from-transparent via-white/40 to-transparent" />}
      </motion.div>
    </div>
  );
}

export function Alerte({ ton = "info", titre, children, icone }: { ton?: "info" | "alerte" | "erreur" | "succes"; titre?: ReactNode; children?: ReactNode; icone?: ReactNode }) {
  const c = {
    info: "border-sky-200 bg-sky-50/70 text-sky-900 dark:border-sky-500/20 dark:bg-sky-500/5 dark:text-sky-100",
    alerte: "border-amber-200 bg-amber-50/80 text-amber-900 dark:border-amber-500/25 dark:bg-amber-500/5 dark:text-amber-100",
    erreur: "border-rose-200 bg-rose-50/80 text-rose-900 dark:border-rose-500/25 dark:bg-rose-500/5 dark:text-rose-100",
    succes: "border-emerald-200 bg-emerald-50/80 text-emerald-900 dark:border-emerald-500/25 dark:bg-emerald-500/5 dark:text-emerald-100",
  }[ton];
  const I = { info: CheckCircle2, alerte: AlertTriangle, erreur: XCircle, succes: CheckCircle2 }[ton];
  return (
    <div className={clsx("flex gap-3 rounded-2xl border px-4 py-3.5 text-[13.5px]", c)}>
      <div className="mt-0.5 shrink-0">{icone || <I className="h-[18px] w-[18px]" />}</div>
      <div className="min-w-0">{titre && <div className="font-semibold">{titre}</div>}{children && <div className={clsx(titre && "mt-0.5", "opacity-90")}>{children}</div>}</div>
    </div>
  );
}

export function Interrupteur({ actif, onChange, disabled, libelle }: { actif: boolean; onChange: (v: boolean) => void; disabled?: boolean; libelle?: string }) {
  return (
    <button type="button" role="switch" aria-checked={actif} aria-label={libelle} disabled={disabled} onClick={() => onChange(!actif)}
      className={clsx("relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition disabled:opacity-50", actif ? "bg-emerald-500" : "bg-ink-300 dark:bg-ink-700")}>
      <motion.span layout transition={{ type: "spring", stiffness: 600, damping: 35 }} className={clsx("h-5 w-5 rounded-full bg-white shadow", actif ? "ml-[22px]" : "ml-0.5")} />
    </button>
  );
}
