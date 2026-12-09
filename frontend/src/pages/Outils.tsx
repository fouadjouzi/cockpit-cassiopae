import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import {
  Building, Copy, Eraser, History, KeyRound, Lock, Play, Search, ShieldOff, Unlock, UserPlus, Users, Wrench, FolderKanban,
} from "lucide-react";
import { api, lireEnBase64, post } from "@/lib/api";
import { isoJour, nombre, pluriel, relatif } from "@/lib/format";
import { useSession } from "@/lib/session";
import type { Operation } from "@/lib/types";
import { Alerte, Badge, Bouton, Carte, Champ, EnTete, Fenetre, Kpi, Segments, StatutBadge, Vide } from "@/components/ui";
import { useToast } from "@/components/ui/toast";
import { Depot } from "@/components/Depot";
import { Tableau } from "@/components/Tableau";
import { ChargementPage, Chronologie, Console, EnteteOperation, Introuvable, Telechargement, useDonnees, useOperation, useOperations } from "@/components/Operation";

interface Compte { UTICODE: string; UTINOM: string; UTIPRENOM: string; INACTIF: boolean; VERROUILLE: boolean }

/* ------------------------------------------------------------------ comptes Cassiopae */
function Comptes() {
  const [q, setQ] = useState("");
  const [rech, setRech] = useState("");
  const toast = useToast();
  const qc = useQueryClient();
  const { data = [], isFetching } = useQuery({ queryKey: ["comptes", rech], queryFn: () => api<Compte[]>(`/api/outils/comptes?q=${encodeURIComponent(rech)}`), enabled: rech.length >= 2 });
  const [creation, setCreation] = useState(false);
  const [mdp, setMdp] = useState<{ code: string; mdp: string } | null>(null);
  const [agence, setAgence] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ code: string; action: "desactiver" | "reactiver" } | null>(null);
  useEffect(() => { const t = setTimeout(() => setRech(q.trim()), 300); return () => clearTimeout(t); }, [q]);
  const action = async (chemin: string, ok: string) => {
    try {
      const r = await post(chemin);
      const op: Operation = r.operation || r;
      if (op.statut === "echec") toast("erreur", "Échec", op.erreur || "");
      else toast("succes", ok);
      qc.invalidateQueries({ queryKey: ["comptes"] });
      return r;
    } catch (e: any) { toast("erreur", "Action impossible", e.message); }
  };
  return (
    <div className="grid gap-6 xl:grid-cols-3">
      <Carte className="xl:col-span-2" titre="Comptes utilisateurs Cassiopae" action={<Bouton taille="sm" icone={<UserPlus className="h-4 w-4" />} onClick={() => setCreation(true)}>Créer un compte</Bouton>}>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
          <input className="input h-11 pl-10" placeholder="Rechercher par code, nom ou prénom (2 caractères minimum)" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
        </div>
        <div className="mt-4 space-y-2">
          {rech.length < 2 && <Vide icone={<Users className="h-6 w-6" />} titre="Recherchez un utilisateur" texte="Pour le désactiver, réinitialiser son mot de passe ou lui affecter une agence." />}
          {rech.length >= 2 && !data.length && !isFetching && <div className="py-8 text-center text-[13.5px] text-ink-500">Aucun compte trouvé.</div>}
          {data.map((c) => (
            <div key={c.UTICODE} className="flex flex-wrap items-center gap-3 rounded-2xl border border-ink-200 px-4 py-3 transition hover:border-brand-300 dark:border-ink-700">
              <div className="grid h-10 w-10 place-items-center rounded-xl bg-brand-50 font-mono text-[12px] font-bold text-brand-700 dark:bg-brand-500/15 dark:text-brand-200">{c.UTICODE.slice(0, 2)}</div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2"><span className="font-mono text-[13.5px] font-semibold">{c.UTICODE}</span>
                  {c.INACTIF ? <Badge ton="erreur">Inactif</Badge> : c.VERROUILLE ? <Badge ton="alerte">Verrouillé</Badge> : <Badge ton="succes">Actif</Badge>}</div>
                <div className="text-[13px] text-ink-500">{c.UTIPRENOM} {c.UTINOM}</div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {!c.INACTIF && <Bouton taille="sm" variante="secondaire" icone={<KeyRound className="h-3.5 w-3.5" />} onClick={async () => {
                  const r = await action(`/api/outils/comptes/${c.UTICODE}/mot-de-passe`, "Mot de passe réinitialisé");
                  if (r?.mot_de_passe) setMdp({ code: c.UTICODE, mdp: r.mot_de_passe });
                }}>Mot de passe</Bouton>}
                <Bouton taille="sm" variante="secondaire" icone={<Building className="h-3.5 w-3.5" />} onClick={() => setAgence(c.UTICODE)}>Agences</Bouton>
                {c.INACTIF ? <Bouton taille="sm" variante="secondaire" icone={<Unlock className="h-3.5 w-3.5" />} onClick={() => setConfirm({ code: c.UTICODE, action: "reactiver" })}>Réactiver</Bouton>
                  : <Bouton taille="sm" variante="fantome" className="!text-rose-600" icone={<ShieldOff className="h-3.5 w-3.5" />} onClick={() => setConfirm({ code: c.UTICODE, action: "desactiver" })}>Désactiver</Bouton>}
              </div>
            </div>
          ))}
        </div>
      </Carte>
      <HistoriqueOutils />
      <CreationCompte ouverte={creation} onClose={() => setCreation(false)} />
      <AgencesCompte code={agence} onClose={() => setAgence(null)} />
      <Fenetre ouverte={!!mdp} onClose={() => setMdp(null)} titre={`Mot de passe provisoire · ${mdp?.code}`} pied={<Bouton onClick={() => setMdp(null)}>J'ai noté le mot de passe</Bouton>}>
        {mdp?.mdp === mdp?.code
          ? <Alerte ton="alerte" titre="Mot de passe provisoire = identifiant">Le mot de passe est l'identifiant Cassiopae ({mdp?.code}). L'utilisateur devra le changer à sa première connexion.</Alerte>
          : <Alerte ton="alerte" titre="Affiché une seule fois">Il n'est ni enregistré ni journalisé. Transmettez-le à l'utilisateur, qui devra le changer à sa première connexion.</Alerte>}
        <div className="mt-4 flex items-center gap-2 rounded-2xl bg-ink-900 px-5 py-4 dark:bg-black">
          <span className="flex-1 select-all font-mono text-[20px] tracking-wider text-accent-300">{mdp?.mdp}</span>
          <Bouton taille="sm" variante="secondaire" icone={<Copy className="h-3.5 w-3.5" />} onClick={() => { navigator.clipboard?.writeText(mdp?.mdp || ""); toast("succes", "Copié"); }}>Copier</Bouton>
        </div>
      </Fenetre>
      <Fenetre ouverte={!!confirm} onClose={() => setConfirm(null)} titre={confirm?.action === "desactiver" ? `Désactiver ${confirm?.code} ?` : `Réactiver ${confirm?.code} ?`}
        pied={<><Bouton variante="secondaire" onClick={() => setConfirm(null)}>Annuler</Bouton>
          <Bouton variante={confirm?.action === "desactiver" ? "danger" : "primaire"} onClick={async () => {
            if (confirm) await action(`/api/outils/comptes/${confirm.code}/${confirm.action}`, confirm.action === "desactiver" ? "Compte désactivé" : "Compte réactivé");
            setConfirm(null);
          }}>{confirm?.action === "desactiver" ? "Désactiver" : "Réactiver"}</Bouton></>}>
        <p className="text-[14px]">{confirm?.action === "desactiver" ? "Le compte sera marqué inactif et verrouillé : l'utilisateur ne pourra plus se connecter à Cassiopae." : "Le compte sera réactivé et déverrouillé."}</p>
      </Fenetre>
    </div>
  );
}

