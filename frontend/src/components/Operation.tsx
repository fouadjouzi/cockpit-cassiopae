import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import clsx from "clsx";
import {
  AlertTriangle, ArrowLeft, Ban, CalendarClock, Check, ChevronDown, Download, FileSpreadsheet, FileText, Loader2, Minus, Terminal, User, X,
} from "lucide-react";
import { api, lienFichier, post, telecharger } from "@/lib/api";
import { dateHeure, duree, relatif } from "@/lib/format";
import type { Etape, Operation, Statut } from "@/lib/types";
import { useSession } from "@/lib/session";
import { Badge, Bouton, Carte, Fenetre, StatutBadge, Vide } from "./ui";
import { useToast } from "./ui/toast";
import { Tableau, type Colonne } from "./Tableau";

const ACTIFS: Statut[] = ["en_cours", "valide", "preparation"];

export function useOperation(id?: string) {
  return useQuery({
    queryKey: ["operation", id],
    queryFn: () => api<Operation>(`/api/operations/${id}`),
    enabled: !!id,
    refetchInterval: (q) => (q.state.data && ACTIFS.includes(q.state.data.statut) ? 1000 : false),
  });
}

export function useOperations(module: string) {
  return useQuery({
    queryKey: ["operations", module],
    queryFn: () => api<Operation[]>(`/api/operations?module=${module}`),
    refetchInterval: (q) => (q.state.data?.some((o) => o.statut === "en_cours") ? 2500 : 15000),
  });
}

export function useDonnees<T = any>(id: string | undefined, nom: string, active = true, rafraichir?: unknown) {
  return useQuery({ queryKey: ["donnees", id, nom, rafraichir], queryFn: () => api<T>(`/api/operations/${id}/donnees/${nom}`), enabled: !!id && active });
}

/* ------------------------------------------------------------------ chronologie des étapes */
const ICONE_ETAPE: Record<Etape["statut"], ReactNode> = {
  attente: <span className="h-2 w-2 rounded-full bg-ink-300 dark:bg-ink-600" />,
  en_cours: <Loader2 className="h-4 w-4 animate-spin" />,
  ok: <Check className="h-4 w-4" strokeWidth={3} />,
  alerte: <AlertTriangle className="h-4 w-4" />,
  erreur: <X className="h-4 w-4" strokeWidth={3} />,
  ignore: <Minus className="h-4 w-4" />,
};
const COULEUR_ETAPE: Record<Etape["statut"], string> = {
  attente: "border-ink-200 bg-white text-ink-400 dark:border-ink-700 dark:bg-ink-900",
  en_cours: "border-brand-500 bg-brand-500 text-white shadow-[0_0_0_6px_rgba(22,118,181,.15)]",
  ok: "border-emerald-500 bg-emerald-500 text-white",
  alerte: "border-amber-500 bg-amber-500 text-white",
  erreur: "border-rose-500 bg-rose-500 text-white",
  ignore: "border-ink-300 bg-ink-100 text-ink-400 dark:border-ink-700 dark:bg-ink-800",
};

