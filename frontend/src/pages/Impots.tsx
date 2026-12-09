import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Building2, CheckCircle2, Download, FileSpreadsheet, Play, Plus } from "lucide-react";
import { lireEnBase64, post, telecharger } from "@/lib/api";
import { nombre, pluriel } from "@/lib/format";
import { useSession } from "@/lib/session";
import { Alerte, Badge, Bouton, Carte, EnTete, Fenetre, Kpi, Segments, Vide } from "@/components/ui";
import { useToast } from "@/components/ui/toast";
import { Depot } from "@/components/Depot";
import { Tableau } from "@/components/Tableau";
import { ChargementPage, Chronologie, EnteteOperation, Historique, Introuvable, Telechargement, useDonnees, useOperation } from "@/components/Operation";

const STATUT: Record<string, [any, string]> = {
  a_integrer: ["succes", "À compléter"], deja_renseigne: ["neutre", "Déjà renseigné"], introuvable: ["erreur", "Dossier introuvable"],
  invalide: ["erreur", "Ligne invalide"], doublon: ["alerte", "Doublon"],
};

export function ImpotsListe() {
  const { peut } = useSession();
  const nav = useNavigate();
  return (
    <>
      <EnTete icone={<Building2 className="h-5 w-5" />} titre="Références et dates d'impôts" sousTitre="Complétez les dossiers depuis un fichier Excel, sans script SQL."
        action={peut("impots.executer") && <Bouton icone={<Plus className="h-4 w-4" />} onClick={() => nav("/impots/nouveau")}>Importer un fichier</Bouton>} />
      <Historique module="impots" chemin="/impots" vide={<Vide icone={<Building2 className="h-6 w-6" />} titre="Aucun fichier intégré" />}
        colonnes={[
          { cle: "nb", titre: "Lignes", num: true, valeur: (o) => o.resume.nb, rendu: (o) => nombre(o.resume.nb) },
          { cle: "a_integrer", titre: "Dossiers complétés", num: true, valeur: (o) => o.resume.a_integrer, rendu: (o) => nombre(o.resume.a_integrer) },
          { cle: "pb", titre: "Anomalies", num: true, valeur: (o) => (o.resume.introuvable || 0) + (o.resume.invalide || 0) + (o.resume.doublon || 0),
            rendu: (o) => { const n = (o.resume.introuvable || 0) + (o.resume.invalide || 0) + (o.resume.doublon || 0); return n ? <span className="font-semibold text-amber-600">{n}</span> : "0"; } },
        ]} />
    </>
  );
}

export function ImpotsNouveau() {
  const nav = useNavigate();
  const toast = useToast();
  const { libelleEnv } = useSession();
  const [envoi, setEnvoi] = useState(false);
  const charger = async (fs: File[]) => {
    const f = fs[0];
    if (!f) return;
    setEnvoi(true);
    try { const op = await post("/api/impots/preparer", { nom: f.name, contenu: await lireEnBase64(f) }); nav(`/impots/${op.id}`); }
    catch (e: any) { toast("erreur", "Fichier refusé", e.message); }
    finally { setEnvoi(false); }
  };
  return (
    <>
      <EnTete icone={<Building2 className="h-5 w-5" />} titre="Importer des références d'impôts" sousTitre={`Contrôle complet avant écriture · ${libelleEnv()}`} />
      <div className="grid gap-6 lg:grid-cols-3">
        <Carte className="lg:col-span-2" titre="Fichier Excel">
          {envoi ? <div className="py-16 text-center text-ink-500">Lecture et contrôle dans Cassiopae…</div> :
            <Depot accept=".xlsx,.xlsm,.csv" titre="Déposez le fichier des impôts" texte="Colonnes : Code Contrat, Référence Impôt, Date Impôt (les autres colonnes sont ignorées)" onFichiers={charger} />}
        </Carte>
        <Carte titre="Bon à savoir">
          <ul className="space-y-3 text-[13.5px]">
            <li className="flex gap-2.5"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />Une valeur déjà présente n'est jamais écrasée : elle est signalée.</li>
            <li className="flex gap-2.5"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />Les dossiers introuvables et les doublons sont listés avant validation.</li>
            <li className="flex gap-2.5"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />Tout est écrit en une seule fois, ou rien en cas d'erreur.</li>
          </ul>
          <Bouton className="mt-5 w-full" variante="secondaire" icone={<FileSpreadsheet className="h-4 w-4 text-emerald-600" />}
            onClick={() => telecharger("/api/impots/modele.xlsx", "Modele_impots.xlsx").catch((e) => toast("erreur", "Téléchargement impossible", e.message))}>Télécharger le modèle</Bouton>
        </Carte>
      </div>
    </>
  );
}