function CreationCompte({ ouverte, onClose }: { ouverte: boolean; onClose: () => void }) {
  const [v, setV] = useState({ nouveau: "", modele: "", nom: "", prenom: "" });
  const [envoi, setEnvoi] = useState(false);
  const toast = useToast();
  const qc = useQueryClient();
  return (
    <Fenetre ouverte={ouverte} onClose={onClose} titre="Créer un compte Cassiopae"
      pied={<><Bouton variante="secondaire" onClick={onClose}>Annuler</Bouton><Bouton chargement={envoi} icone={<UserPlus className="h-4 w-4" />} onClick={async () => {
        setEnvoi(true);
        try {
          const op: Operation = await post("/api/outils/comptes", v);
          if (op.statut === "echec") toast("erreur", "Création impossible", op.erreur || "");
          else { toast("succes", "Compte créé", op.resume.message); onClose(); setV({ nouveau: "", modele: "", nom: "", prenom: "" }); qc.invalidateQueries(); }
        } catch (e: any) { toast("erreur", "Création impossible", e.message); }
        finally { setEnvoi(false); }
      }}>Créer</Bouton></>}>
      <p className="mb-4 text-[13.5px] text-ink-500">Le nouveau compte reprend les droits (front et back) d'un compte modèle existant.</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <Champ libelle="Nouveau code"><input className="input font-mono uppercase" value={v.nouveau} onChange={(e) => setV({ ...v, nouveau: e.target.value.toUpperCase() })} placeholder="ex. LINAB" /></Champ>
        <Champ libelle="Compte modèle"><input className="input font-mono uppercase" value={v.modele} onChange={(e) => setV({ ...v, modele: e.target.value.toUpperCase() })} placeholder="ex. NABILAO" /></Champ>
        <Champ libelle="Nom"><input className="input" value={v.nom} onChange={(e) => setV({ ...v, nom: e.target.value })} /></Champ>
        <Champ libelle="Prénom"><input className="input" value={v.prenom} onChange={(e) => setV({ ...v, prenom: e.target.value })} /></Champ>
      </div>
    </Fenetre>
  );
}

