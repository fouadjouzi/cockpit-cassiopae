import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Filter, Plus, Receipt, RotateCcw, Save, ShieldCheck, Trash2, UserCheck, Users } from "lucide-react";
import { api, post, put } from "@/lib/api";
import { dateFr, isoJour, nombre, pluriel } from "@/lib/format";
import { useSession } from "@/lib/session";
import { Alerte, Badge, Bouton, Carte, EnTete, Fenetre, Interrupteur, Kpi, Segments, Vide } from "@/components/ui";
import { useToast } from "@/components/ui/toast";
import { Tableau, type Colonne } from "@/components/Tableau";
import { ChargementPage, Chronologie, Console, EnteteOperation, Historique, Introuvable, Telechargement, useDonnees, useOperation } from "@/components/Operation";
import { TableCassiopae } from "./Effets";

interface Filtre { id?: string; libelle: string; colonne: string; operateur: string; valeur: string; actif: boolean }
interface Meta { operateurs: Record<string, string>; double_validation: boolean; filtres: Filtre[] }
const useMeta = () => useQuery({ queryKey: ["facturation-meta"], queryFn: () => api<Meta>("/api/facturation/meta") });
const COLONNES = ["DOSNUM", "DOSAVENANT", "TPGCODE", "TACCODE", "DOSPOOL", "DOSETAT", "MANID", "ACTCODE", "ROLCODE", "FACID", "DEVCODE", "POOL_REEL",
  "FIRMTFORFAITACQUIS", "DACFLAGIRNONREVERSE", "JALCODE", "DACDELAIA", "DACDELAIE", "DACTYPEDELAI", "FIRFLAGFACSEPARE", "FIRFLAGCHQ"];

export function FacturationListe() {
  const { peut } = useSession();
  const nav = useNavigate();
  return (
    <>
      <EnTete icone={<Receipt className="h-5 w-5" />} titre="Facturation des IR" sousTitre="Liste à facturer, filtres métier, double validation et batch de facturation."
        action={<>
          {peut("facturation.regler") && <Bouton variante="secondaire" icone={<Filter className="h-4 w-4" />} onClick={() => nav("/facturation/filtres")}>Filtres métier</Bouton>}
          {peut("facturation.preparer") && <Bouton icone={<Plus className="h-4 w-4" />} onClick={() => nav("/facturation/nouveau")}>Préparer une facturation</Bouton>}
        </>} />
      <Historique module="facturation" chemin="/facturation" vide={<Vide icone={<Receipt className="h-6 w-6" />} titre="Aucune facturation" texte="Le calcul des IR de fin de mois apparaîtra aussi ici." />}
        colonnes={[
          { cle: "nb", titre: "À facturer", num: true, valeur: (o) => o.resume.nb, rendu: (o) => nombre(o.resume.nb) },
          { cle: "ret", titre: "Retenues", num: true, valeur: (o) => o.resume.nb_retenues, rendu: (o) => (o.resume.nb_retenues == null ? "—" : nombre(o.resume.nb_retenues)) },
          { cle: "fac", titre: "Factures", num: true, valeur: (o) => o.resume.nb_factures, rendu: (o) => (o.resume.nb_factures == null ? "—" : nombre(o.resume.nb_factures)) },
        ]} />
    </>
  );
}