export function Chronologie({ etapes }: { etapes: Etape[] }) {
  const faites = etapes.filter((e) => ["ok", "alerte", "ignore"].includes(e.statut)).length;
  const pct = etapes.length > 1 ? (faites / (etapes.length - 1)) * 100 : 0;
  return (
    <div className="relative">
      <div className="absolute left-[18px] right-[18px] top-[17px] hidden h-[3px] rounded-full bg-ink-100 dark:bg-ink-800 md:block">
        <motion.div className="h-full rounded-full bg-gradient-to-r from-emerald-500 via-brand-500 to-sky-400" initial={false} animate={{ width: `${Math.min(100, pct)}%` }} transition={{ duration: .6 }} />
      </div>
      <ol className="relative grid gap-4 md:gap-2" style={{ gridTemplateColumns: `repeat(auto-fit, minmax(0, 1fr))` }}>
        {etapes.map((e) => (
          <li key={e.code} className="flex items-start gap-3 md:flex-col md:items-center md:text-center">
            <motion.div layout className={clsx("relative z-10 grid h-9 w-9 shrink-0 place-items-center rounded-full border-2 transition-colors", COULEUR_ETAPE[e.statut])}>
              {ICONE_ETAPE[e.statut]}
            </motion.div>
            <div className="min-w-0 md:px-1">
              <div className={clsx("text-[13px] font-semibold leading-tight", e.statut === "attente" && "text-ink-400")}>{e.libelle}</div>
              {e.message && <div className={clsx("mt-0.5 text-[12px] leading-snug", e.statut === "erreur" ? "text-rose-600 dark:text-rose-400" : e.statut === "alerte" ? "text-amber-700 dark:text-amber-400" : "text-ink-500")}>{e.message}</div>}
              {e.debut && e.statut !== "attente" && <div className="tnum mt-0.5 text-[11px] text-ink-400">{duree(e.debut, e.fin)}</div>}
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

/* ------------------------------------------------------------------ en-tête d'opération */
export function EnteteOperation({ op, retour, actions }: { op: Operation; retour: string; actions?: ReactNode }) {
  const { libelleEnv } = useSession();
  const toast = useToast();
  const qc = useQueryClient();
  const [annul, setAnnul] = useState(false);
  const annulable = ["preparation", "attente_validation", "valide"].includes(op.statut);
  return (
    <div className="mb-6">
      <Link to={retour} className="mb-3 inline-flex items-center gap-1.5 text-[13px] font-semibold text-ink-500 hover:text-brand-600"><ArrowLeft className="h-4 w-4" />Retour</Link>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-[24px] font-semibold tracking-tight">{op.titre}</h1>
            <StatutBadge statut={op.statut} />
            {op.origine === "planifie" && <Badge ton="marque"><CalendarClock className="h-3.5 w-3.5" />Tâche planifiée</Badge>}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1 text-[13px] text-ink-500">
            <span className="inline-flex items-center gap-1.5"><span className={clsx("h-2 w-2 rounded-full", op.env === "production" ? "bg-rose-500" : "bg-amber-500")} />{libelleEnv(op.env)}</span>
            <span className="inline-flex items-center gap-1.5"><User className="h-3.5 w-3.5" />Préparée par {op.cree_par_nom || op.cree_par} · {dateHeure(op.cree_le)}</span>
            {op.valide_par && <span>Validée par {op.valide_par_nom || op.valide_par}</span>}
            {op.fini_le && <span>Terminée {relatif(op.fini_le)}</span>}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {actions}
          {annulable && <Bouton variante="fantome" icone={<Ban className="h-4 w-4" />} onClick={() => setAnnul(true)}>Annuler</Bouton>}
        </div>
      </div>
      <Fenetre ouverte={annul} onClose={() => setAnnul(false)} titre="Annuler cette opération ?"
        pied={<><Bouton variante="secondaire" onClick={() => setAnnul(false)}>Non</Bouton>
          <Bouton variante="danger" onClick={async () => {
            try { await post(`/api/operations/${op.id}/annuler`, { motif: "Annulée depuis l'interface" }); toast("info", "Opération annulée"); qc.invalidateQueries(); }
            catch (e: any) { toast("erreur", "Annulation impossible", e.message); }
            setAnnul(false);
          }}>Oui, annuler</Bouton></>}>
        <p className="text-[14px] text-ink-600 dark:text-ink-300">Rien n'a encore été écrit dans Cassiopae. L'opération restera visible dans l'historique, avec le statut « Annulée ».</p>
      </Fenetre>
    </div>
  );
}

/* ------------------------------------------------------------------ fichiers et journal technique */
export function Fichiers({ op }: { op: Operation }) {
  const toast = useToast();
  if (!op.fichiers?.length) return null;
  return (
    <div className="flex flex-wrap gap-2.5">
      {op.fichiers.map((f) => (
        <Bouton key={f} variante="secondaire" taille="sm" icone={f.endsWith(".xlsx") ? <FileSpreadsheet className="h-4 w-4 text-emerald-600" /> : <FileText className="h-4 w-4 text-brand-500" />}
          onClick={() => telecharger(lienFichier(op.id, f), f).catch((e) => toast("erreur", "Téléchargement impossible", e.message))}>
          {f.length > 38 ? f.slice(0, 36) + "…" : f}
        </Bouton>
      ))}
    </div>
  );
}

export function Console({ texte, ouverte: ouvertureInitiale = false, commande }: { texte?: string; ouverte?: boolean; commande?: string }) {
  const [ouverte, setOuverte] = useState(ouvertureInitiale);
  const ref = useRef<HTMLPreElement>(null);
  useEffect(() => { setOuverte((o) => o || ouvertureInitiale); }, [ouvertureInitiale]);
  useEffect(() => { if (ref.current) ref.current.scrollTop = ref.current.scrollHeight; }, [texte, ouverte]);
  const html = (texte || "En attente du journal du traitement…")
    .replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]!))
    .replace(/(&lt;&lt;\d{4,})/g, '<span class="text-accent-400 font-semibold">$1</span>')
    .replace(/(OK ReturnCode 0|Traitement OK)/g, '<span class="text-emerald-400">$1</span>')
    .replace(/^(.*(?:ERROR|Error|ORA-\d+|Traitement KO).*)$/gm, '<span class="text-rose-400">$1</span>')
    .replace(/^(=====.*=====)$/gm, '<span class="text-sky-300 font-semibold">$1</span>');
  return (
    <div className="card overflow-hidden">
      <button onClick={() => setOuverte(!ouverte)} className="flex w-full items-center justify-between gap-3 px-5 py-3.5 text-left">
        <span className="inline-flex items-center gap-2.5 text-[14px] font-semibold"><Terminal className="h-4 w-4 text-ink-500" />Détails techniques</span>
        <ChevronDown className={clsx("h-4 w-4 text-ink-400 transition", ouverte && "rotate-180")} />
      </button>
      {ouverte && (
        <div className="border-t border-ink-100 p-4 dark:border-ink-800">
          {commande && <div className="mb-3 rounded-xl bg-ink-100 px-3.5 py-2.5 font-mono text-[12px] text-ink-600 dark:bg-ink-850 dark:text-ink-300 break-all">{commande}</div>}
          <div className="overflow-hidden rounded-xl bg-[#08121e] ring-1 ring-white/5">
            <div className="flex items-center gap-1.5 border-b border-white/5 px-3.5 py-2">
              <span className="h-2.5 w-2.5 rounded-full bg-rose-400/80" /><span className="h-2.5 w-2.5 rounded-full bg-amber-400/80" /><span className="h-2.5 w-2.5 rounded-full bg-emerald-400/80" />
              <span className="ml-2 font-mono text-[11px] text-ink-400">journal du traitement Cassiopae</span>
            </div>
            <pre ref={ref} className="max-h-[360px] overflow-auto whitespace-pre-wrap p-4 font-mono text-[12px] leading-relaxed text-ink-300" dangerouslySetInnerHTML={{ __html: html }} />
          </div>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ historique d'un module */
export function Historique({ module, colonnes, vide, chemin }: { module: string; colonnes: Colonne<Operation>[]; vide: ReactNode; chemin: string }) {
  const { data, isLoading } = useOperations(module);
  const nav = useNavigate();
  if (isLoading) return <Carte><div className="py-10 text-center text-ink-400"><Loader2 className="mx-auto h-5 w-5 animate-spin" /></div></Carte>;
  if (!data?.length) return <Carte>{vide}</Carte>;
  const cols: Colonne<Operation>[] = [
    { cle: "titre", titre: "Opération", rendu: (o) => (
      <div className="flex items-center gap-2"><span className="font-semibold">{o.titre}</span>{o.origine === "planifie" && <CalendarClock className="h-3.5 w-3.5 text-brand-500" />}</div>) },
    { cle: "statut", titre: "Statut", rendu: (o) => <StatutBadge statut={o.statut} />, valeur: (o) => o.libelle_statut },
    ...colonnes,
    { cle: "cree_par", titre: "Par", valeur: (o) => o.cree_par_nom || o.cree_par, rendu: (o) => <span className="text-ink-600 dark:text-ink-300">{o.cree_par_nom || o.cree_par}</span> },
    { cle: "cree_le", titre: "Date", rendu: (o) => <span className="tnum text-ink-500">{dateHeure(o.cree_le)}</span> },
  ];
  return (
    <Carte pad={false}><div className="p-4 sm:p-5">
      <Tableau lignes={data} colonnes={cols} cleLigne={(o) => o.id} onLigne={(o) => nav(`${chemin}/${o.id}`)} parPage={20} />
    </div></Carte>
  );
}

export function Telechargement({ op }: { op: Operation }) {
  const toast = useToast();
  const xlsx = op.fichiers?.find((f) => f.endsWith(".xlsx"));
  if (!xlsx) return null;
  return <Bouton variante="secondaire" icone={<Download className="h-4 w-4" />} onClick={() => telecharger(lienFichier(op.id, xlsx), xlsx).catch((e) => toast("erreur", "Téléchargement impossible", e.message))}>Rapport Excel</Bouton>;
}

export function ChargementPage() {
  return <div className="grid h-[50vh] place-items-center"><Loader2 className="h-6 w-6 animate-spin text-brand-500" /></div>;
}

export function Introuvable() {
  return <Carte><Vide titre="Opération introuvable" texte="Elle n'existe pas, ou elle appartient à un autre environnement." /></Carte>;
}