export function ImpotsDetail() {
  const { id } = useParams();
  const { data: op, isLoading, error } = useOperation(id);
  const { peut } = useSession();
  const toast = useToast();
  const qc = useQueryClient();
  const { data: lignes } = useDonnees<any[]>(id, "lignes", !!op, op?.statut);
  const [filtre, setFiltre] = useState("tous");
  const [confirm, setConfirm] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  if (isLoading) return <ChargementPage />;
  if (error || !op) return <Introuvable />;
  const r = op.resume;
  const pb = (r.introuvable || 0) + (r.invalide || 0) + (r.doublon || 0);
  const visibles = (lignes || []).filter((l) => filtre === "tous" || (filtre === "pb" ? ["introuvable", "invalide", "doublon"].includes(l.statut) : l.statut === filtre));
  const lancer = async () => {
    setEnvoi(true);
    try { await post(`/api/impots/${op.id}/lancer`); setConfirm(false); toast("succes", "Écriture lancée"); qc.invalidateQueries({ queryKey: ["operation", id] }); }
    catch (e: any) { toast("erreur", "Lancement impossible", e.message); }
    finally { setEnvoi(false); }
  };
  return (
    <>
      <EnteteOperation op={op} retour="/impots" actions={<Telechargement op={op} />} />
      <Carte className="mb-6"><Chronologie etapes={op.etapes} /></Carte>
      {op.statut === "echec" && <div className="mb-6"><Alerte ton="erreur" titre="Échec">{op.erreur}</Alerte></div>}
      {["termine", "termine_alerte"].includes(op.statut) && (
        <div className="mb-6"><Alerte ton={r.nb_manquants ? "alerte" : "succes"} titre={r.message}>
          {nombre(r.nb_ref_ecrites)} référence(s) et {nombre(r.nb_dates_ecrites)} date(s) enregistrée(s){r.nb_manquants ? ` · ${r.nb_manquants} dossier(s) incomplet(s) après vérification` : ", vérifiées dans Cassiopae"}.
        </Alerte></div>
      )}
      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi libelle="Lignes lues" valeur={nombre(r.nb)} detail={op.parametres.fichier} icone={<FileSpreadsheet className="h-5 w-5" />} />
        <Kpi libelle="Dossiers à compléter" valeur={nombre(r.a_integrer)} detail={`${pluriel(r.nb_valeurs || 0, "valeur")} à écrire`} icone={<CheckCircle2 className="h-5 w-5" />} ton="succes" />
        <Kpi libelle="Déjà renseignés" valeur={nombre(r.deja_renseigne)} detail="ignorés, rien n'est écrasé" icone={<Building2 className="h-5 w-5" />} ton="accent" />
        <Kpi libelle="En anomalie" valeur={nombre(pb)} detail={`${r.introuvable} introuvable(s) · ${r.doublon} doublon(s) · ${r.invalide} invalide(s)`} icone={<Building2 className="h-5 w-5" />} ton={pb ? "alerte" : "succes"} />
      </div>
      <Carte titre="Détail" action={<Segments valeur={filtre} onChange={setFiltre} options={[{ v: "tous", l: "Tout", n: r.nb }, { v: "a_integrer", l: "À compléter", n: r.a_integrer }, { v: "deja_renseigne", l: "Déjà renseignés", n: r.deja_renseigne }, { v: "pb", l: "Anomalies", n: pb }]} />}>
        <Tableau lignes={visibles} cleLigne={(l) => l.ligne} colonnes={[
          { cle: "ligne", titre: "Ligne", num: true },
          { cle: "contrat", titre: "Contrat", rendu: (l) => <span className="font-mono text-[12.5px] font-semibold">{l.contrat}</span> },
          { cle: "reference", titre: "Référence" },
          { cle: "date", titre: "Date", valeur: (l) => l.date || l.date_brute },
          { cle: "statut", titre: "Statut", rendu: (l) => <Badge ton={STATUT[l.statut][0]}>{STATUT[l.statut][1]}</Badge> },
          { cle: "resultat", titre: "Résultat", rendu: (l) => (l.resultat === "integre" ? <Badge ton="succes">Enregistré</Badge> : l.resultat === "manquant" ? <Badge ton="erreur">Absent</Badge> : "") },
          { cle: "anomalies", titre: "Remarque", valeur: (l) => l.anomalies.join(" · "), rendu: (l) => <span className="text-[12.5px] text-ink-500">{l.anomalies.join(" · ")}</span> },
        ]} />
      </Carte>
      {op.statut === "attente_validation" && peut("impots.executer") && (
        <div className="sticky bottom-4 z-20 mt-6 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-ink-200 bg-white/90 px-5 py-4 shadow-2xl backdrop-blur-xl dark:border-ink-700 dark:bg-ink-900/90">
          <div><div className="text-[15px] font-semibold">{pluriel(r.a_integrer, "dossier")} à compléter</div>
            <div className="text-[12.5px] text-ink-500">{pb ? `${pb} ligne(s) en anomalie ne seront pas traitées` : "Aucune anomalie"}</div></div>
          <Bouton taille="lg" icone={<Play className="h-4 w-4" />} disabled={!r.a_integrer} onClick={() => setConfirm(true)}>Valider et enregistrer</Bouton>
        </div>
      )}
      <Fenetre ouverte={confirm} onClose={() => setConfirm(false)} titre="Enregistrer dans Cassiopae ?"
        pied={<><Bouton variante="secondaire" onClick={() => setConfirm(false)}>Annuler</Bouton><Bouton chargement={envoi} onClick={lancer} icone={<Download className="h-4 w-4 rotate-180" />}>Enregistrer</Bouton></>}>
        <p className="text-[14px]">{pluriel(r.a_integrer, "dossier")} vont recevoir leur référence et/ou leur date d'impôt, en une seule transaction.</p>
      </Fenetre>
    </>
  );
}
