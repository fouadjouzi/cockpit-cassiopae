import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import clsx from "clsx";
import { AlertTriangle, CalendarDays, CheckCircle2, Info, Landmark, Mail, Play, Plus, ShieldAlert, Wand2, XCircle } from "lucide-react";
import { api, post, put } from "@/lib/api";
import { dateFr, isoJour, montant, nombre, pluriel } from "@/lib/format";
import { useSession } from "@/lib/session";
import { Alerte, Badge, Bouton, Carte, EnTete, Fenetre, Kpi, Segments, Vide } from "@/components/ui";
import { useToast } from "@/components/ui/toast";
import { Tableau, type Colonne } from "@/components/Tableau";
import {
  ChargementPage, Chronologie, Console, EnteteOperation, Fichiers, Historique, Introuvable, Telechargement, useDonnees, useOperation,
} from "@/components/Operation";

const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

/* ------------------------------------------------------------------ liste */
/** Adresses qui reçoivent l'extraction des effets intégrés après chaque intégration. */
function EmailApresIntegration({ ouverte, onClose }: { ouverte: boolean; onClose: () => void }) {
  const { peut } = useSession();
  const toast = useToast();
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ["effets-destinataires"], queryFn: () => api<{ destinataires: string[] }>("/api/effets/destinataires") });
  const [texte, setTexte] = useState("");
  const [envoi, setEnvoi] = useState(false);
  useEffect(() => { if (ouverte) setTexte((data?.destinataires || []).join("\n")); }, [ouverte, data]);
  const enregistrer = async () => {
    setEnvoi(true);
    try {
      await put("/api/effets/destinataires", { destinataires: texte.split(/[\s,;]+/).filter(Boolean) });
      toast("succes", "Destinataires enregistrés"); qc.invalidateQueries({ queryKey: ["effets-destinataires"] }); onClose();
    } catch (e: any) { toast("erreur", "Enregistrement impossible", e.message); }
    finally { setEnvoi(false); }
  };
  return (
    <Fenetre ouverte={ouverte} onClose={onClose} titre="E-mail après intégration"
      pied={<><Bouton variante="secondaire" onClick={onClose}>Fermer</Bouton>{peut("effets.executer") && <Bouton chargement={envoi} onClick={enregistrer}>Enregistrer</Bouton>}</>}>
      <p className="text-[13.5px] text-ink-600 dark:text-ink-300">Après chaque intégration réussie, ces personnes reçoivent l'<b>extraction des effets intégrés</b> en fichier Excel : banque, n° de document, montant, date comptable, date de traitement et date d'échéance.</p>
      <textarea className="input mt-4 h-36 py-2 font-mono text-[13px]" disabled={!peut("effets.executer")} value={texte} onChange={(e) => setTexte(e.target.value)}
        placeholder={"prenom.nom@entreprise.dz\nautre.personne@entreprise.dz"} />
      <p className="mt-2 text-[12.5px] text-ink-500">Une adresse par ligne. Les destinataires de la tâche planifiée la reçoivent aussi.</p>
    </Fenetre>
  );
}

export function EffetsListe() {
  const { peut } = useSession();
  const nav = useNavigate();
  const [mail, setMail] = useState(false);
  return (
    <>
      <EnTete icone={<Landmark className="h-5 w-5" />} titre="Intégration des effets" sousTitre="Extraction, contrôles, batch EFFET et vérification dans Cassiopae."
        action={<>
          <Bouton variante="secondaire" icone={<Mail className="h-4 w-4" />} onClick={() => setMail(true)}>E-mail après intégration</Bouton>
          {peut("effets.executer") && <Bouton icone={<Plus className="h-4 w-4" />} onClick={() => nav("/effets/nouveau")}>Nouvelle intégration</Bouton>}
        </>} />
      <EmailApresIntegration ouverte={mail} onClose={() => setMail(false)} />
      <Historique module="effets" chemin="/effets"
        vide={<Vide icone={<Landmark className="h-6 w-6" />} titre="Aucune intégration" texte="Lancez une première intégration, ou activez la tâche planifiée du 5, du 15 et du 25." />}
        colonnes={[
          { cle: "nb", titre: "Effets", num: true, valeur: (o) => o.resume.nb_envoyes ?? o.resume.nb, rendu: (o) => nombre(o.resume.nb_envoyes ?? o.resume.nb) },
          { cle: "total", titre: "Montant", num: true, valeur: (o) => o.resume.total_envoye ?? o.resume.total, rendu: (o) => montant(o.resume.total_envoye ?? o.resume.total) },
          { cle: "tbaid", titre: "Lot", valeur: (o) => o.resume.tbaid, rendu: (o) => <span className="font-mono text-[12.5px]">{o.resume.tbaid || "—"}</span> },
        ]} />
    </>
  );
}

