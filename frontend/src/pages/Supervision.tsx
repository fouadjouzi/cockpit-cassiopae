import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { CalendarClock, Clock, Mail, Play, Save, ShieldAlert } from "lucide-react";
import { api, patch, post } from "@/lib/api";
import { dateHeure, relatif } from "@/lib/format";
import { useSession } from "@/lib/session";
import type { Operation, Tache } from "@/lib/types";
import { Badge, Bouton, Carte, Champ, EnTete, Interrupteur, Segments, StatutBadge } from "@/components/ui";
import { useToast } from "@/components/ui/toast";
import { Tableau } from "@/components/Tableau";

const ROUTE: Record<string, string> = { effets: "/effets", rejets: "/rejets", impots: "/impots", facturation: "/facturation", outils: "/outils" };
const MODULES: Record<string, string> = { effets: "Effets", rejets: "Rejets", impots: "Impôts", facturation: "Facturation", outils: "Outils" };

function CarteTache({ t }: { t: Tache }) {
  const { peut, config } = useSession();
  const gerer = peut("taches.gerer");
  const toast = useToast();
  const qc = useQueryClient();
  const nav = useNavigate();
  const [v, setV] = useState(t);
  const [dest, setDest] = useState(t.destinataires.join(", "));
  useEffect(() => { setV(t); setDest(t.destinataires.join(", ")); }, [t]);
  const modifie = JSON.stringify({ ...v, destinataires: dest.split(/[,;\s]+/).filter(Boolean) }) !== JSON.stringify({ ...t, destinataires: t.destinataires });
  const enregistrer = async (champs?: Partial<Tache>) => {
    try {
      await patch(`/api/taches/${t.code}`, champs || { jours: v.jours, heure: v.heure, env: v.env, options: v.options, destinataires: dest.split(/[,;\s]+/).filter(Boolean) });
      toast("succes", "Tâche enregistrée"); qc.invalidateQueries({ queryKey: ["taches"] });
    } catch (e: any) { toast("erreur", "Enregistrement impossible", e.message); }
  };
  const basculerJour = (j: number | "fin") => setV({ ...v, jours: v.jours.includes(j) ? v.jours.filter((x) => x !== j) : [...v.jours, j] });
  return (
    <div className={clsx("card overflow-hidden transition", v.actif ? "ring-1 ring-emerald-500/30" : "")}>
      <div className="flex flex-wrap items-start justify-between gap-4 p-5 sm:p-6">
        <div className="flex gap-4">
          <div className={clsx("grid h-12 w-12 shrink-0 place-items-center rounded-2xl text-white shadow-md", v.actif ? "bg-gradient-to-br from-emerald-500 to-emerald-700" : "bg-gradient-to-br from-ink-400 to-ink-600")}><CalendarClock className="h-5 w-5" /></div>
          <div>
            <div className="flex items-center gap-2.5"><h3 className="text-[16px] font-semibold">{t.libelle}</h3><Badge ton={v.actif ? "succes" : "neutre"} point>{v.actif ? "Active" : "Inactive"}</Badge></div>
            <p className="mt-0.5 max-w-xl text-[13.5px] text-ink-500">{t.description}</p>
            <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-[12.5px] text-ink-500">
              <span className="inline-flex items-center gap-1.5"><Clock className="h-3.5 w-3.5" />Prochaine : {t.prochaine ? `${dateHeure(t.prochaine)} (${relatif(t.prochaine)})` : "—"}</span>
              {t.derniere_execution && <span>Dernière : {relatif(t.derniere_execution)}{t.dernier_statut === "echec" && <span className="ml-1 font-semibold text-rose-600">en échec</span>}</span>}
              {t.derniere_operation && <button className="font-semibold text-brand-600 hover:underline" onClick={() => nav(`${ROUTE[t.module]}/${t.derniere_operation}`)}>Voir le dernier passage</button>}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-3">
          {gerer && <Bouton variante="secondaire" taille="sm" icone={<Play className="h-3.5 w-3.5" />} onClick={async () => {
            try { const r = await post(`/api/taches/${t.code}/lancer`); toast("succes", "Tâche lancée"); qc.invalidateQueries(); if (r.operation) nav(`${ROUTE[t.module]}/${r.operation}`); }
            catch (e: any) { toast("erreur", "Lancement impossible", e.message); }
          }}>Lancer maintenant</Bouton>}
          <Interrupteur actif={v.actif} disabled={!gerer} libelle="Activer" onChange={(a) => { setV({ ...v, actif: a }); enregistrer({ actif: a }); }} />
        </div>
      </div>
      <div className="grid gap-5 border-t border-ink-100 bg-ink-50/50 p-5 dark:border-ink-800 dark:bg-ink-900/40 sm:p-6 lg:grid-cols-[1.6fr_1fr]">
        <div>
          <div className="mb-2 text-[13px] font-semibold">Jours du mois</div>
          <div className="flex flex-wrap gap-1.5">
            {[...Array.from({ length: 31 }, (_, i) => i + 1), "fin" as const].map((j) => (
              <button key={j} disabled={!gerer} onClick={() => basculerJour(j)}
                className={clsx("tnum h-8 rounded-lg text-[12.5px] font-semibold transition", j === "fin" ? "px-3" : "w-8",
                  v.jours.includes(j) ? "bg-brand-600 text-white shadow-sm" : "bg-white text-ink-500 ring-1 ring-ink-200 hover:ring-brand-300 dark:bg-ink-850 dark:ring-ink-700")}>
                {j === "fin" ? "Fin de mois" : j}
              </button>
            ))}
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Champ libelle="Heure"><input type="time" className="input" disabled={!gerer} value={v.heure} onChange={(e) => setV({ ...v, heure: e.target.value })} /></Champ>
          <Champ libelle="Environnement">
            <select className="input" disabled={!gerer} value={v.env} onChange={(e) => setV({ ...v, env: e.target.value })}>
              {config?.environnements.map((e) => <option key={e.code} value={e.code}>{e.libelle}</option>)}
            </select>
          </Champ>
          {t.code === "effets_auto" && (<>
            <Champ libelle="Si anomalie">
              <select className="input" disabled={!gerer} value={v.options.si_anomalie || "arreter"} onChange={(e) => setV({ ...v, options: { ...v.options, si_anomalie: e.target.value } })}>
                <option value="arreter">S'arrêter et attendre une validation</option><option value="ecarter">Écarter les lignes en erreur et continuer</option>
              </select>
            </Champ>
            <Champ libelle="Écart de montant maximal" aide="par rapport à la moyenne récente">
              <div className="relative"><input type="number" min={0} className="input pr-8" disabled={!gerer} value={v.options.ecart_max_pct ?? 30} onChange={(e) => setV({ ...v, options: { ...v.options, ecart_max_pct: Number(e.target.value) } })} /><span className="absolute right-3 top-1/2 -translate-y-1/2 text-ink-400">%</span></div>
            </Champ>
          </>)}
          <Champ libelle="E-mail du rapport" className="sm:col-span-2" aide="adresses @entreprise.dz, séparées par des virgules">
            <div className="relative"><Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
              <input className="input pl-9" disabled={!gerer} value={dest} onChange={(e) => setDest(e.target.value)} placeholder="comptabilite@entreprise.dz" /></div>
          </Champ>
        </div>
        {gerer && modifie && <div className="flex justify-end lg:col-span-2"><Bouton icone={<Save className="h-4 w-4" />} onClick={() => enregistrer()}>Enregistrer</Bouton></div>}
      </div>
    </div>
  );
}