export function FacturationNouveau() {
  const nav = useNavigate();
  const toast = useToast();
  const { data: meta } = useMeta();
  const { libelleEnv } = useSession();
  const auj = new Date();
  const [date, setDate] = useState(isoJour(new Date(auj.getFullYear(), auj.getMonth() + 1, 0)));
  const [envoi, setEnvoi] = useState(false);
  const actifs = (meta?.filtres || []).filter((f) => f.actif);
  return (
    <>
      <EnTete icone={<Receipt className="h-5 w-5" />} titre="Préparer une facturation IR" sousTitre={`Rien n'est modifié dans Cassiopae à cette étape · ${libelleEnv()}`} />
      <div className="grid gap-6 lg:grid-cols-3">
        <Carte className="lg:col-span-2" titre="Date de facturation">
          <input type="date" className="input w-56" value={date} onChange={(e) => setDate(e.target.value)} />
          <p className="mt-2 text-[13px] text-ink-500">Le cockpit liste ce que le batch va facturer à cette date (« Savoir ce que le batch va facturer »), puis applique les filtres métier.</p>
          <div className="mt-6 flex justify-end">
            <Bouton taille="lg" chargement={envoi} icone={<Receipt className="h-4 w-4" />} onClick={async () => {
              setEnvoi(true);
              try { const op = await post("/api/facturation/preparer", { date_facturation: date }); nav(`/facturation/${op.id}`); }
              catch (e: any) { toast("erreur", "Préparation impossible", e.message); }
              finally { setEnvoi(false); }
            }}>Extraire la liste</Bouton>
          </div>
        </Carte>
        <Carte titre="Filtres métier actifs" action={<Badge ton={actifs.length ? "marque" : "neutre"}>{actifs.length}</Badge>}>
          {actifs.length ? <ul className="space-y-2 text-[13.5px]">{actifs.map((f) => <li key={f.id} className="flex gap-2"><Filter className="mt-0.5 h-4 w-4 shrink-0 text-brand-500" />{f.libelle}</li>)}</ul>
            : <p className="text-[13.5px] text-ink-500">Aucun filtre actif : toutes les factures de la liste seront proposées.</p>}
          {meta?.double_validation && <div className="mt-5"><Alerte ton="info" titre="Double validation" icone={<Users className="h-4 w-4" />}>Une autre personne devra valider avant le lancement.</Alerte></div>}
        </Carte>
      </div>
    </>
  );
}