/* ------------------------------------------------------------------ nouvelle intégration */
export function EffetsNouveau() {
  const nav = useNavigate();
  const toast = useToast();
  const { libelleEnv, env } = useSession();
  const dates = useMemo(() => {
    const auj = new Date(); auj.setHours(0, 0, 0, 0);
    const L: Date[] = [];
    for (let m = -1; m < 3; m++) for (const j of [5, 15, 25]) {
      const d = new Date(auj.getFullYear(), auj.getMonth() + m, j);
      if (d >= new Date(auj.getTime() - 12 * 864e5)) L.push(d);
    }
    return { L: L.slice(0, 5), proch: L.find((d) => d >= auj) };
  }, []);
  const [choix, setChoix] = useState(dates.proch ? isoJour(dates.proch) : "");
  const [envoi, setEnvoi] = useState(false);
  const lancer = async () => {
    setEnvoi(true);
    try {
      const op = await post("/api/effets/preparer", { echeance: choix });
      if (!op.resume.nb) toast("info", "Aucun effet à cette échéance", `Aucun effet trouvé au ${dateFr(choix)}.`);
      nav(`/effets/${op.id}`);
    } catch (e: any) { toast("erreur", "Préparation impossible", e.message); }
    finally { setEnvoi(false); }
  };
  return (
    <>
      <EnTete icone={<Landmark className="h-5 w-5" />} titre="Nouvelle intégration d'effets" sousTitre={`Rien n'est écrit dans Cassiopae avant votre validation · ${libelleEnv()}`} />
      <div className="grid gap-6 lg:grid-cols-3">
        <Carte className="lg:col-span-2" titre="Quelle échéance ?">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {dates.L.map((d) => {
              const iso = isoJour(d), sel = iso === choix, proch = d.getTime() === dates.proch?.getTime();
              return (
                <motion.button key={iso} whileTap={{ scale: .97 }} onClick={() => setChoix(iso)}
                  className={clsx("relative rounded-2xl border p-4 text-left transition", sel ? "border-brand-500 bg-brand-50 shadow-[0_0_0_4px_rgba(22,118,181,.12)] dark:bg-brand-500/10" : "border-ink-200 hover:border-brand-300 dark:border-ink-700")}>
                  <div className={clsx("text-[11px] font-semibold uppercase tracking-wider", proch ? "text-brand-600 dark:text-brand-300" : "text-ink-400")}>{proch ? "Prochaine" : d < new Date() ? "Passée" : "À venir"}</div>
                  <div className="tnum mt-1 text-[30px] font-semibold leading-none">{d.getDate()}</div>
                  <div className="mt-1 text-[13px] text-ink-500">{MOIS[d.getMonth()]} {d.getFullYear()}</div>
                  {sel && <CheckCircle2 className="absolute right-3 top-3 h-4 w-4 text-brand-600" />}
                </motion.button>
              );
            })}
          </div>
          <div className="mt-5 flex flex-wrap items-end gap-3">
            <label className="block"><span className="mb-1.5 block text-[13px] font-semibold">Autre date</span>
              <input type="date" className="input w-48" value={choix} onChange={(e) => setChoix(e.target.value)} /></label>
            <Bouton taille="lg" chargement={envoi} disabled={!choix} icone={<Wand2 className="h-4 w-4" />} onClick={lancer} className="ml-auto">Préparer l'intégration</Bouton>
          </div>
        </Carte>
        <Carte titre="Ce qui va se passer">
          <ol className="space-y-4 text-[13.5px]">
            {[["Extraction", "des effets de l'échéance dans Cassiopae"], ["Contrôles", "code client sur 6 chiffres, références, montants, doublons"],
              ["Votre validation", "vous pouvez écarter des effets"], ["Intégration", "batch EFFET, puis vérification et rapport Excel"]].map(([t, d], i) => (
              <li key={t} className="flex gap-3"><span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-brand-50 text-[12px] font-bold text-brand-600 dark:bg-brand-500/15 dark:text-brand-300">{i + 1}</span>
                <span><b>{t}</b> <span className="text-ink-500">{d}</span></span></li>))}
          </ol>
          {env === "production" && <div className="mt-5"><Alerte ton="alerte" titre="Production">L'intégration créera de vrais règlements.</Alerte></div>}
        </Carte>
      </div>
    </>
  );
}

/* ------------------------------------------------------------------ détail */
const NIV: Record<string, [any, string]> = { ok: ["succes", "Conforme"], info: ["info", "Corrigé"], alerte: ["alerte", "À vérifier"], erreur: ["erreur", "Écarté"] };
const LIBELLES: Record<string, string> = { REGID: "N° règlement", TBAID: "Lot", RIBID: "Compte banque", REGREFERENCE: "Référence règlement", CODE_CLIENT: "Client",
  CODE_CONTRAT: "Contrat", REGDTECHEANCE: "Échéance", REGMT: "Montant", BANQUE: "Banque", NEWREFERENCE: "Référence effet", NB_LIGNES: "Nombre",
  TOTAL_REGMT: "Montant total", REGTYPE: "Type", TBAORDRE: "Ordre", TADORDRE: "Ligne", TADTABLE: "Table", TADDATASTRING: "Détail" };

export function TableCassiopae({ bloc, vide }: { bloc?: { colonnes: string[]; lignes: any[]; erreur?: string }; vide: string }) {
  if (!bloc) return null;
  if (bloc.erreur) return <Alerte ton="erreur" titre="Contrôle indisponible">{bloc.erreur}</Alerte>;
  if (!bloc.lignes.length) return <div className="flex items-center gap-2 py-8 text-[13.5px] text-ink-500"><CheckCircle2 className="h-5 w-5 text-emerald-500" />{vide}</div>;
  const cols: Colonne<any>[] = bloc.colonnes.map((c) => {
    const num = bloc.lignes.every((l) => l[c] == null || typeof l[c] === "number");
    return { cle: c, titre: LIBELLES[c] || c, num, rendu: (l: any) => (typeof l[c] === "number" && /MT|MONTANT|TOTAL/i.test(c) ? montant(l[c]) : l[c] ?? "") };
  });
  return <Tableau lignes={bloc.lignes.map((l, i) => ({ ...l, __i: i }))} colonnes={cols} cleLigne={(l) => l.__i} parPage={100} />;
}

export function EffetsDetail() {
  const { id } = useParams();
  const { data: op, isLoading, error } = useOperation(id);
  const { peut, env } = useSession();
  const toast = useToast();
  const qc = useQueryClient();
  const attente = op?.statut === "attente_validation";
  const { data: lignes } = useDonnees<any[]>(id, "lignes", !!op);
  const { data: controles } = useDonnees<any>(id, "controles", !!op && ["termine", "termine_alerte"].includes(op.statut));
  const [exclus, setExclus] = useState<Set<string | number>>(new Set());
  const [filtre, setFiltre] = useState<"tous" | "attention" | "info">("tous");
  const [confirm, setConfirm] = useState(false);
  const [ecraser, setEcraser] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [onglet, setOnglet] = useState("integres");
  const selection = useMemo(() => new Set((lignes || []).filter((l) => !exclus.has(l._id) && l.niveau !== "erreur").map((l) => l._id)), [lignes, exclus]);
  useEffect(() => { setExclus(new Set()); }, [id]);

  if (isLoading) return <ChargementPage />;
  if (error || !op) return <Introuvable />;
  const r = op.resume, st = r.stats;
  const retenues = (lignes || []).filter((l) => selection.has(l._id));
  const totalRet = retenues.reduce((s, l) => s + l.MONTANT_NUM, 0);
  const lancer = async () => {
    setEnvoi(true);
    try {
      const ex = (lignes || []).filter((l) => !selection.has(l._id)).map((l) => l._id);
      await post(`/api/effets/${op.id}/lancer`, { exclus: ex, ecraser });
      setConfirm(false); toast("succes", "Intégration lancée", "Vous pouvez suivre son avancement en direct.");
      qc.invalidateQueries({ queryKey: ["operation", id] });
    } catch (e: any) { toast("erreur", "Lancement impossible", e.message); }
    finally { setEnvoi(false); }
  };
  const visibles = (lignes || []).filter((l) => filtre === "tous" || (filtre === "attention" ? ["alerte", "erreur"].includes(l.niveau) : l.niveau === "info"));
  const colonnes: Colonne<any>[] = [
    { cle: "niveau", titre: "Statut", rendu: (l) => <Badge ton={NIV[l.niveau][0]}>{NIV[l.niveau][1]}</Badge> },
    { cle: "CODE_CLIENT", titre: "Client", rendu: (l) => <span className={clsx("font-mono text-[12.5px]", l.CLIENT_COMPLETE && "border-b-2 border-dotted border-sky-400")}>{l.CODE_CLIENT}</span> },
    { cle: "CODE_CONTRAT", titre: "Contrat", rendu: (l) => <span className="font-mono text-[12.5px]">{l.CODE_CONTRAT}</span> },
    { cle: "DATE_ECHEANCE", titre: "Échéance" },
    { cle: "MONTANT_NUM", titre: "Montant", num: true, rendu: (l) => montant(l.MONTANT_NUM) },
    { cle: "BANQUE", titre: "Banque" },
    { cle: "NEWREFERENCE", titre: "Référence", rendu: (l) => <span className={clsx("font-mono text-[12.5px]", l.REF_REMPLACEE && "border-b-2 border-dotted border-sky-400")}>{l.NEWREFERENCE}</span> },
    { cle: "anomalies", titre: "Remarque", valeur: (l) => l.anomalies.join(" · "), rendu: (l) => <span className="whitespace-normal text-[12.5px] text-ink-500">{l.anomalies.join(" · ")}</span> },
  ];
  const fini = ["termine", "termine_alerte"].includes(op.statut);
  const max = st ? Math.max(...st.par_banque.map((b: any) => b.total), 1) : 1;

  return (
    <>
      <EnteteOperation op={op} retour="/effets" actions={<Telechargement op={op} />} />
      <Carte className="mb-6"><Chronologie etapes={op.etapes} /></Carte>

      {op.statut === "echec" && <div className="mb-6"><Alerte ton="erreur" titre="L'intégration a échoué">{op.erreur}</Alerte></div>}
      {attente && r.garde_fou && <div className="mb-6"><Alerte ton="alerte" titre="Arrêt de sécurité de la tâche planifiée" icone={<ShieldAlert className="h-5 w-5" />}>{r.message}</Alerte></div>}
      {attente && r.deja_integree && !r.garde_fou && <div className="mb-6"><Alerte ton="alerte" titre="Échéance déjà intégrée">Une intégration terminée existe déjà pour cette échéance. Ne relancez que si vous êtes certain qu'elle n'a rien écrit.</Alerte></div>}

      {fini && (
        <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Kpi libelle="Envoyés" valeur={nombre(r.nb_envoyes)} detail={montant(r.total_envoye)} icone={<Landmark className="h-5 w-5" />} />
          <Kpi libelle="Règlements créés" valeur={nombre(r.nb_integres)} detail={montant(r.total_integre)} icone={<CheckCircle2 className="h-5 w-5" />} ton="succes" />
          <Kpi libelle="Écart" valeur={r.ecart_nb === 0 && Math.abs(r.ecart_montant) < .005 ? "Aucun" : nombre(r.ecart_nb)} detail={montant(r.ecart_montant)}
            icone={<Info className="h-5 w-5" />} ton={r.ecart_nb === 0 && Math.abs(r.ecart_montant) < .005 ? "succes" : "erreur"} />
          <Kpi libelle="Anomalies Cassiopae" valeur={r.nb_anomalies ? nombre(r.nb_anomalies) : "Aucune"} detail={`Lot n° ${r.tbaid} · ${pluriel(r.nb_lettrage || 0, "écriture")} de lettrage`}
            icone={<AlertTriangle className="h-5 w-5" />} ton={r.nb_anomalies ? "erreur" : "succes"} />
        </div>
      )}

      {(attente || op.statut === "annule") && st && (
        <>
          <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Kpi libelle="Effets trouvés" valeur={nombre(st.nb)} detail={`Échéance du ${dateFr(op.parametres.echeance)}`} icone={<Landmark className="h-5 w-5" />} />
            <Kpi libelle="Montant total" valeur={montant(st.total)} detail={pluriel(st.par_banque.length, "banque")} icone={<CalendarDays className="h-5 w-5" />} ton="accent" />
            <Kpi libelle="Corrections automatiques" valeur={nombre(r.nb_corrections)} detail="selon le mode opératoire" icone={<Wand2 className="h-5 w-5" />} ton="succes" />
            <Kpi libelle="À vérifier" valeur={r.nb_erreurs + r.nb_alertes ? nombre(r.nb_erreurs + r.nb_alertes) : "Aucun"} detail={r.nb_erreurs ? `${r.nb_erreurs} écarté(s) d'office` : "tout est conforme"}
              icone={<AlertTriangle className="h-5 w-5" />} ton={r.nb_erreurs ? "erreur" : r.nb_alertes ? "alerte" : "succes"} />
          </div>
          <div className="mb-6 grid gap-6 lg:grid-cols-2">
            <Carte titre="Points de contrôle">
              <ul className="space-y-2.5 text-[13.5px]">
                {[[!r.nb_erreurs, "Aucun effet en erreur", `${r.nb_erreurs} effet(s) en erreur, écarté(s) automatiquement`],
                  [!r.nb_alertes, "Aucun doublon de contrat ni de référence", `${r.nb_alertes} effet(s) en doublon possible à vérifier`],
                  [true, `${pluriel(st.nb_clients_completes, "code client complété", "codes client complétés")} à 6 chiffres`, ""],
                  [true, `${pluriel(st.nb_ref_remplacees, "référence manquante complétée", "références manquantes complétées")}`, ""]].map(([ok, a, b], i) => (
                  <li key={i} className="flex items-center gap-2.5">{ok ? <CheckCircle2 className="h-[18px] w-[18px] text-emerald-500" /> : <XCircle className="h-[18px] w-[18px] text-amber-500" />}{ok ? a : b}</li>
                ))}
              </ul>
            </Carte>
            <Carte titre="Répartition par banque">
              <div className="space-y-3">
                {st.par_banque.map((b: any) => (
                  <div key={b.banque} className="grid grid-cols-[110px_1fr_auto] items-center gap-3 text-[13px]">
                    <span className="truncate font-medium">{b.banque}</span>
                    <div className="h-2 overflow-hidden rounded-full bg-ink-100 dark:bg-ink-800"><motion.div initial={{ width: 0 }} animate={{ width: `${(b.total / max) * 100}%` }} className="h-full rounded-full bg-gradient-to-r from-brand-600 to-sky-400" /></div>
                    <span className="tnum text-right">{montant(b.total)}<span className="block text-[11.5px] text-ink-500">{pluriel(b.nb, "effet")}</span></span>
                  </div>
                ))}
              </div>
            </Carte>
          </div>
          <Carte titre="Détail des effets" sousTitre={attente ? "Décochez un effet pour l'écarter de l'intégration." : undefined}>
            <Tableau lignes={visibles} colonnes={colonnes} cleLigne={(l) => l._id} parPage={100}
              selection={attente ? selection : undefined}
              onSelection={(s) => setExclus(new Set((lignes || []).filter((l) => !s.has(l._id)).map((l) => l._id)))}
              desactivee={(l) => l.niveau === "erreur"}
              filtres={<Segments valeur={filtre} onChange={setFiltre} options={[{ v: "tous", l: "Tous", n: lignes?.length }, { v: "attention", l: "À vérifier", n: r.nb_erreurs + r.nb_alertes }, { v: "info", l: "Corrigés" }]} />} />
          </Carte>
          {attente && peut("effets.executer") && (
            <div className="sticky bottom-4 z-20 mt-6 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-ink-200 bg-white/90 px-5 py-4 shadow-2xl backdrop-blur-xl dark:border-ink-700 dark:bg-ink-900/90">
              <div><div className="tnum text-[15px] font-semibold">{pluriel(retenues.length, "effet")} à intégrer · {montant(totalRet)}</div>
                <div className="text-[12.5px] text-ink-500">{(lignes?.length || 0) - retenues.length ? `${(lignes?.length || 0) - retenues.length} écarté(s)` : "Tous les effets seront intégrés"}</div></div>
              <Bouton taille="lg" icone={<Play className="h-4 w-4" />} disabled={!retenues.length} onClick={() => setConfirm(true)}>Valider et intégrer</Bouton>
            </div>
          )}
        </>
      )}

      {op.statut === "en_cours" && <Alerte ton="info" titre="Traitement en cours">Le batch EFFET tourne sur le serveur batch. Cette page se met à jour toute seule.</Alerte>}

      {fini && controles && (
        <Carte titre="Résultat dans Cassiopae" action={<Segments valeur={onglet} onChange={setOnglet} options={[
          ...(controles.extraction?.colonnes?.length ? [{ v: "extraction", l: "Extraction", n: controles.extraction.lignes.length }] : []),
          { v: "integres", l: "Règlements", n: controles.integres?.lignes.length }, { v: "rapprochement", l: "Par banque" },
          { v: "lettrage", l: "Lettrage", n: controles.lettrage?.lignes.length }, { v: "anomalies", l: "Anomalies", n: controles.anomalies?.lignes.length }]} />}>
          <TableCassiopae bloc={controles[onglet]} vide={onglet === "anomalies" ? "Aucune anomalie remontée par Cassiopae." : "Aucune ligne."} />
          <div className="mt-4"><Fichiers op={op} /></div>
        </Carte>
      )}

      <div className="mt-6"><Console texte={op.log} ouverte={op.statut === "en_cours" || op.statut === "echec"} commande={r.commande} /></div>

      <Fenetre ouverte={confirm} onClose={() => setConfirm(false)} titre="Confirmer l'intégration"
        pied={<><Bouton variante="secondaire" onClick={() => setConfirm(false)}>Annuler</Bouton><Bouton chargement={envoi} icone={<Play className="h-4 w-4" />} onClick={lancer}>Intégrer</Bouton></>}>
        <dl className="grid grid-cols-[140px_1fr] gap-y-2.5 rounded-2xl bg-ink-50 p-4 text-[14px] dark:bg-ink-850">
          <dt className="text-ink-500">Échéance</dt><dd className="font-semibold">{dateFr(op.parametres.echeance)}</dd>
          <dt className="text-ink-500">Effets</dt><dd className="tnum font-semibold">{nombre(retenues.length)}</dd>
          <dt className="text-ink-500">Montant</dt><dd className="tnum font-semibold">{montant(totalRet)}</dd>
          <dt className="text-ink-500">Environnement</dt><dd className={clsx("font-semibold", env === "production" ? "text-rose-600" : "text-amber-600")}>{env === "production" ? "PRODUCTION" : "Recette"}</dd>
        </dl>
        <p className="mt-4 text-[13px] text-ink-500">Les règlements et les écritures de lettrage seront créés dans Cassiopae. Cette action est tracée à votre nom.</p>
        <label className="mt-4 flex items-start gap-2.5 text-[13px] text-ink-600 dark:text-ink-300">
          <input type="checkbox" className="mt-0.5 h-4 w-4 accent-brand-600" checked={ecraser} onChange={(e) => setEcraser(e.target.checked)} />
          Réintégration : remplacer le fichier s'il existe déjà sur le serveur batch (à cocher seulement si la précédente n'a rien écrit).
        </label>
      </Fenetre>
    </>
  );
}