export default function Supervision() {
  const { data: taches = [] } = useQuery({ queryKey: ["taches"], queryFn: () => api<Tache[]>("/api/taches"), refetchInterval: 30000 });
  const { data: ops = [] } = useQuery({ queryKey: ["operations", "toutes"], queryFn: () => api<Operation[]>("/api/operations?limite=300"), refetchInterval: 10000 });
  const [filtre, setFiltre] = useState("tous");
  const nav = useNavigate();
  const visibles = ops.filter((o) => filtre === "tous" || (filtre === "planifie" ? o.origine === "planifie" : filtre === "echec" ? o.statut === "echec" : o.statut === "attente_validation"));
  return (
    <>
      <EnTete icone={<CalendarClock className="h-5 w-5" />} titre="Supervision" sousTitre="Tâches planifiées et suivi de toutes les opérations." />
      <div className="mb-8 space-y-5">
        {taches.map((t) => <CarteTache key={t.code} t={t} />)}
        <div className="flex items-start gap-2.5 text-[13px] text-ink-500"><ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />Une tâche automatique s'arrête d'elle-même (sans rien écrire) en cas d'anomalie, d'échéance déjà intégrée ou de montant inhabituel, et vous prévient.</div>
      </div>
      <Carte titre="Toutes les opérations" action={<Segments valeur={filtre} onChange={setFiltre} options={[{ v: "tous", l: "Toutes" }, { v: "attente", l: "À valider", n: ops.filter((o) => o.statut === "attente_validation").length },
        { v: "echec", l: "Échecs", n: ops.filter((o) => o.statut === "echec").length }, { v: "planifie", l: "Planifiées" }]} />}>
        <Tableau lignes={visibles} cleLigne={(o) => o.id} parPage={25} onLigne={(o) => nav(`${ROUTE[o.module]}/${o.id}`)} colonnes={[
          { cle: "module", titre: "Module", valeur: (o) => MODULES[o.module], rendu: (o) => <Badge ton="marque">{MODULES[o.module] || o.module}</Badge> },
          { cle: "titre", titre: "Opération", rendu: (o) => <span className="font-semibold">{o.titre}</span> },
          { cle: "statut", titre: "Statut", valeur: (o) => o.libelle_statut, rendu: (o) => <StatutBadge statut={o.statut} /> },
          { cle: "origine", titre: "Origine", valeur: (o) => (o.origine === "planifie" ? "Planifiée" : "Manuelle"), rendu: (o) => <span className="text-ink-500">{o.origine === "planifie" ? "Planifiée" : "Manuelle"}</span> },
          { cle: "cree_par", titre: "Par", valeur: (o) => o.cree_par_nom || o.cree_par },
          { cle: "cree_le", titre: "Date", rendu: (o) => <span className="tnum text-ink-500">{dateHeure(o.cree_le)}</span> },
          { cle: "message", titre: "Résumé", valeur: (o) => o.erreur || o.resume.message, rendu: (o) => <span className="block max-w-[380px] truncate text-[12.5px] text-ink-500">{o.erreur || o.resume.message}</span> },
        ]} />
      </Carte>
    </>
  );
}