function AgencesCompte({ code, onClose }: { code: string | null; onClose: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const { data: toutes = [] } = useQuery({ queryKey: ["agences"], queryFn: () => api<any[]>("/api/outils/agences"), enabled: !!code });
  const { data: siennes = [] } = useQuery({ queryKey: ["agences", code], queryFn: () => api<any[]>(`/api/outils/comptes/${code}/agences`), enabled: !!code });
  const [actid, setActid] = useState("");
  const [profil, setProfil] = useState("0");
  return (
    <Fenetre ouverte={!!code} onClose={onClose} titre={`Agences de ${code}`}>
      <div className="space-y-2">
        {siennes.length ? siennes.map((a) => (
          <div key={a.ACTID} className="flex items-center justify-between rounded-xl bg-ink-50 px-4 py-2.5 text-[13.5px] dark:bg-ink-850">
            <span className="font-semibold">{a.LIBELLE}</span><Badge ton={a.DEFAULTBRANCH === 0 ? "marque" : "neutre"}>{a.PROFIL}</Badge>
          </div>)) : <div className="py-3 text-[13.5px] text-ink-500">Aucune agence affectée.</div>}
      </div>
      <div className="mt-5 grid gap-3 border-t border-ink-100 pt-5 dark:border-ink-800 sm:grid-cols-[1fr_1fr_auto]">
        <select className="input" value={actid} onChange={(e) => setActid(e.target.value)}>
          <option value="">— Agence —</option>
          {toutes.filter((a) => !siennes.some((s) => s.ACTID === a.ACTID)).map((a) => <option key={a.ACTID} value={a.ACTID}>{a.LIBELLE}</option>)}
        </select>
        <select className="input" value={profil} onChange={(e) => setProfil(e.target.value)}>
          <option value="0">Profil validation</option><option value="1">Consultation et vérification</option>
        </select>
        <Bouton disabled={!actid} onClick={async () => {
          try {
            const op: Operation = await post(`/api/outils/comptes/${code}/agences`, { actid: Number(actid), profil: Number(profil) });
            op.statut === "echec" ? toast("erreur", "Affectation impossible", op.erreur || "") : toast("succes", "Agence affectée");
            setActid(""); qc.invalidateQueries({ queryKey: ["agences", code] });
          } catch (e: any) { toast("erreur", "Affectation impossible", e.message); }
        }}>Affecter</Bouton>
      </div>
    </Fenetre>
  );
}

function HistoriqueOutils() {
  const { data = [] } = useOperations("outils");
  const nav = useNavigate();
  return (
    <Carte titre="Dernières actions" pad={false} action={<History className="h-4 w-4 text-ink-400" />}>
      {!data.length ? <div className="px-6 py-6 text-[13.5px] text-ink-500">Aucune action pour l'instant.</div> : (
        <ul className="max-h-[520px] divide-y divide-ink-100 overflow-y-auto dark:divide-ink-800">
          {data.slice(0, 25).map((o) => (
            <li key={o.id}>
              <button onClick={() => nav(`/outils/${o.id}`)} className="w-full px-5 py-3 text-left transition hover:bg-ink-50 dark:hover:bg-ink-850">
                <div className="flex items-center justify-between gap-2"><span className="truncate text-[13.5px] font-semibold">{o.titre}</span><StatutBadge statut={o.statut} /></div>
                <div className="mt-0.5 truncate text-[12px] text-ink-500">{o.cree_par_nom || o.cree_par} · {relatif(o.cree_le)}</div>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Carte>
  );
}

/* ------------------------------------------------------------------ portefeuilles et caches */
function Portefeuilles() {
  const nav = useNavigate();
  const toast = useToast();
  const [date, setDate] = useState(isoJour(new Date()));
  const [envoi, setEnvoi] = useState(false);
  const { data = [] } = useOperations("outils");
  const liste = data.filter((o) => o.type === "portefeuilles");
  return (
    <div className="grid gap-6 xl:grid-cols-3">
      <Carte className="xl:col-span-2" titre="Affectation des responsables de portefeuille" sousTitre="Fichier de la Direction Commerciale : colonnes « Contrat » et « Responsable portefeuille »">
        <div className="mb-4 flex items-end gap-3"><Champ libelle="Date d'effet"><input type="date" className="input w-48" value={date} onChange={(e) => setDate(e.target.value)} /></Champ></div>
        {envoi ? <div className="py-14 text-center text-ink-500">Identification des responsables et contrôle des dossiers…</div> :
          <Depot accept=".xlsx,.xlsm" titre="Déposez le fichier Excel reçu" texte="Les noms sont reconnus quel que soit l'ordre nom / prénom ; les homonymes vous sont soumis" onFichiers={async (fs) => {
            if (!fs[0]) return;
            setEnvoi(true);
            try { const op = await post("/api/outils/portefeuilles/preparer", { nom: fs[0].name, contenu: await lireEnBase64(fs[0]), date_effet: date }); nav(`/outils/${op.id}`); }
            catch (e: any) { toast("erreur", "Fichier refusé", e.message); }
            finally { setEnvoi(false); }
          }} />}
      </Carte>
      <Carte titre="Fichiers traités" pad={false}>
        {!liste.length ? <div className="px-6 py-6 text-[13.5px] text-ink-500">Aucun fichier.</div> :
          <ul className="divide-y divide-ink-100 dark:divide-ink-800">{liste.slice(0, 15).map((o) => (
            <li key={o.id}><button onClick={() => nav(`/outils/${o.id}`)} className="w-full px-5 py-3 text-left hover:bg-ink-50 dark:hover:bg-ink-850">
              <div className="flex items-center justify-between gap-2"><span className="truncate text-[13.5px] font-semibold">{o.titre}</span><StatutBadge statut={o.statut} /></div>
              <div className="text-[12px] text-ink-500">{relatif(o.cree_le)}</div></button></li>))}</ul>}
      </Carte>
    </div>
  );
}

function Caches() {
  const toast = useToast();
  const nav = useNavigate();
  const { env, libelleEnv } = useSession();
  const [confirm, setConfirm] = useState(false);
  const { data = [] } = useOperations("outils");
  const derniers = data.filter((o) => o.type === "caches");
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Carte titre="Vider les caches Cassiopae">
        <p className="text-[14px] text-ink-600 dark:text-ink-300">Lance <span className="font-mono text-[12.5px]">CleanCache.bat</span> sur le serveur d'application, option 3 (front et back).</p>
        <div className="mt-5 flex items-center gap-3">
          <Bouton variante={env === "production" ? "danger" : "primaire"} icone={<Eraser className="h-4 w-4" />} onClick={() => setConfirm(true)}>Vider les caches · {libelleEnv()}</Bouton>
        </div>
        {derniers[0] && <p className="mt-4 text-[13px] text-ink-500">Dernier vidage {relatif(derniers[0].cree_le)} par {derniers[0].cree_par_nom || derniers[0].cree_par}.</p>}
      </Carte>
      <Alerte ton="info" titre="À savoir">Les utilisateurs connectés peuvent constater un ralentissement pendant quelques instants, le temps que les caches se reconstruisent.</Alerte>
      <Fenetre ouverte={confirm} onClose={() => setConfirm(false)} titre={`Vider les caches de ${libelleEnv()} ?`}
        pied={<><Bouton variante="secondaire" onClick={() => setConfirm(false)}>Annuler</Bouton><Bouton icone={<Eraser className="h-4 w-4" />} onClick={async () => {
          setConfirm(false);
          try { const op = await post("/api/outils/caches"); nav(`/outils/${op.id}`); } catch (e: any) { toast("erreur", "Lancement impossible", e.message); }
        }}>Vider</Bouton></>}>
        <p className="text-[14px]">Les caches front et back de Cassiopae seront vidés.</p>
      </Fenetre>
    </div>
  );
}

export function Outils() {
  const { peut } = useSession();
  const onglets = [
    ...(peut("outils.comptes") ? [{ v: "comptes", l: <><Users className="h-4 w-4" />Comptes</> }] : []),
    ...(peut("outils.portefeuilles") ? [{ v: "portefeuilles", l: <><FolderKanban className="h-4 w-4" />Portefeuilles</> }] : []),
    ...(peut("outils.caches") ? [{ v: "caches", l: <><Eraser className="h-4 w-4" />Caches</> }] : []),
  ];
  const [o, setO] = useState(() => { try { return sessionStorage.getItem("outils_onglet") || ""; } catch { return ""; } });
  const actif = onglets.some((x) => x.v === o) ? o : onglets[0]?.v;
  return (
    <>
      <EnTete icone={<Wrench className="h-5 w-5" />} titre="Outils Cassiopae" sousTitre="Les opérations courantes de la DSI, sans script SQL, toutes tracées."
        action={<Segments valeur={actif} onChange={(v) => { setO(v); try { sessionStorage.setItem("outils_onglet", v); } catch { /* */ } }} options={onglets} />} />
      {actif === "comptes" && <Comptes />}
      {actif === "portefeuilles" && <Portefeuilles />}
      {actif === "caches" && <Caches />}
    </>
  );
}

/* ------------------------------------------------------------------ détail d'une action / portefeuilles */
const STATUT_PF: Record<string, [any, string]> = {
  maj: ["marque", "Réaffectation"], creation: ["succes", "Nouvelle affectation"], deja: ["neutre", "Déjà affecté"], introuvable: ["erreur", "Dossier introuvable"],
  sans_utilisateur: ["alerte", "Responsable à choisir"], non_habilite: ["erreur", "Non habilité PORTFL"], invalide: ["erreur", "Ligne invalide"],
};

function Responsables({ op }: { op: Operation }) {
  const toast = useToast();
  const qc = useQueryClient();
  const { data = [], refetch } = useQuery({ queryKey: ["responsables", op.id, op.maj_le], queryFn: () => api<any[]>(`/api/outils/portefeuilles/${op.id}/responsables`) });
  const modifiable = op.statut === "attente_validation";
  return (
    <Carte titre="Responsables identifiés" sousTitre="Nom reçu → code Cassiopae. Choisissez le bon compte en cas d'homonymes ou de nom non reconnu.">
      <div className="grid gap-2.5 md:grid-cols-2">
        {data.map((n) => (
          <div key={n.nom} className={clsx("flex items-center gap-3 rounded-xl border px-4 py-2.5", !n.uticode ? "border-amber-300 bg-amber-50/60 dark:border-amber-500/30 dark:bg-amber-500/5" : "border-ink-200 dark:border-ink-700")}>
            <div className="min-w-0 flex-1"><div className="truncate text-[13.5px] font-semibold">{n.nom}</div><div className="text-[12px] text-ink-500">{pluriel(n.nb, "contrat")}</div></div>
            <select className="input h-9 w-48 font-mono text-[12.5px]" disabled={!modifiable} value={n.uticode || ""} onChange={async (e) => {
              try { await post(`/api/outils/portefeuilles/${op.id}/correspondance`, { nom: n.nom, uticode: e.target.value || null }); refetch(); qc.invalidateQueries({ queryKey: ["operation", op.id] }); qc.invalidateQueries({ queryKey: ["donnees", op.id] }); }
              catch (err: any) { toast("erreur", "Correction impossible", err.message); }
            }}>
              <option value="">— À choisir —</option>
              {n.candidats.map((c: any) => <option key={c.UTICODE} value={c.UTICODE}>{c.UTICODE} · {c.NOM}</option>)}
              {n.uticode && !n.candidats.some((c: any) => c.UTICODE === n.uticode) && <option value={n.uticode}>{n.uticode}</option>}
            </select>
            {n.uticode && !n.habilite && <Badge ton="erreur"><Lock className="h-3 w-3" />PORTFL</Badge>}
          </div>
        ))}
      </div>
    </Carte>
  );
}

export function OutilDetail() {
  const { id } = useParams();
  const { data: op, isLoading, error } = useOperation(id);
  const toast = useToast();
  const qc = useQueryClient();
  const pf = op?.type === "portefeuilles";
  const { data: lignes } = useDonnees<any[]>(id, "lignes", !!pf, op?.maj_le);
  const [filtre, setFiltre] = useState("tous");
  const [confirm, setConfirm] = useState(false);
  if (isLoading) return <ChargementPage />;
  if (error || !op) return <Introuvable />;
  const r = op.resume;
  return (
    <>
      <EnteteOperation op={op} retour="/outils" actions={<Telechargement op={op} />} />
      <Carte className="mb-6"><Chronologie etapes={op.etapes} /></Carte>
      {op.statut === "echec" && <div className="mb-6"><Alerte ton="erreur" titre="Échec">{op.erreur}</Alerte></div>}
      {!pf && op.statut !== "echec" && r.message && <Alerte ton={op.statut === "termine" ? "succes" : "info"} titre={r.message} />}
      {pf && (<>
        <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Kpi libelle="Contrats" valeur={nombre(r.nb)} detail={op.parametres.fichier} icone={<FolderKanban className="h-5 w-5" />} />
          <Kpi libelle="À affecter" valeur={nombre(r.a_faire)} detail={`${nombre(r.maj)} réaffectation(s) · ${nombre(r.creation)} création(s)`} icone={<Play className="h-5 w-5" />} ton="succes" />
          <Kpi libelle="Déjà en place" valeur={nombre(r.deja)} detail="aucune action" icone={<Users className="h-5 w-5" />} ton="accent" />
          <Kpi libelle="En anomalie" valeur={nombre(r.anomalies)} detail={`${r.introuvable} introuvable(s) · ${r.non_habilite} non habilité(s) · ${r.sans_utilisateur} à choisir`} icone={<Lock className="h-5 w-5" />} ton={r.anomalies ? "alerte" : "succes"} />
        </div>
        <div className="mb-6"><Responsables op={op} /></div>
        <Carte titre="Contrats" action={<Segments valeur={filtre} onChange={setFiltre} options={[{ v: "tous", l: "Tous", n: r.nb }, { v: "faire", l: "À affecter", n: r.a_faire }, { v: "pb", l: "Anomalies", n: r.anomalies }]} />}>
          <Tableau lignes={(lignes || []).filter((l) => filtre === "tous" || (filtre === "faire" ? ["maj", "creation"].includes(l.statut) : ["introuvable", "sans_utilisateur", "non_habilite", "invalide"].includes(l.statut)))}
            cleLigne={(l) => l.ligne} colonnes={[
              { cle: "contrat", titre: "Contrat", rendu: (l) => <span className="font-mono text-[12.5px] font-semibold">{l.contrat}</span> },
              { cle: "responsable", titre: "Responsable (fichier)" },
              { cle: "uticode", titre: "Code Cassiopae", rendu: (l) => <span className="font-mono text-[12.5px]">{l.uticode || "—"}</span> },
              { cle: "statut", titre: "Action", rendu: (l) => <Badge ton={STATUT_PF[l.statut][0]}>{STATUT_PF[l.statut][1]}</Badge> },
              { cle: "remarque", titre: "Remarque", rendu: (l) => <span className="text-[12.5px] text-ink-500">{l.remarque}</span> },
              { cle: "resultat", titre: "Contrôle", rendu: (l) => (l.resultat ? <Badge ton={l.resultat === "OK" ? "succes" : "erreur"}>{l.resultat}</Badge> : "") },
            ]} />
        </Carte>
        {op.statut === "attente_validation" && (
          <div className="sticky bottom-4 z-20 mt-6 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-ink-200 bg-white/90 px-5 py-4 shadow-2xl backdrop-blur-xl dark:border-ink-700 dark:bg-ink-900/90">
            <div><div className="text-[15px] font-semibold">{pluriel(r.a_faire, "dossier")} à affecter</div><div className="text-[12.5px] text-ink-500">Mise à jour d'abord, puis création, en une transaction</div></div>
            <Bouton taille="lg" icone={<Play className="h-4 w-4" />} disabled={!r.a_faire} onClick={() => setConfirm(true)}>Valider et appliquer</Bouton>
          </div>
        )}
      </>)}
      <div className="mt-6"><Console texte={op.log} ouverte={op.statut === "en_cours"} /></div>
      <Fenetre ouverte={confirm} onClose={() => setConfirm(false)} titre="Appliquer les affectations ?"
        pied={<><Bouton variante="secondaire" onClick={() => setConfirm(false)}>Annuler</Bouton><Bouton icone={<Play className="h-4 w-4" />} onClick={async () => {
          setConfirm(false);
          try { await post(`/api/outils/portefeuilles/${op.id}/lancer`); toast("succes", "Affectations lancées"); qc.invalidateQueries({ queryKey: ["operation", id] }); }
          catch (e: any) { toast("erreur", "Lancement impossible", e.message); }
        }}>Appliquer</Bouton></>}>
        <p className="text-[14px]">{nombre(r.maj)} réaffectation(s) puis {nombre(r.creation)} création(s) de lien PORTFL, suivies d'un contrôle dossier par dossier.</p>
      </Fenetre>
    </>
  );
}
