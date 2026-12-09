import { useState } from "react";
import { motion } from "framer-motion";
import { ArrowRight, Building2, FileWarning, KeyRound, Landmark, Loader2, Lock, Receipt, ShieldCheck, User } from "lucide-react";
import { post } from "@/lib/api";
import { useSession } from "@/lib/session";
import type { Utilisateur } from "@/lib/types";

const ATOUTS = [
  { icone: Landmark, titre: "Effets", texte: "Intégration automatique le 5, le 15 et le 25, avec garde-fous" },
  { icone: FileWarning, titre: "Rejets", texte: "Un fichier par banque, converti et intégré en un clic" },
  { icone: Building2, titre: "Impôts", texte: "Références et dates contrôlées avant écriture" },
  { icone: Receipt, titre: "Facturation IR", texte: "Filtres métier et double validation" },
];
const DEMO = [["admin", "Administrateur"], ["backoffice", "Back-office"], ["compta", "Comptabilité"], ["lecture", "Consultation"]];

export default function Connexion() {
  const { config, connecte, messageConnexion } = useSession();
  const [id, setId] = useState("");
  const [mdp, setMdp] = useState("");
  const [erreur, setErreur] = useState(messageConnexion);
  const [envoi, setEnvoi] = useState(false);

  const valider = async (e?: React.FormEvent, ident = id, motDePasse = mdp) => {
    e?.preventDefault();
    setEnvoi(true); setErreur("");
    try { connecte(await post<Utilisateur>("/api/session", { identifiant: ident, mot_de_passe: motDePasse })); }
    catch (err: any) { setErreur(err.message); setMdp(""); }
    finally { setEnvoi(false); }
  };

  return (
    <div className="grid min-h-full lg:grid-cols-[1.1fr_1fr]">
      <div className="mesh-bg relative hidden overflow-hidden lg:block">
        <div className="grid-lines absolute inset-0" />
        <div className="absolute -left-24 top-1/4 h-96 w-96 animate-mesh rounded-full bg-brand-400/25 blur-3xl" />
        <div className="absolute -right-10 bottom-10 h-80 w-80 animate-mesh rounded-full bg-accent-500/15 blur-3xl [animation-delay:-6s]" />
        <div className="relative flex h-full flex-col justify-between p-12 text-white">
          <div className="flex items-center gap-3">
            <div className="grid h-12 w-12 place-items-center rounded-xl bg-white p-1.5 shadow-xl"><img src="/logo.png" alt="LeaseCo Leasing" className="h-full w-full object-contain" /></div>
            <div><div className="text-[15px] font-semibold">LeaseCo Leasing</div><div className="text-[12.5px] text-ink-300">Direction des Systèmes d'Information</div></div>
          </div>
          <div className="max-w-xl">
            <motion.h1 initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: .1 }} className="text-[44px] font-semibold leading-[1.08] tracking-tight">
              Les opérations Cassiopae,<br /><span className="bg-gradient-to-r from-accent-300 via-accent-400 to-amber-300 bg-clip-text text-transparent">automatisées et tracées.</span>
            </motion.h1>
            <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: .25 }} className="mt-5 max-w-lg text-[16px] leading-relaxed text-ink-300">
              Préparez, contrôlez et intégrez sans scripts ni copier-coller. Chaque action est vérifiée, validée et journalisée.
            </motion.p>
            <div className="mt-10 grid grid-cols-2 gap-3">
              {ATOUTS.map((a, i) => (
                <motion.div key={a.titre} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: .3 + i * .07 }}
                  className="rounded-2xl border border-white/10 bg-white/[.04] p-4 backdrop-blur-sm">
                  <a.icone className="h-5 w-5 text-accent-400" />
                  <div className="mt-2.5 text-[14px] font-semibold">{a.titre}</div>
                  <div className="mt-0.5 text-[12.5px] leading-snug text-ink-300">{a.texte}</div>
                </motion.div>
              ))}
            </div>
          </div>
          <div className="flex items-center gap-2 text-[12.5px] text-ink-400"><ShieldCheck className="h-4 w-4" />Connexion avec votre compte Windows · journal d'activité complet</div>
        </div>
      </div>

      <div className="relative flex items-center justify-center bg-white px-6 py-12 dark:bg-ink-950">
        <motion.form onSubmit={valider} initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="w-full max-w-[400px]">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <div className="grid h-11 w-11 place-items-center rounded-xl bg-white p-1.5 shadow ring-1 ring-ink-200"><img src="/logo.png" alt="" className="h-full w-full object-contain" /></div>
            <span className="text-[15px] font-semibold">{config?.nom || "Cockpit Cassiopae"}</span>
          </div>
          <div className="mb-1 inline-flex items-center gap-2 rounded-full bg-brand-50 px-3 py-1 text-[12px] font-semibold text-brand-700 dark:bg-brand-500/10 dark:text-brand-200">
            <Lock className="h-3.5 w-3.5" />Accès sécurisé
          </div>
          <h2 className="mt-3 text-[28px] font-semibold tracking-tight">Connexion</h2>
          <p className="mt-1.5 text-[14px] text-ink-500">Utilisez votre identifiant et votre mot de passe Windows.</p>

          <div className="mt-8 space-y-4">
            <label className="block">
              <span className="mb-1.5 block text-[13px] font-semibold">Identifiant</span>
              <div className="relative">
                <User className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
                <input className="input h-11 pl-10" value={id} onChange={(e) => setId(e.target.value)} autoFocus autoComplete="username"
                  placeholder={`${config?.domaine || "LeaseCo"}\\identifiant`} required />
              </div>
            </label>
            <label className="block">
              <span className="mb-1.5 block text-[13px] font-semibold">Mot de passe</span>
              <div className="relative">
                <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
                <input className="input h-11 pl-10" type="password" value={mdp} onChange={(e) => setMdp(e.target.value)} autoComplete="current-password" required />
              </div>
            </label>
            {erreur && <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-[13px] text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200">{erreur}</motion.div>}
            <button type="submit" disabled={envoi}
              className="group relative flex h-11 w-full items-center justify-center gap-2 overflow-hidden rounded-xl bg-gradient-to-r from-brand-600 to-brand-500 text-[14.5px] font-semibold text-white shadow-lift transition hover:brightness-110 disabled:opacity-70">
              {envoi ? <Loader2 className="h-4 w-4 animate-spin" /> : <>Se connecter<ArrowRight className="h-4 w-4 transition group-hover:translate-x-0.5" /></>}
            </button>
          </div>

          {config?.mode === "demo" && !config.annuaire && (
            <div className="mt-8 rounded-2xl border border-dashed border-ink-200 p-4 dark:border-ink-700">
              <div className="text-[12.5px] font-semibold text-ink-600 dark:text-ink-300">Mode démonstration — choisissez un profil</div>
              <div className="mt-3 grid grid-cols-2 gap-2">
                {DEMO.map(([login, libelle]) => (
                  <button key={login} type="button" onClick={() => { setId(login); setMdp("demo"); valider(undefined, login, "demo"); }}
                    className="rounded-xl border border-ink-200 px-3 py-2 text-left text-[12.5px] transition hover:border-brand-400 hover:bg-brand-50/50 dark:border-ink-700 dark:hover:bg-brand-500/10">
                    <span className="block font-semibold">{libelle}</span><span className="text-ink-500">{login}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
          <p className="mt-8 text-center text-[12px] text-ink-400">Accès réservé au personnel autorisé de LeaseCo Leasing.</p>
        </motion.form>
      </div>
    </div>
  );
}
