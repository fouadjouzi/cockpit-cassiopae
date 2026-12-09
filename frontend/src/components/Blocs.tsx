import type { ReactNode } from "react";
import { motion } from "framer-motion";
import clsx from "clsx";
import { AlertTriangle, CheckCircle2, Loader2, XCircle } from "lucide-react";
import { useSession } from "@/lib/session";
import type { Operation } from "@/lib/types";
import { Barre } from "./ui";

/* Barre d'action collée en bas de l'écran (validation d'une opération). */
export function BarreAction({ gauche, droite }: { gauche: ReactNode; droite: ReactNode }) {
  return (
    <motion.div initial={{ y: 30, opacity: 0 }} animate={{ y: 0, opacity: 1 }} className="sticky bottom-4 z-20 mt-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-ink-200/80 bg-white/90 px-5 py-3.5 shadow-[0_20px_50px_-12px_rgba(8,44,73,.35)] backdrop-blur-xl dark:border-ink-700 dark:bg-ink-900/90">
        <div className="min-w-0">{gauche}</div>
        <div className="flex flex-wrap items-center gap-2.5">{droite}</div>
      </div>
    </motion.div>
  );
}

/* Bandeau de résultat en tête d'une opération terminée. */
export function Bandeau({ ton, titre, texte, children }: { ton: "succes" | "alerte" | "erreur" | "cours"; titre: ReactNode; texte?: ReactNode; children?: ReactNode }) {
  const s = {
    succes: { c: "from-emerald-500/15 via-emerald-500/5 to-transparent border-emerald-200 dark:border-emerald-500/25", i: <CheckCircle2 className="h-7 w-7 text-emerald-500" /> },
    alerte: { c: "from-amber-500/15 via-amber-500/5 to-transparent border-amber-200 dark:border-amber-500/25", i: <AlertTriangle className="h-7 w-7 text-amber-500" /> },
    erreur: { c: "from-rose-500/15 via-rose-500/5 to-transparent border-rose-200 dark:border-rose-500/25", i: <XCircle className="h-7 w-7 text-rose-500" /> },
    cours: { c: "from-brand-500/15 via-brand-500/5 to-transparent border-brand-200 dark:border-brand-500/25", i: <Loader2 className="h-7 w-7 animate-spin text-brand-500" /> },
  }[ton];
  return (
    <motion.div initial={{ opacity: 0, scale: .985 }} animate={{ opacity: 1, scale: 1 }}
      className={clsx("relative overflow-hidden rounded-2xl border bg-gradient-to-r bg-white px-6 py-5 dark:bg-ink-900", s.c)}>
      <div className="flex items-start gap-4">
        <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-white shadow-sm dark:bg-ink-850">{s.i}</div>
        <div className="min-w-0 flex-1">
          <div className="text-[18px] font-semibold tracking-tight">{titre}</div>
          {texte && <div className="mt-0.5 text-[14px] text-ink-600 dark:text-ink-300">{texte}</div>}
          {children && <div className="mt-4">{children}</div>}
        </div>
      </div>
    </motion.div>
  );
}

/* Avancement d'une opération en cours (étape courante + barre). */
export function Avancement({ op }: { op: Operation }) {
  const faites = op.etapes.filter((e) => ["ok", "alerte", "ignore"].includes(e.statut)).length;
  const courante = op.etapes.find((e) => e.statut === "en_cours");
  const pct = ((faites + (courante ? .5 : 0)) / op.etapes.length) * 100;
  return (
    <Bandeau ton="cours" titre={courante ? `${courante.libelle}…` : "Démarrage…"} texte="Vous pouvez quitter cette page : le traitement continue sur le serveur, et vous serez notifié à la fin.">
      <Barre pct={pct} />
    </Bandeau>
  );
}

/* Avertissement production dans les fenêtres de confirmation. */
export function AvertissementEnv() {
  const { env, libelleEnv, config } = useSession();
  if (config?.mode === "demo") return <div className="rounded-xl bg-accent-500/10 px-3.5 py-2.5 text-[13px] text-amber-800 dark:text-accent-300">Mode démonstration : le traitement est simulé, rien n'est écrit dans Cassiopae.</div>;
  if (env !== "production") return <div className="rounded-xl bg-amber-50 px-3.5 py-2.5 text-[13px] text-amber-800 dark:bg-amber-500/10 dark:text-amber-200">Environnement : <b>{libelleEnv()}</b>.</div>;
  return (
    <div className="flex items-center gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-[13px] text-rose-800 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200">
      <span className="h-2 w-2 animate-pulseDot rounded-full bg-rose-500" />Vous êtes en <b>PRODUCTION</b> : l'opération écrit réellement dans Cassiopae.
    </div>
  );
}

export function Recap({ lignes }: { lignes: [ReactNode, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[150px_1fr] gap-x-4 gap-y-2.5 rounded-2xl bg-ink-50 p-4 text-[14px] dark:bg-ink-850">
      {lignes.map(([k, v], i) => (<div key={i} className="contents"><dt className="text-ink-500">{k}</dt><dd className="tnum font-semibold">{v}</dd></div>))}
    </dl>
  );
}

/* Libellés métier des colonnes Cassiopae (les colonnes inconnues gardent leur nom). */
export const LIBELLES: Record<string, string> = {
  REGID: "N° règlement", TBAID: "Lot", RIBID: "Compte banque", REGREFERENCE: "Référence règlement", CODE_CLIENT: "Client", CODE_CONTRAT: "Contrat",
  REGDTECHEANCE: "Échéance", REGMT: "Montant", BANQUE: "Banque", NEWREFERENCE: "Référence effet", NB_LIGNES: "Nombre", TOTAL_REGMT: "Montant total",
  REGTYPE: "Type", TBAORDRE: "Ordre", TADORDRE: "Ligne", TADTABLE: "Table", TADDATASTRING: "Détail de l'anomalie", FACID: "N° facture",
  FACTYPE: "Type", CODE_ACTEUR: "Client", NUM_DOSSIER: "Dossier", FACDTTRAIT: "Date de traitement", TACCODE: "Activité", DOSNUM: "Dossier",
  DOSID: "Id dossier", DOSAVENANT: "Avenant", TPGCODE: "Produit", DOSPOOL: "Pool", DOSETAT: "État", ACTCODE: "Client", DEVCODE: "Devise",
  ROLCODE: "Rôle", JALCODE: "Phase", MANID: "Mandat",
};
export const libelle = (k: string) => LIBELLES[k] || k;
