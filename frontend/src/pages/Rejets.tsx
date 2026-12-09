import { useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { AlertTriangle, ArrowRight, CheckCircle2, FileText, FileWarning, Play, Plus, Trash2, XCircle } from "lucide-react";
import { api, lireEnBase64, post } from "@/lib/api";
import { dateFr, montant, nombre, pluriel } from "@/lib/format";
import { useSession } from "@/lib/session";
import { Alerte, Badge, Bouton, Carte, EnTete, Fenetre, Kpi, Segments, Vide } from "@/components/ui";
import { useToast } from "@/components/ui/toast";
import { Depot } from "@/components/Depot";
import { Tableau, type Colonne } from "@/components/Tableau";
import { ChargementPage, Chronologie, Console, EnteteOperation, Fichiers, Historique, Introuvable, Telechargement, useDonnees, useOperation } from "@/components/Operation";

interface Profil { code: string; libelle: string; motifs: string[]; a_confirmer?: boolean }
const useBanques = () => useQuery({ queryKey: ["banques"], queryFn: () => api<Profil[]>("/api/rejets/banques"), staleTime: 3600_000 });

function detecter(nom: string, banques: Profil[]) {
  const n = nom.toUpperCase().replace(/[^A-Z]/g, "");
  return banques.find((b) => b.motifs.some((m) => n.includes(m.replace(/ /g, ""))))?.code || "";
}

export function RejetsListe() {
  const { peut } = useSession();
  const nav = useNavigate();
  return (
    <>
      <EnTete icone={<FileWarning className="h-5 w-5" />} titre="Rejets d'effets" sousTitre="Un fichier par banque : conversion, contrôle, intégration et lignes KO."
        action={peut("rejets.executer") && <Bouton icone={<Plus className="h-4 w-4" />} onClick={() => nav("/rejets/nouveau")}>Importer des rejets</Bouton>} />
      <Historique module="rejets" chemin="/rejets" vide={<Vide icone={<FileWarning className="h-6 w-6" />} titre="Aucun rejet importé" texte="Importez les fichiers de rejet reçus des banques." />}
        colonnes={[
          { cle: "banques", titre: "Banques", valeur: (o) => (o.resume.banques || []).map((b: any) => b.libelle).join(", "),
            rendu: (o) => <div className="flex gap-1">{(o.resume.banques || []).map((b: any) => <Badge key={b.code} ton="marque">{b.code}</Badge>)}</div> },
          { cle: "nb", titre: "Lignes", num: true, valeur: (o) => o.resume.nb_retenues, rendu: (o) => nombre(o.resume.nb_retenues) },
          { cle: "ko", titre: "KO", num: true, valeur: (o) => o.resume.nb_ko, rendu: (o) => o.resume.nb_ko == null ? "—" : o.resume.nb_ko ? <span className="font-semibold text-rose-600">{o.resume.nb_ko}</span> : "0" },
        ]} />
    </>
  );
}

export function RejetsNouveau() {
  const { data: banques = [] } = useBanques();
  const nav = useNavigate();
  const toast = useToast();
  const { libelleEnv } = useSession();
  const [fichiers, setFichiers] = useState<{ f: File; banque: string; dates: string[]; bqb: boolean | null }[]>([]);
  const [envoi, setEnvoi] = useState(false);
  // Dates des colonnes 3 et 4 de la première ligne (l'échéance est la colonne 4, la colonne 3 chez BQB)
  const lireDates = (f: File) => f.slice(0, 4096).text().then((t) => {
    const cols = (t.split(/\r?\n/).find((x) => x.trim()) || "").split(";").map((c) => c.replace(/"/g, "").trim());
    return [cols[2], cols[3]].map((c) => /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(c || "")).map((m) => (m ? `${m[3]}-${m[2]}-${m[1]}` : ""));
  }).catch(() => ["", ""]);
  const ajouter = async (fs: File[]) => {
    const nouveaux = await Promise.all(fs.filter((f) => !fichiers.some((x) => x.f.name === f.name))
      .map(async (f) => {
        const dates = await lireDates(f);
        // Format BQB reconnu au contenu : échéance (col. 3) antérieure à la date de rejet (col. 4)
        const bqb = dates[0] && dates[1] && dates[0] !== dates[1] ? dates[0] < dates[1] : null;
        return { f, dates, bqb, banque: detecter(f.name, banques) || (bqb ? "BQB" : "") };
      }));
    setFichiers((l) => [...l, ...nouveaux]);
  };
  const echeanceDe = (x: { banque: string; dates: string[] }) => (x.banque === "BQB" ? x.dates[0] : x.dates[1]);
  const doublons = new Set(fichiers.map((x) => x.banque).filter((b, i, a) => b && a.indexOf(b) !== i));
  const incoherent = (x: { banque: string; bqb: boolean | null }) => x.bqb !== null && !!x.banque && (x.banque === "BQB") !== x.bqb;
  const pret = fichiers.length && fichiers.every((x) => x.banque && !incoherent(x)) && !doublons.size;
  const envoyer = async () => {
    setEnvoi(true);
    try {
      const op = await post("/api/rejets/preparer", { fichiers: await Promise.all(fichiers.map(async (x) => ({ nom: x.f.name, banque: x.banque, contenu: await lireEnBase64(x.f) }))) });
      nav(`/rejets/${op.id}`);
    } catch (e: any) { toast("erreur", "Import impossible", e.message); }
    finally { setEnvoi(false); }
  };
  return (
    <>
      <EnTete icone={<FileWarning className="h-5 w-5" />} titre="Importer des rejets" sousTitre={`Les fichiers sont convertis et contrôlés avant toute intégration · ${libelleEnv()}`} />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Carte titre="Fichiers des banques">
            <Depot multiple accept=".txt,.csv" titre="Déposez les fichiers de rejet" texte="Un fichier par banque · la banque et l'échéance sont lues automatiquement" onFichiers={ajouter} />
            {fichiers.length > 0 && (
              <ul className="mt-4 space-y-2">
                {fichiers.map((x, i) => (
                  <motion.li key={x.f.name} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="flex flex-wrap items-center gap-3 rounded-xl border border-ink-200 px-4 py-3 dark:border-ink-700">
                    <FileText className="h-5 w-5 text-brand-500" />
                    <div className="min-w-0 flex-1"><div className="truncate text-[13.5px] font-semibold">{x.f.name}</div><div className="text-[12px] text-ink-500">{(x.f.size / 1024).toFixed(1)} Ko{x.banque && echeanceDe(x) ? ` · échéance du ${dateFr(echeanceDe(x))}` : ""}</div></div>
                    <select className="input h-9 w-48" value={x.banque} onChange={(e) => setFichiers((l) => l.map((y, j) => (j === i ? { ...y, banque: e.target.value } : y)))}>
                      <option value="">— Choisir la banque —</option>
                      {banques.map((b) => <option key={b.code} value={b.code}>{b.libelle}</option>)}
                    </select>
                    {!x.banque && <Badge ton="alerte">Banque à choisir</Badge>}
                    {x.bqb && x.banque === "BQB" && <Badge ton="marque">Format BQB reconnu</Badge>}
                    {incoherent(x) && <Badge ton="erreur">{x.bqb ? "Format BQB : choisir Banque B" : "Pas au format BQB"}</Badge>}
                    {doublons.has(x.banque) && <Badge ton="erreur">Banque en double</Badge>}
                    <button onClick={() => setFichiers((l) => l.filter((_, j) => j !== i))} className="rounded-lg p-1.5 text-ink-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/10" aria-label="Retirer"><Trash2 className="h-4 w-4" /></button>
                  </motion.li>
                ))}
              </ul>
            )}
            <div className="mt-5 flex justify-end"><Bouton taille="lg" disabled={!pret} chargement={envoi} icone={<ArrowRight className="h-4 w-4" />} onClick={envoyer}>Convertir et contrôler</Bouton></div>
          </Carte>
        </div>
        <Carte titre="Conversion appliquée">
          <ul className="space-y-3 text-[13.5px]">
            <li className="flex gap-2.5"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" /><span>Montant en centimes, sans séparateur <span className="font-mono text-[12px] text-ink-500">86506.62 → 8650662</span></span></li>
            <li className="flex gap-2.5"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />Guillemets retirés</li>
            <li className="flex gap-2.5"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" /><span>Code client sur 6 chiffres <span className="font-mono text-[12px] text-ink-500">5607 → 005607</span></span></li>
            <li className="flex gap-2.5"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />Contrôle des dates, montants et doublons</li>
            <li className="flex gap-2.5"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" /><span>BQB : échéance et date de rejet remises dans l'ordre, « ; » final ignoré</span></li>
          </ul>
          <div className="mt-5"><Alerte ton="info">Identique à la moulinette Access, vérifié sur le fichier BQD.</Alerte></div>
        </Carte>
      </div>
    </>
  );
}

export function RejetsDetail() {
  const { id } = useParams();
  const { data: op, isLoading, error } = useOperation(id);
  const { peut } = useSession();
  const toast = useToast();
  const qc = useQueryClient();
  const banques = op?.resume.banques || [];
  const [banque, setBanque] = useState("");
  const code = banque || banques[0]?.code;
  const { data: lignes } = useDonnees<any[]>(id, `lignes_${code}`, !!code);
  const fini = op && ["termine", "termine_alerte"].includes(op.statut);
  const { data: ko } = useDonnees<any[]>(id, "ko", !!fini);
  const [confirm, setConfirm] = useState(false);
  const [ecraser, setEcraser] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [filtreKo, setFiltreKo] = useState("tous");
  const koFiltres = useMemo(() => (ko || []).filter((k) => filtreKo === "tous" || k.banque === filtreKo).map((k, i) => ({ ...k, __i: i })), [ko, filtreKo]);
  if (isLoading) return <ChargementPage />;
  if (error || !op) return <Introuvable />;
  const r = op.resume;
  const attente = op.statut === "attente_validation";
  const cols: Colonne<any>[] = [
    { cle: "num", titre: "Ligne", num: true },
    { cle: "niveau", titre: "Statut", rendu: (l) => <Badge ton={l.niveau === "ok" ? "succes" : l.niveau === "alerte" ? "alerte" : "erreur"}>{l.niveau === "ok" ? "OK" : l.niveau === "alerte" ? "À vérifier" : "Écartée"}</Badge> },
    { cle: "client", titre: "Client", rendu: (l) => <span className="font-mono text-[12.5px]">{l.client}</span> },
    { cle: "contrat", titre: "Contrat", rendu: (l) => <span className="font-mono text-[12.5px]">{l.contrat}</span> },
    { cle: "montant", titre: "Montant", num: true, rendu: (l) => montant(l.montant) },
    { cle: "avant", titre: "Fichier banque", rendu: (l) => <span className="font-mono text-[11.5px] text-ink-500">{l.avant}</span> },
    { cle: "apres", titre: "Fichier intégré", rendu: (l) => <span className="font-mono text-[11.5px] text-emerald-700 dark:text-emerald-400">{l.apres}</span> },
    { cle: "anomalies", titre: "Remarque", valeur: (l) => l.anomalies.join(" · "), rendu: (l) => <span className="text-[12.5px] text-ink-500">{l.anomalies.join(" · ")}</span> },
  ];
  const lancer = async () => {
    setEnvoi(true);
    try { await post(`/api/rejets/${op.id}/lancer`, { ecraser }); setConfirm(false); toast("succes", "Intégration des rejets lancée"); qc.invalidateQueries({ queryKey: ["operation", id] }); }
    catch (e: any) { toast("erreur", "Lancement impossible", e.message); }
    finally { setEnvoi(false); }
  };
  return (
    <>
      <EnteteOperation op={op} retour="/rejets" actions={<Telechargement op={op} />} />
      <Carte className="mb-6"><Chronologie etapes={op.etapes} /></Carte>
      {op.statut === "echec" && <div className="mb-6"><Alerte ton="erreur" titre="L'intégration a échoué">{op.erreur}</Alerte></div>}

      {fini && (
        <div className="mb-6 grid gap-4 sm:grid-cols-3">
          <Kpi libelle="Rejets intégrés" valeur={nombre(r.nb_ok)} detail={`Échéance du ${dateFr(op.parametres.echeance)}`} icone={<CheckCircle2 className="h-5 w-5" />} ton="succes" />
          <Kpi libelle="Lignes KO" valeur={nombre(r.nb_ko)} detail={r.nb_ko ? "À traiter avec la DF" : "Aucune"} icone={<XCircle className="h-5 w-5" />} ton={r.nb_ko ? "erreur" : "succes"} />
          <Kpi libelle="Banques" valeur={banques.length} detail={banques.map((b: any) => b.libelle).join(" · ")} icone={<FileWarning className="h-5 w-5" />} ton="accent" />
        </div>
      )}
      {fini && (
        <Carte className="mb-6" titre={`Lignes KO (${nombre(ko?.length || 0)})`} sousTitre="Rejets que Cassiopae n'a pas pu intégrer."
          action={<Segments valeur={filtreKo} onChange={setFiltreKo} options={[{ v: "tous", l: "Toutes" }, ...banques.filter((b: any) => b.nb_ko).map((b: any) => ({ v: b.libelle, l: b.code, n: b.nb_ko }))]} />}>
          {!ko?.length ? <div className="flex items-center gap-2 py-6 text-[14px] text-emerald-700 dark:text-emerald-400"><CheckCircle2 className="h-5 w-5" />Toutes les lignes ont été intégrées.</div> : (
            <Tableau lignes={koFiltres} cleLigne={(k) => k.__i} parPage={50} colonnes={[
              { cle: "banque", titre: "Banque" },
              { cle: "client", titre: "Client", rendu: (k) => <span className="font-mono text-[12.5px] font-semibold">{k.client}</span> },
              { cle: "contrat", titre: "Contrat", rendu: (k) => <span className="font-mono text-[12.5px] font-semibold">{k.contrat}</span> },
              { cle: "motif", titre: "Motif", rendu: (k) => <span className="text-rose-700 dark:text-rose-300">{k.motif}</span> },
              { cle: "identifiant", titre: "Identifiant (log)", rendu: (k) => <span className="font-mono text-[12px] text-ink-500">{k.identifiant}</span> },
            ]} />
          )}
          <div className="mt-4"><Fichiers op={op} /></div>
        </Carte>
      )}

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {banques.map((b: any) => (
          <button key={b.code} onClick={() => setBanque(b.code)}
            className={`card p-5 text-left transition hover:-translate-y-0.5 hover:shadow-lift ${code === b.code ? "ring-2 ring-brand-500" : ""}`}>
            <div className="flex items-center justify-between"><span className="text-[15px] font-semibold">{b.libelle}</span>
              {b.statut === "echec" ? <Badge ton="erreur">Échec</Badge> : b.statut === "integre" ? (b.nb_ko ? <Badge ton="alerte">{b.nb_ko} KO</Badge> : <Badge ton="succes">Intégré</Badge>) : <Badge ton="neutre">{b.code}</Badge>}</div>
            <div className="mt-1 truncate text-[12.5px] text-ink-500">{b.source}</div>
            <div className="tnum mt-3 flex items-end justify-between">
              <span className="text-[22px] font-semibold">{nombre(b.nb_retenues)}<span className="ml-1 text-[13px] font-normal text-ink-500">ligne(s)</span></span>
              <span className="text-[13px] text-ink-500">{montant(b.total)}</span>
            </div>
            {(b.nb_erreurs > 0 || b.nb_alertes > 0) && <div className="mt-2 flex gap-2">{b.nb_erreurs > 0 && <Badge ton="erreur">{b.nb_erreurs} écartée(s)</Badge>}{b.nb_alertes > 0 && <Badge ton="alerte">{b.nb_alertes} à vérifier</Badge>}</div>}
            {b.a_confirmer && <div className="mt-2 flex items-center gap-1.5 text-[12px] text-amber-700 dark:text-amber-400"><AlertTriangle className="h-3.5 w-3.5" />Règle de conversion à confirmer</div>}
          </button>
        ))}
      </div>
      {code && (
        <Carte titre={`Conversion · ${banques.find((b: any) => b.code === code)?.libelle}`} sousTitre="Avant / après, ligne par ligne">
          <Tableau lignes={lignes || []} colonnes={cols} cleLigne={(l) => l.num} parPage={100} />
        </Carte>
      )}
      {attente && peut("rejets.executer") && (
        <div className="sticky bottom-4 z-20 mt-6 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-ink-200 bg-white/90 px-5 py-4 shadow-2xl backdrop-blur-xl dark:border-ink-700 dark:bg-ink-900/90">
          <div><div className="tnum text-[15px] font-semibold">{pluriel(r.nb_retenues, "rejet")} à intégrer · {montant(r.total)}</div>
            <div className="text-[12.5px] text-ink-500">{pluriel(banques.length, "banque")}{r.nb_erreurs ? ` · ${r.nb_erreurs} ligne(s) écartée(s)` : ""}</div></div>
          <Bouton taille="lg" icone={<Play className="h-4 w-4" />} disabled={!r.nb_retenues} onClick={() => setConfirm(true)}>Valider et intégrer</Bouton>
        </div>
      )}
      <div className="mt-6"><Console texte={op.log} ouverte={op.statut === "en_cours" || op.statut === "echec"} /></div>
      <Fenetre ouverte={confirm} onClose={() => setConfirm(false)} titre="Intégrer les rejets ?"
        pied={<><Bouton variante="secondaire" onClick={() => setConfirm(false)}>Annuler</Bouton><Bouton chargement={envoi} onClick={lancer} icone={<Play className="h-4 w-4" />}>Intégrer</Bouton></>}>
        <p className="text-[14px]">Le batch <b>BatchImpPaymentFile</b> sera lancé pour chaque banque, l'une après l'autre : {banques.map((b: any) => b.libelle).join(", ")}.</p>
        <label className="mt-4 flex items-start gap-2.5 text-[13px] text-ink-600 dark:text-ink-300">
          <input type="checkbox" className="mt-0.5 h-4 w-4 accent-brand-600" checked={ecraser} onChange={(e) => setEcraser(e.target.checked)} />Réintégration : ignorer un traitement déjà fait pour cette échéance.
        </label>
      </Fenetre>
    </>
  );
}