export function FacturationDetail() {
  const { id } = useParams();
  const { data: op, isLoading, error } = useOperation(id);
  const { moi, peut } = useSession();
  const { data: meta } = useMeta();
  const toast = useToast();
  const qc = useQueryClient();
  const { data: lignes } = useDonnees<any[]>(id, "lignes", !!op);
  const fini = op && ["termine", "termine_alerte"].includes(op.statut);
  const { data: factures } = useDonnees<any>(id, "factures", !!fini);
  const [exclus, setExclus] = useState<Set<string | number>>(new Set());
  const [filtre, setFiltre] = useState("tous");
  const [confirm, setConfirm] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  useEffect(() => setExclus(new Set()), [id]);
  const selection = useMemo(() => new Set((lignes || []).filter((l) => !l.exclu_par && !exclus.has(l._id)).map((l) => l._id)), [lignes, exclus]);
  if (isLoading) return <ChargementPage />;
  if (error || !op) return <Introuvable />;
  const r = op.resume;
  const memePersonne = meta?.double_validation && op.cree_par === moi?.login;
  const visibles = (lignes || []).filter((l) => filtre === "tous" || (filtre === "retenues" ? selection.has(l._id) : !selection.has(l._id)));
  const cols: Colonne<any>[] = [
    { cle: "statut", titre: "Statut", valeur: (l) => l.exclu_par || "", rendu: (l) => (l.exclu_par ? <Badge ton="neutre">Filtre : {l.exclu_par}</Badge> : selection.has(l._id) ? <Badge ton="succes">Retenue</Badge> : <Badge ton="alerte">Écartée</Badge>) },
    ...["FACID", "DOSNUM", "ACTCODE", "TPGCODE", "TACCODE", "DOSETAT", "DOSPOOL", "DEVCODE", "JALCODE"].map((c) => ({ cle: c, titre: c, rendu: (l: any) => <span className="font-mono text-[12.5px]">{l[c] ?? ""}</span> })),
  ];
  const valider = async () => {
    setEnvoi(true);
    try {
      await post(`/api/facturation/${op.id}/valider`, { exclus: (lignes || []).filter((l) => !l.exclu_par && !selection.has(l._id)).map((l) => l._id) });
      setConfirm(false); toast("succes", "Facturation lancée"); qc.invalidateQueries({ queryKey: ["operation", id] });
    } catch (e: any) { toast("erreur", "Validation impossible", e.message); }
    finally { setEnvoi(false); }
  };
  const restaurer = async () => {
    try { const x = await post(`/api/facturation/${op.id}/restaurer`); toast("succes", `${nombre(x.restaurees)} facture(s) remise(s) hors différé`); qc.invalidateQueries({ queryKey: ["operation", id] }); }
    catch (e: any) { toast("erreur", "Restauration impossible", e.message); }
  };
  return (
    <>
      <EnteteOperation op={op} retour="/facturation" actions={<>
        <Telechargement op={op} />
        {fini && peut("facturation.valider") && r.nb_differees > 0 && !r.restaure_le && <Bouton variante="secondaire" icone={<RotateCcw className="h-4 w-4" />} onClick={restaurer}>Restaurer les différées</Bouton>}
      </>} />
      <Carte className="mb-6"><Chronologie etapes={op.etapes} /></Carte>
      {op.statut === "echec" && <div className="mb-6"><Alerte ton="erreur" titre="Échec">{op.erreur}</Alerte></div>}
      {op.type === "calcul" ? (
        <Alerte ton={op.statut === "termine" ? "succes" : "info"} titre={r.message || "Calcul des IR"}>Préparez ensuite la facturation à partir de cette liste.</Alerte>
      ) : (<>
        <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Kpi libelle="À facturer (liste)" valeur={nombre(r.nb)} detail={`au ${dateFr(op.parametres.date_facturation)}`} icone={<Receipt className="h-5 w-5" />} />
          <Kpi libelle="Écartées par les filtres" valeur={nombre(r.nb_exclues_filtres)} detail={(r.filtres || []).join(" · ") || "aucun filtre actif"} icone={<Filter className="h-5 w-5" />} ton="accent" />
          <Kpi libelle="Retenues" valeur={nombre(fini ? r.nb_retenues : selection.size)} detail={`table ${op.parametres.table}`} icone={<UserCheck className="h-5 w-5" />} ton="succes" />
          <Kpi libelle={fini ? "Factures générées" : "Mises en différé"} valeur={fini ? nombre(r.nb_factures) : "après validation"} detail={fini ? `${nombre(r.nb_differees)} FACIR mises en différé${r.restaure_le ? " (restaurées)" : ""}` : "FIRFLAGDIFFERE = 1, restaurable"} icone={<ShieldCheck className="h-5 w-5" />} ton={fini && r.ecart ? "alerte" : "marque"} />
        </div>
        {fini && factures && <Carte className="mb-6" titre={`Factures IR générées (${nombre(factures.lignes.length)})`}><TableCassiopae bloc={factures} vide="Aucune facture." /></Carte>}
        <Carte titre="Liste à facturer" sousTitre={op.statut === "attente_validation" ? "Décochez une facture pour l'écarter." : undefined}>
          <Tableau lignes={visibles} colonnes={cols} cleLigne={(l) => l._id} parPage={100} selection={op.statut === "attente_validation" ? selection : undefined}
            onSelection={(s) => setExclus(new Set((lignes || []).filter((l) => !l.exclu_par && !s.has(l._id)).map((l) => l._id)))}
            desactivee={(l) => !!l.exclu_par}
            filtres={<Segments valeur={filtre} onChange={setFiltre} options={[{ v: "tous", l: "Toutes", n: lignes?.length }, { v: "retenues", l: "Retenues", n: selection.size }, { v: "ecartees", l: "Écartées" }]} />} />
        </Carte>
      </>)}
      {op.statut === "attente_validation" && (
        <div className="sticky bottom-4 z-20 mt-6 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-ink-200 bg-white/90 px-5 py-4 shadow-2xl backdrop-blur-xl dark:border-ink-700 dark:bg-ink-900/90">
          <div><div className="tnum text-[15px] font-semibold">{pluriel(selection.size, "facture")} à facturer</div>
            <div className="text-[12.5px] text-ink-500">Préparée par {op.cree_par_nom || op.cree_par}{memePersonne ? " · la validation doit être faite par une autre personne" : ""}</div></div>
          {peut("facturation.valider") && !memePersonne ? <Bouton taille="lg" icone={<ShieldCheck className="h-4 w-4" />} disabled={!selection.size} onClick={() => setConfirm(true)}>Valider et facturer</Bouton>
            : <Badge ton="alerte"><Users className="h-3.5 w-3.5" />En attente d'un valideur</Badge>}
        </div>
      )}
      <div className="mt-6"><Console texte={op.log} ouverte={op.statut === "en_cours" || op.statut === "echec"} /></div>
      <Fenetre ouverte={confirm} onClose={() => setConfirm(false)} titre="Valider la facturation ?"
        pied={<><Bouton variante="secondaire" onClick={() => setConfirm(false)}>Annuler</Bouton><Bouton chargement={envoi} onClick={valider} icone={<ShieldCheck className="h-4 w-4" />}>Valider et lancer</Bouton></>}>
        <ol className="list-decimal space-y-2 pl-5 text-[14px]">
          <li>La table <b>{op.parametres.table}</b> reçoit les {nombre(selection.size)} FACID retenus.</li>
          <li>Les autres FACIR non calculées passent en différé (liste sauvegardée, restaurable).</li>
          <li>FIRFLAGFACSEPARE = 1 pour les retenues, puis le batch de facturation est lancé.</li>
          <li>Les factures générées sont extraites et comparées à la liste.</li>
        </ol>
      </Fenetre>
    </>
  );
}

export function FacturationFiltres() {
  const { data: meta, isLoading } = useMeta();
  const [liste, setListe] = useState<Filtre[]>([]);
  const [envoi, setEnvoi] = useState(false);
  const toast = useToast();
  const qc = useQueryClient();
  useEffect(() => { if (meta) setListe(meta.filtres); }, [meta]);
  if (isLoading || !meta) return <ChargementPage />;
  const maj = (i: number, v: Partial<Filtre>) => setListe((l) => l.map((f, j) => (j === i ? { ...f, ...v } : f)));
  const sansValeur = (op: string) => op === "vide" || op === "non_vide";
  return (
    <>
      <EnTete icone={<Filter className="h-5 w-5" />} titre="Filtres métier de la facturation" sousTitre="Une facture qui répond à un filtre actif est écartée de la liste. Modifiable sans toucher au code."
        action={<Bouton chargement={envoi} icone={<Save className="h-4 w-4" />} onClick={async () => {
          setEnvoi(true);
          try { await put("/api/facturation/filtres", liste); toast("succes", "Filtres enregistrés"); qc.invalidateQueries({ queryKey: ["facturation-meta"] }); }
          catch (e: any) { toast("erreur", "Enregistrement impossible", e.message); }
          finally { setEnvoi(false); }
        }}>Enregistrer</Bouton>} />
      <Carte>
        <div className="space-y-3">
          {liste.map((f, i) => (
            <div key={f.id || i} className="grid items-center gap-3 rounded-2xl border border-ink-200 p-4 dark:border-ink-700 lg:grid-cols-[auto_1.4fr_1fr_1fr_1.2fr_auto]">
              <Interrupteur actif={f.actif} onChange={(v) => maj(i, { actif: v })} libelle="Actif" />
              <input className="input" placeholder="Libellé (ex. Exclure les dossiers résiliés)" value={f.libelle} onChange={(e) => maj(i, { libelle: e.target.value })} />
              <select className="input" value={f.colonne} onChange={(e) => maj(i, { colonne: e.target.value })}>
                {!COLONNES.includes(f.colonne) && <option value={f.colonne}>{f.colonne || "— colonne —"}</option>}
                {COLONNES.map((c) => <option key={c}>{c}</option>)}
              </select>
              <select className="input" value={f.operateur} onChange={(e) => maj(i, { operateur: e.target.value })}>
                {Object.entries(meta.operateurs).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
              <input className="input" disabled={sansValeur(f.operateur)} placeholder={["dans", "hors"].includes(f.operateur) ? "valeurs séparées par des virgules" : "valeur"} value={f.valeur} onChange={(e) => maj(i, { valeur: e.target.value })} />
              <button onClick={() => setListe((l) => l.filter((_, j) => j !== i))} className="justify-self-end rounded-lg p-2 text-ink-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/10" aria-label="Supprimer"><Trash2 className="h-4 w-4" /></button>
            </div>
          ))}
          {!liste.length && <Vide icone={<Filter className="h-6 w-6" />} titre="Aucun filtre" texte="Toutes les factures de la liste seront proposées." />}
        </div>
        <Bouton className="mt-4" variante="secondaire" icone={<Plus className="h-4 w-4" />} onClick={() => setListe((l) => [...l, { libelle: "", colonne: "DOSETAT", operateur: "dans", valeur: "", actif: true }])}>Ajouter un filtre</Bouton>
      </Carte>
    </>
  );
}
