import { Fragment, useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { Check, Database, Download, KeyRound, Mail, Plus, RefreshCw, Save, Search, Server, Settings2, ShieldCheck, Trash2, UserPlus, Users } from "lucide-react";
import { api, patch, post, put } from "@/lib/api";
import { dateFr, dateHeure, initiales, relatif } from "@/lib/format";
import { useSession } from "@/lib/session";
import type { Utilisateur } from "@/lib/types";
import { Badge, Bouton, Carte, Champ, EnTete, Fenetre, Interrupteur, Segments } from "@/components/ui";
import { useToast } from "@/components/ui/toast";
import { Tableau } from "@/components/Tableau";

interface Role { code: string; libelle: string; description: string; permissions: string[]; systeme: number; nb_utilisateurs: number }
interface Droit { code: string; module: string; libelle: string }

/* ------------------------------------------------------------------ utilisateurs */
function Utilisateurs() {
  const { moi } = useSession();
  const toast = useToast();
  const qc = useQueryClient();
  const { data: users = [] } = useQuery({ queryKey: ["admin-users"], queryFn: () => api<Utilisateur[]>("/api/admin/utilisateurs") });
  const { data: roles = [] } = useQuery({ queryKey: ["admin-roles"], queryFn: () => api<Role[]>("/api/admin/roles") });
  const [ajout, setAjout] = useState(false);
  const modifier = async (login: string, v: object) => {
    try { await patch(`/api/admin/utilisateurs/${encodeURIComponent(login)}`, v); toast("succes", "Modification enregistrée"); }
    catch (e: any) { toast("erreur", "Modification impossible", e.message); }
    qc.invalidateQueries({ queryKey: ["admin-users"] }); qc.invalidateQueries({ queryKey: ["admin-roles"] });
  };
  return (
    <Carte titre={`Utilisateurs autorisés (${users.filter((u) => u.actif).length})`} action={<Bouton taille="sm" icone={<UserPlus className="h-4 w-4" />} onClick={() => setAjout(true)}>Ajouter</Bouton>}>
      <Tableau lignes={users} cleLigne={(u) => u.login} parPage={30} colonnes={[
        { cle: "nom", titre: "Utilisateur", valeur: (u) => `${u.nom || ""} ${u.login}`, rendu: (u) => (
          <div className={clsx("flex items-center gap-3", !u.actif && "opacity-50")}>
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-brand-500 to-brand-700 text-[12px] font-bold text-white">{initiales(u.affichage)}</span>
            <div><div className="font-semibold">{u.nom || u.login}{u.login === moi?.login && <span className="ml-2 rounded-md bg-ink-100 px-1.5 text-[11px] text-ink-500 dark:bg-ink-800">vous</span>}</div>
              <div className="text-[12px] text-ink-500">{u.login}{u.service ? ` · ${u.service}` : ""}</div></div>
          </div>) },
        { cle: "role", titre: "Rôle", valeur: (u) => u.libelle_role, rendu: (u) => (
          <select className="input h-9 w-44" disabled={u.login === moi?.login} value={u.role} onChange={(e) => modifier(u.login, { role: e.target.value })}>
            {roles.map((r) => <option key={r.code} value={r.code}>{r.libelle}</option>)}
          </select>) },
        { cle: "actif", titre: "Accès", rendu: (u) => <Interrupteur actif={!!u.actif} disabled={u.login === moi?.login} onChange={(a) => modifier(u.login, { actif: a })} libelle="Accès" /> },
        { cle: "derniere_connexion", titre: "Dernière connexion", rendu: (u) => (u.derniere_connexion ? <span className="text-ink-600 dark:text-ink-300">{relatif(u.derniere_connexion)}</span> : <span className="text-ink-400">jamais</span>) },
        { cle: "cree_le", titre: "Ajouté", rendu: (u) => <span className="text-[12.5px] text-ink-500">{dateFr(u.cree_le)} · {u.cree_par}</span> },
      ]} />
      <p className="mt-4 text-[12.5px] text-ink-500">Le mot de passe est vérifié par l'annuaire Windows : le cockpit ne le connaît pas. Retirer l'accès déconnecte la personne immédiatement.</p>
      <AjoutUtilisateur ouverte={ajout} onClose={() => setAjout(false)} roles={roles} />
    </Carte>
  );
}

function AjoutUtilisateur({ ouverte, onClose, roles }: { ouverte: boolean; onClose: () => void; roles: Role[] }) {
  const [q, setQ] = useState("");
  const [choix, setChoix] = useState<{ login: string; nom?: string } | null>(null);
  const [role, setRole] = useState("backoffice");
  const toast = useToast();
  const qc = useQueryClient();
  const { data: res = [] } = useQuery({ queryKey: ["annuaire", q], queryFn: () => api<any[]>(`/api/admin/annuaire?q=${encodeURIComponent(q)}`), enabled: ouverte && q.length >= 2 });
  useEffect(() => { if (!ouverte) { setQ(""); setChoix(null); } }, [ouverte]);
  const identifiant = choix?.login || q.trim();
  return (
    <Fenetre ouverte={ouverte} onClose={onClose} titre="Ajouter un utilisateur"
      pied={<><Bouton variante="secondaire" onClick={onClose}>Annuler</Bouton><Bouton disabled={identifiant.length < 2} icone={<UserPlus className="h-4 w-4" />} onClick={async () => {
        try { await post("/api/admin/utilisateurs", { identifiant, role, nom: choix?.nom }); toast("succes", "Utilisateur ajouté"); qc.invalidateQueries({ queryKey: ["admin-users"] }); onClose(); }
        catch (e: any) { toast("erreur", "Ajout impossible", e.message); }
      }}>Ajouter</Bouton></>}>
      <Champ libelle="Personne (annuaire Windows)" aide="Recherchez par nom, identifiant ou service. Vous pouvez aussi taper directement l'identifiant Windows.">
        <div className="relative"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
          <input className="input pl-9" autoFocus value={choix ? `${choix.nom} (${choix.login})` : q} onChange={(e) => { setChoix(null); setQ(e.target.value); }} placeholder="ex. k.benali" /></div>
      </Champ>
      {!choix && res.length > 0 && (
        <div className="mt-2 max-h-56 overflow-y-auto rounded-xl border border-ink-200 dark:border-ink-700">
          {res.map((p) => (
            <button key={p.login} disabled={!!p.inscrit} onClick={() => setChoix({ login: p.login, nom: p.nom })}
              className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left text-[13.5px] hover:bg-brand-50 disabled:opacity-50 dark:hover:bg-brand-500/10">
              <span className="grid h-8 w-8 place-items-center rounded-lg bg-ink-100 text-[11px] font-bold dark:bg-ink-800">{initiales(p.nom)}</span>
              <span className="min-w-0 flex-1"><span className="block font-semibold">{p.nom}</span><span className="block text-[12px] text-ink-500">{p.login}{p.service ? ` · ${p.service}` : ""}</span></span>
              {p.inscrit ? <Badge>déjà inscrit</Badge> : null}
            </button>
          ))}
        </div>
      )}
      <div className="mt-5"><div className="mb-2 text-[13px] font-semibold">Rôle</div>
        <div className="grid gap-2 sm:grid-cols-2">
          {roles.map((r) => (
            <button key={r.code} onClick={() => setRole(r.code)} className={clsx("rounded-xl border px-3.5 py-2.5 text-left transition", role === r.code ? "border-brand-500 bg-brand-50 dark:bg-brand-500/10" : "border-ink-200 hover:border-brand-300 dark:border-ink-700")}>
              <div className="flex items-center justify-between text-[13.5px] font-semibold">{r.libelle}{role === r.code && <Check className="h-4 w-4 text-brand-600" />}</div>
              <div className="text-[12px] text-ink-500">{r.description}</div>
            </button>
          ))}
        </div>
      </div>
    </Fenetre>
  );
}

/* ------------------------------------------------------------------ rôles et droits */
function Roles() {
  const toast = useToast();
  const qc = useQueryClient();
  const { data: roles = [] } = useQuery({ queryKey: ["admin-roles"], queryFn: () => api<Role[]>("/api/admin/roles") });
  const { data: droits = [] } = useQuery({ queryKey: ["admin-droits"], queryFn: () => api<Droit[]>("/api/admin/droits") });
  const [sel, setSel] = useState<string>("");
  const [brouillon, setBrouillon] = useState<Role | null>(null);
  useEffect(() => { if (!sel && roles[0]) setSel(roles[0].code); }, [roles, sel]);
  useEffect(() => { const r = roles.find((x) => x.code === sel); if (r) setBrouillon({ ...r, permissions: [...r.permissions] }); }, [sel, roles]);
  const modules = useMemo(() => Array.from(new Set(droits.map((d) => d.module))), [droits]);
  const original = roles.find((r) => r.code === sel);
  const modifie = brouillon && original && (JSON.stringify([...brouillon.permissions].sort()) !== JSON.stringify([...original.permissions].sort()) || brouillon.libelle !== original.libelle || brouillon.description !== original.description);
  const basculer = (c: string) => brouillon && setBrouillon({ ...brouillon, permissions: brouillon.permissions.includes(c) ? brouillon.permissions.filter((x) => x !== c) : [...brouillon.permissions, c] });
  return (
    <div className="grid gap-6 lg:grid-cols-[300px_1fr]">
      <div className="space-y-2">
        {roles.map((r) => (
          <button key={r.code} onClick={() => setSel(r.code)} className={clsx("card w-full p-4 text-left transition", sel === r.code ? "ring-2 ring-brand-500" : "hover:-translate-y-0.5")}>
            <div className="flex items-center justify-between"><span className="text-[14.5px] font-semibold">{r.libelle}</span><Badge ton="neutre"><Users className="h-3 w-3" />{r.nb_utilisateurs}</Badge></div>
            <div className="mt-0.5 text-[12.5px] text-ink-500">{r.description || "—"}</div>
            <div className="mt-2 text-[12px] text-ink-400">{r.permissions.length} droit(s)</div>
          </button>
        ))}
        <Bouton variante="secondaire" className="w-full" icone={<Plus className="h-4 w-4" />} onClick={() => { setSel(""); setBrouillon({ code: "", libelle: "", description: "", permissions: [], systeme: 0, nb_utilisateurs: 0 }); }}>Nouveau rôle</Bouton>
      </div>
      {brouillon && (
        <Carte titre={brouillon.code ? `Droits du rôle « ${brouillon.libelle} »` : "Nouveau rôle"} action={<div className="flex gap-2">
          {original && !original.systeme && <Bouton variante="fantome" taille="sm" icone={<Trash2 className="h-4 w-4" />} onClick={async () => {
            try { await api(`/api/admin/roles/${original.code}`, { method: "DELETE" }); toast("succes", "Rôle supprimé"); setSel(""); qc.invalidateQueries({ queryKey: ["admin-roles"] }); }
            catch (e: any) { toast("erreur", "Suppression impossible", e.message); }
          }}>Supprimer</Bouton>}
          <Bouton taille="sm" disabled={!!original && !modifie} icone={<Save className="h-4 w-4" />} onClick={async () => {
            try {
              const code = brouillon.code || brouillon.libelle.toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, "_");
              await put("/api/admin/roles", { ...brouillon, code }); toast("succes", "Rôle enregistré"); setSel(code); qc.invalidateQueries({ queryKey: ["admin-roles"] });
            } catch (e: any) { toast("erreur", "Enregistrement impossible", e.message); }
          }}>Enregistrer</Bouton></div>}>
          <div className="mb-5 grid gap-4 sm:grid-cols-2">
            <Champ libelle="Libellé"><input className="input" value={brouillon.libelle} onChange={(e) => setBrouillon({ ...brouillon, libelle: e.target.value })} /></Champ>
            <Champ libelle="Description"><input className="input" value={brouillon.description} onChange={(e) => setBrouillon({ ...brouillon, description: e.target.value })} /></Champ>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            {modules.map((m) => (
              <div key={m} className="rounded-2xl border border-ink-200 p-4 dark:border-ink-700">
                <div className="mb-2.5 flex items-center justify-between"><span className="text-[13.5px] font-semibold">{m}</span>
                  <span className="text-[12px] text-ink-400">{droits.filter((d) => d.module === m && brouillon.permissions.includes(d.code)).length}/{droits.filter((d) => d.module === m).length}</span></div>
                <div className="space-y-1.5">
                  {droits.filter((d) => d.module === m).map((d) => (
                    <label key={d.code} className="flex cursor-pointer items-start gap-2.5 rounded-lg px-1.5 py-1 text-[13px] hover:bg-ink-50 dark:hover:bg-ink-850">
                      <input type="checkbox" className="mt-0.5 h-4 w-4 accent-brand-600" checked={brouillon.permissions.includes(d.code)} onChange={() => basculer(d.code)} />
                      <span className={clsx(d.code === "env.production" && "font-semibold text-rose-600 dark:text-rose-400")}>{d.libelle}</span>
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </Carte>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ journal */
const CAT: Record<string, string> = { connexion: "Connexion", administration: "Administration", effets: "Effets", rejets: "Rejets", impots: "Impôts", facturation: "Facturation", outils: "Outils", taches: "Tâches" };
function Journal() {
  const [cat, setCat] = useState("");
  const [jours, setJours] = useState("7");
  const [qui, setQui] = useState("");
  const depuis = jours ? new Date(Date.now() - Number(jours) * 864e5).toISOString().slice(0, 19) : "";
  const { data = [] } = useQuery({ queryKey: ["journal", cat, jours], queryFn: () => api<any[]>(`/api/admin/journal?categorie=${cat}&depuis=${depuis}&limite=5000`) });
  const lignes = data.filter((j) => !qui || `${j.login} ${j.nom || ""}`.toLowerCase().includes(qui.toLowerCase())).map((j) => ({ ...j }));
  const ton = (j: any) => (/refus|bloqu|échec|injoignable/i.test(j.action) ? "erreur" : j.categorie === "administration" ? "alerte" : j.categorie === "connexion" ? "succes" : "marque");
  const exporter = () => {
    const cel = (v: any) => `"${String(v ?? "").replaceAll('"', '""')}"`;
    const csv = [["Date", "Identifiant", "Nom", "Catégorie", "Événement", "Détail", "Environnement", "Poste"], ...lignes.map((j) => [j.quand.replace("T", " "), j.login, j.nom, CAT[j.categorie] || j.categorie, j.action, j.detail, j.env, j.ip])]
      .map((l) => l.map(cel).join(";")).join("\r\n");
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" })), download: `journal_${new Date().toISOString().slice(0, 10)}.csv` });
    a.click();
  };
  return (
    <Carte titre="Journal d'activité" action={<Bouton taille="sm" variante="secondaire" icone={<Download className="h-4 w-4" />} onClick={exporter}>Exporter (CSV)</Bouton>}>
      <Tableau lignes={lignes} cleLigne={(j) => j.id} parPage={50} recherche={false}
        filtres={<>
          <select className="input h-9 w-48" value={cat} onChange={(e) => setCat(e.target.value)}><option value="">Toutes les catégories</option>{Object.entries(CAT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          <Segments valeur={jours} onChange={setJours} options={[{ v: "1", l: "24 h" }, { v: "7", l: "7 jours" }, { v: "30", l: "30 jours" }, { v: "", l: "Tout" }]} />
          <input className="input h-9 w-48" placeholder="Utilisateur…" value={qui} onChange={(e) => setQui(e.target.value)} />
        </>}
        colonnes={[
          { cle: "quand", titre: "Date et heure", rendu: (j) => <span className="tnum">{dateHeure(j.quand)}<span className="text-ink-400">{j.quand.slice(16, 19)}</span></span> },
          { cle: "login", titre: "Utilisateur", valeur: (j) => j.nom || j.login, rendu: (j) => <div><div className="font-semibold">{j.nom || j.login || "planificateur"}</div>{j.nom && <div className="text-[12px] text-ink-500">{j.login}</div>}</div> },
          { cle: "categorie", titre: "Catégorie", valeur: (j) => CAT[j.categorie] || j.categorie },
          { cle: "action", titre: "Événement", rendu: (j) => <Badge ton={ton(j) as any}>{j.action}</Badge> },
          { cle: "detail", titre: "Détail", rendu: (j) => <span className="block max-w-[420px] whitespace-normal text-[12.5px] text-ink-600 dark:text-ink-300">{j.detail}</span> },
          { cle: "env", titre: "Env.", rendu: (j) => (j.env ? <span className={clsx("text-[12px] font-semibold", j.env === "production" ? "text-rose-600" : "text-amber-600")}>{j.env}</span> : "") },
          { cle: "ip", titre: "Poste", rendu: (j) => <span className="font-mono text-[12px] text-ink-500">{j.ip}</span> },
        ]} />
    </Carte>
  );
}

/* ------------------------------------------------------------------ paramètres */
function Parametres() {
  const { data } = useQuery({ queryKey: ["admin-params"], queryFn: () => api<Record<string, [string, string][]>>("/api/admin/parametres") });
  const [forcer, setForcer] = useState(0);
  const { data: sante, isFetching } = useQuery({ queryKey: ["sante-detail", forcer], queryFn: () => api<any>(`/api/sante?forcer=${forcer ? "true" : "false"}`) });
  const { config } = useSession();
  const ligne = (icone: any, nom: string, s: any) => {
    const I = icone;
    return (
      <div className="flex items-center gap-3 rounded-xl border border-ink-200 px-4 py-3 dark:border-ink-700">
        <I className="h-5 w-5 text-ink-400" />
        <div className="min-w-0 flex-1"><div className="text-[13.5px] font-semibold">{nom}</div><div className="truncate text-[12px] text-ink-500">{s?.detail}{s?.ms ? ` · ${s.ms} ms` : ""}</div></div>
        <Badge ton={s?.ok == null ? "neutre" : s.ok ? "succes" : "erreur"} point>{s?.ok == null ? "Démo" : s.ok ? "OK" : "KO"}</Badge>
      </div>
    );
  };
  return (
    <div className="space-y-6">
      <Carte titre="État des connexions" action={<Bouton taille="sm" variante="secondaire" chargement={isFetching} icone={<RefreshCw className="h-4 w-4" />} onClick={() => setForcer(Date.now())}>Tester maintenant</Bouton>}>
        <div className="grid gap-3 md:grid-cols-2">
          {config?.environnements.flatMap((e) => [
            <div key={e.code + "o"}>{ligne(Database, `Oracle · ${e.libelle}`, sante?.environnements?.[e.code]?.oracle)}</div>,
            <div key={e.code + "b"}>{ligne(Server, `Serveur batch · ${e.libelle}`, sante?.environnements?.[e.code]?.batch)}</div>,
          ])}
          {ligne(KeyRound, "Annuaire Windows", sante?.annuaire)}
          {ligne(Mail, "Messagerie", sante?.messagerie)}
        </div>
      </Carte>
      <div className="grid gap-6 lg:grid-cols-2">
        {data && Object.entries(data).map(([titre, kv]) => (
          <Carte key={titre} titre={titre}>
            <dl className="grid grid-cols-[minmax(140px,190px)_1fr] gap-x-4 gap-y-2.5 text-[13.5px]">
              {kv.map(([k, v]) => (<Fragment key={k}><dt className="text-ink-500">{k}</dt><dd className={clsx("break-all font-medium", v === "MANQUANT" && "text-rose-600")}>{v}</dd></Fragment>))}
            </dl>
          </Carte>
        ))}
      </div>
      <p className="text-[12.5px] text-ink-500">Ces réglages se modifient dans le fichier <span className="font-mono">config.toml</span> du serveur, puis en redémarrant le service. Aucun mot de passe n'est affiché.</p>
    </div>
  );
}

export default function Administration() {
  const { peut } = useSession();
  const onglets = [
    ...(peut("admin.utilisateurs") ? [{ v: "utilisateurs", l: <><Users className="h-4 w-4" />Utilisateurs</> }, { v: "roles", l: <><ShieldCheck className="h-4 w-4" />Rôles et droits</> }] : []),
    ...(peut("admin.journal") ? [{ v: "journal", l: <><Search className="h-4 w-4" />Journal</> }] : []),
    ...(peut("admin.parametres") ? [{ v: "parametres", l: <><Settings2 className="h-4 w-4" />Paramètres</> }] : []),
  ];
  const [o, setO] = useState(onglets[0]?.v || "");
  return (
    <>
      <EnTete icone={<ShieldCheck className="h-5 w-5" />} titre="Administration" sousTitre="Qui a accès à quoi, ce qui a été fait, et comment le cockpit est configuré."
        action={<Segments valeur={o} onChange={setO} options={onglets} />} />
      {o === "utilisateurs" && <Utilisateurs />}
      {o === "roles" && <Roles />}
      {o === "journal" && <Journal />}
      {o === "parametres" && <Parametres />}
    </>
  );
}
