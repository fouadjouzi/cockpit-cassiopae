import { useEffect, useMemo, useState, type ReactNode } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "framer-motion";
import clsx from "clsx";
import {
  Bell, Building2, CalendarClock, ChevronsLeft, Command, FileWarning, Gauge, Landmark, LogOut, Menu, Moon, Receipt, Search,
  ShieldCheck, Sun, Wrench, X,
} from "lucide-react";
import { api, post } from "@/lib/api";
import { basculerTheme, useSession } from "@/lib/session";
import { initiales, relatif } from "@/lib/format";
import { useToast } from "@/components/ui/toast";

interface Lien { to: string; libelle: string; icone: any; visible: (p: (...d: string[]) => boolean, perms: string[]) => boolean; section: string }
export const LIENS: Lien[] = [
  { to: "/", libelle: "Tableau de bord", icone: Gauge, visible: () => true, section: "" },
  { to: "/effets", libelle: "Effets", icone: Landmark, visible: (p) => p("effets.voir"), section: "Opérations" },
  { to: "/rejets", libelle: "Rejets", icone: FileWarning, visible: (p) => p("rejets.voir"), section: "Opérations" },
  { to: "/impots", libelle: "Impôts", icone: Building2, visible: (p) => p("impots.voir"), section: "Opérations" },
  { to: "/facturation", libelle: "Facturation IR", icone: Receipt, visible: (p) => p("facturation.voir"), section: "Opérations" },
  { to: "/outils", libelle: "Outils Cassiopae", icone: Wrench, visible: (_p, perms) => perms.some((x) => x.startsWith("outils.")), section: "Exploitation" },
  { to: "/supervision", libelle: "Supervision", icone: CalendarClock, visible: (p) => p("taches.voir"), section: "Exploitation" },
  { to: "/administration", libelle: "Administration", icone: ShieldCheck, visible: (_p, perms) => perms.some((x) => x.startsWith("admin.")), section: "Pilotage" },
];

function useLiens() {
  const { peut, moi } = useSession();
  return LIENS.filter((l) => l.visible(peut, moi?.permissions || []));
}

/* ------------------------------------------------------------------ barre latérale */
function Laterale({ replie, onReplier, mobile, onFermer }: { replie: boolean; onReplier?: () => void; mobile?: boolean; onFermer?: () => void }) {
  const { config, env, libelleEnv } = useSession();
  const liens = useLiens();
  const sections = Array.from(new Set(liens.map((l) => l.section)));
  return (
    <aside className={clsx("mesh-bg relative flex h-full flex-col overflow-hidden text-ink-200", replie ? "w-[76px]" : "w-[264px]")}>
      <div className="grid-lines pointer-events-none absolute inset-0 opacity-60" />
      <div className="relative flex items-center gap-3 px-4 pb-5 pt-5">
        <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-white p-1.5 shadow-lg shadow-black/20">
          <img src="/logo.png" alt="LeaseCo Leasing" className="h-full w-full object-contain" />
        </div>
        {!replie && (
          <div className="min-w-0">
            <div className="truncate text-[15px] font-semibold text-white">{config?.nom || "Cockpit Cassiopae"}</div>
            <div className="text-[12px] text-ink-400">LeaseCo Leasing</div>
          </div>
        )}
        {mobile && <button onClick={onFermer} className="ml-auto rounded-lg p-1.5 text-ink-300 hover:bg-white/10" aria-label="Fermer le menu"><X className="h-5 w-5" /></button>}
      </div>
      <nav className="relative flex-1 space-y-5 overflow-y-auto px-3 pb-4">
        {sections.map((s) => (
          <div key={s || "accueil"}>
            {s && !replie && <div className="mb-1.5 px-3 text-[10.5px] font-semibold uppercase tracking-[.14em] text-ink-500">{s}</div>}
            <div className="space-y-0.5">
              {liens.filter((l) => l.section === s).map((l) => (
                <NavLink key={l.to} to={l.to} end={l.to === "/"} onClick={onFermer} title={replie ? l.libelle : undefined}
                  className={({ isActive }) => clsx("group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-[14px] font-medium transition",
                    isActive ? "bg-white/[.09] text-white shadow-[inset_0_1px_0_rgba(255,255,255,.06)]" : "text-ink-300 hover:bg-white/[.05] hover:text-white", replie && "justify-center")}>
                  {({ isActive }) => (<>
                    {isActive && <motion.span layoutId="nav-actif" className="absolute -left-3 top-2 bottom-2 w-[3px] rounded-r-full bg-accent-500 shadow-[0_0_12px_rgba(252,193,3,.8)]" />}
                    <l.icone className={clsx("h-[18px] w-[18px] shrink-0 transition", isActive ? "text-accent-400" : "text-ink-400 group-hover:text-ink-200")} />
                    {!replie && <span className="truncate">{l.libelle}</span>}
                  </>)}
                </NavLink>
              ))}
            </div>
          </div>
        ))}
      </nav>
      <div className="relative border-t border-white/[.06] p-3">
        {!replie ? (
          <div className={clsx("rounded-xl px-3.5 py-3 ring-1", env === "production" ? "bg-rose-500/10 ring-rose-400/25" : "bg-amber-400/10 ring-amber-300/20")}>
            <div className="text-[10.5px] font-semibold uppercase tracking-[.14em] text-ink-400">Environnement</div>
            <div className={clsx("mt-0.5 flex items-center gap-2 text-[14px] font-semibold", env === "production" ? "text-rose-200" : "text-amber-200")}>
              <span className={clsx("h-2 w-2 animate-pulseDot rounded-full", env === "production" ? "bg-rose-400" : "bg-amber-300")} />{libelleEnv()}
              {config?.mode === "demo" && <span className="ml-auto rounded-md bg-white/10 px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-accent-300">DÉMO</span>}
            </div>
          </div>
        ) : <div className={clsx("mx-auto h-2.5 w-2.5 animate-pulseDot rounded-full", env === "production" ? "bg-rose-400" : "bg-amber-300")} />}
        {onReplier && (
          <button onClick={onReplier} className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg py-1.5 text-[12px] text-ink-400 hover:bg-white/5 hover:text-ink-200">
            <ChevronsLeft className={clsx("h-4 w-4 transition", replie && "rotate-180")} />{!replie && "Réduire"}
          </button>
        )}
      </div>
    </aside>
  );
}

/* ------------------------------------------------------------------ sélecteur d'environnement */
function SelecteurEnv() {
  const { config, moi, env, changerEnv } = useSession();
  const toast = useToast();
  const envs = (config?.environnements || []).filter((e) => moi?.environnements.includes(e.code));
  if (envs.length < 2) return null;
  return (
    <div className="flex rounded-xl border border-ink-200 bg-white p-1 shadow-sm dark:border-ink-700 dark:bg-ink-900">
      {envs.map((e) => {
        const actif = e.code === env, prod = e.code === "production";
        return (
          <button key={e.code} onClick={() => { if (!actif) { changerEnv(e.code); toast(prod ? "alerte" : "info", `Vous êtes sur ${e.libelle}`, prod ? "Les opérations écriront dans Cassiopae en production." : undefined); } }}
            className={clsx("relative rounded-lg px-3 py-1.5 text-[13px] font-semibold transition", actif ? (prod ? "text-white" : "text-amber-950") : "text-ink-500 hover:text-ink-800 dark:hover:text-ink-200")}>
            {actif && <motion.span layoutId="env-actif" className={clsx("absolute inset-0 rounded-lg shadow", prod ? "bg-gradient-to-r from-rose-600 to-rose-500" : "bg-gradient-to-r from-amber-300 to-amber-400")} transition={{ type: "spring", stiffness: 500, damping: 36 }} />}
            <span className="relative flex items-center gap-1.5">{actif && <span className={clsx("h-1.5 w-1.5 rounded-full", prod ? "bg-white animate-pulseDot" : "bg-amber-900")} />}{e.libelle}</span>
          </button>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ notifications */
interface Notif { id: number; quand: string; niveau: string; titre: string; message: string; lien: string; lu: boolean }
function Cloche() {
  const [ouvert, setOuvert] = useState(false);
  const nav = useNavigate();
  const qc = useQueryClient();
  const { data = [] } = useQuery({ queryKey: ["notifications"], queryFn: () => api<Notif[]>("/api/notifications"), refetchInterval: 20000 });
  const non_lues = data.filter((n) => !n.lu).length;
  const couleur: Record<string, string> = { succes: "bg-emerald-500", alerte: "bg-amber-500", erreur: "bg-rose-500", info: "bg-brand-500" };
  return (
    <div className="relative">
      <button onClick={() => setOuvert(!ouvert)} className="relative grid h-10 w-10 place-items-center rounded-xl border border-ink-200 bg-white text-ink-600 shadow-sm transition hover:text-brand-600 dark:border-ink-700 dark:bg-ink-900 dark:text-ink-300" aria-label="Notifications">
        <Bell className="h-[18px] w-[18px]" />
        {non_lues > 0 && <span className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-rose-500 px-1 text-[10.5px] font-bold text-white ring-2 ring-white dark:ring-ink-950">{non_lues > 9 ? "9+" : non_lues}</span>}
      </button>
      <AnimatePresence>
        {ouvert && (<>
          <div className="fixed inset-0 z-40" onClick={() => setOuvert(false)} />
          <motion.div initial={{ opacity: 0, y: -6, scale: .98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -6 }}
            className="card absolute right-0 z-50 mt-2 w-[380px] max-w-[calc(100vw-2rem)] overflow-hidden shadow-2xl">
            <div className="flex items-center justify-between border-b border-ink-100 px-4 py-3 dark:border-ink-800">
              <span className="text-[14px] font-semibold">Notifications</span>
              {non_lues > 0 && <button className="text-[12.5px] font-semibold text-brand-600" onClick={async () => { await post("/api/notifications/lu", {}); qc.invalidateQueries({ queryKey: ["notifications"] }); }}>Tout marquer comme lu</button>}
            </div>
            <div className="max-h-[420px] overflow-y-auto">
              {!data.length && <div className="px-4 py-10 text-center text-[13px] text-ink-500">Aucune notification.</div>}
              {data.map((n) => (
                <button key={n.id} onClick={async () => { setOuvert(false); await post("/api/notifications/lu", { ids: [n.id] }); qc.invalidateQueries({ queryKey: ["notifications"] }); if (n.lien) nav(n.lien); }}
                  className={clsx("flex w-full gap-3 border-b border-ink-100 px-4 py-3 text-left transition hover:bg-ink-50 dark:border-ink-800 dark:hover:bg-ink-850", !n.lu && "bg-brand-50/40 dark:bg-brand-500/5")}>
                  <span className={clsx("mt-1.5 h-2 w-2 shrink-0 rounded-full", couleur[n.niveau] || "bg-brand-500")} />
                  <span className="min-w-0">
                    <span className={clsx("block text-[13px]", !n.lu && "font-semibold")}>{n.titre}</span>
                    {n.message && <span className="mt-0.5 block truncate text-[12.5px] text-ink-500">{n.message}</span>}
                    <span className="mt-0.5 block text-[11.5px] text-ink-400">{relatif(n.quand)}</span>
                  </span>
                </button>
              ))}
            </div>
          </motion.div>
        </>)}
      </AnimatePresence>
    </div>
  );
}

/* ------------------------------------------------------------------ palette de commandes (Ctrl+K) */
function Palette({ ouverte, onClose }: { ouverte: boolean; onClose: () => void }) {
  const liens = useLiens();
  const { peut } = useSession();
  const nav = useNavigate();
  const [q, setQ] = useState("");
  const [i, setI] = useState(0);
  const actions = useMemo(() => [
    ...liens.map((l) => ({ libelle: l.libelle, aide: "Aller à", icone: l.icone, faire: () => nav(l.to) })),
    ...(peut("effets.executer") ? [{ libelle: "Nouvelle intégration d'effets", aide: "Action", icone: Landmark, faire: () => nav("/effets/nouveau") }] : []),
    ...(peut("rejets.executer") ? [{ libelle: "Importer des fichiers de rejet", aide: "Action", icone: FileWarning, faire: () => nav("/rejets/nouveau") }] : []),
    ...(peut("impots.executer") ? [{ libelle: "Intégrer des références d'impôts", aide: "Action", icone: Building2, faire: () => nav("/impots/nouveau") }] : []),
    ...(peut("facturation.preparer") ? [{ libelle: "Préparer une facturation IR", aide: "Action", icone: Receipt, faire: () => nav("/facturation/nouveau") }] : []),
    { libelle: "Changer de thème (clair / sombre)", aide: "Affichage", icone: Moon, faire: basculerTheme },
  ], [liens, nav, peut]);
  const res = actions.filter((a) => a.libelle.toLowerCase().includes(q.toLowerCase()));
  useEffect(() => { if (ouverte) { setQ(""); setI(0); } }, [ouverte]);
  return (
    <AnimatePresence>
      {ouverte && (
        <motion.div className="fixed inset-0 z-[90] bg-ink-950/40 p-4 pt-[14vh] backdrop-blur-sm" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={onClose}>
          <motion.div initial={{ opacity: 0, scale: .97, y: -10 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: .98 }} onMouseDown={(e) => e.stopPropagation()}
            className="card mx-auto w-full max-w-xl overflow-hidden shadow-2xl">
            <div className="flex items-center gap-3 border-b border-ink-100 px-4 dark:border-ink-800">
              <Search className="h-4 w-4 text-ink-400" />
              <input autoFocus value={q} onChange={(e) => { setQ(e.target.value); setI(0); }} placeholder="Aller à… ou lancer une action"
                className="h-14 flex-1 bg-transparent text-[15px] outline-none placeholder:text-ink-400"
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown") { e.preventDefault(); setI((x) => Math.min(res.length - 1, x + 1)); }
                  if (e.key === "ArrowUp") { e.preventDefault(); setI((x) => Math.max(0, x - 1)); }
                  if (e.key === "Enter" && res[i]) { res[i].faire(); onClose(); }
                  if (e.key === "Escape") onClose();
                }} />
              <kbd className="rounded-md border border-ink-200 px-1.5 py-0.5 text-[11px] text-ink-400 dark:border-ink-700">Échap</kbd>
            </div>
            <div className="max-h-[50vh] overflow-y-auto p-2">
              {res.map((a, k) => (
                <button key={a.libelle} onMouseEnter={() => setI(k)} onClick={() => { a.faire(); onClose(); }}
                  className={clsx("flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-[14px]", k === i ? "bg-brand-50 text-brand-800 dark:bg-brand-500/15 dark:text-white" : "text-ink-700 dark:text-ink-300")}>
                  <a.icone className="h-4 w-4 opacity-70" />{a.libelle}<span className="ml-auto text-[11.5px] text-ink-400">{a.aide}</span>
                </button>
              ))}
              {!res.length && <div className="px-3 py-8 text-center text-[13px] text-ink-500">Aucun résultat.</div>}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/* ------------------------------------------------------------------ menu utilisateur */
function MenuUtilisateur() {
  const { moi, deconnecter } = useSession();
  const [ouvert, setOuvert] = useState(false);
  if (!moi) return null;
  return (
    <div className="relative">
      <button onClick={() => setOuvert(!ouvert)} className="flex items-center gap-2.5 rounded-xl py-1 pl-1 pr-2.5 transition hover:bg-ink-100 dark:hover:bg-ink-800">
        <span className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-accent-400 to-accent-600 text-[13px] font-bold text-brand-950 shadow-sm">{initiales(moi.affichage)}</span>
        <span className="hidden text-left leading-tight lg:block">
          <span className="block max-w-[150px] truncate text-[13px] font-semibold">{moi.affichage}</span>
          <span className="block text-[11.5px] text-ink-500">{moi.libelle_role}</span>
        </span>
      </button>
      <AnimatePresence>
        {ouvert && (<>
          <div className="fixed inset-0 z-40" onClick={() => setOuvert(false)} />
          <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} className="card absolute right-0 z-50 mt-2 w-64 overflow-hidden p-1.5 shadow-2xl">
            <div className="px-3 py-2.5">
              <div className="truncate text-[14px] font-semibold">{moi.affichage}</div>
              <div className="truncate text-[12.5px] text-ink-500">{moi.email || moi.login}</div>
              <div className="mt-1.5"><span className="rounded-md bg-brand-50 px-2 py-0.5 text-[11.5px] font-semibold text-brand-700 dark:bg-brand-500/15 dark:text-brand-200">{moi.libelle_role}</span></div>
            </div>
            <div className="my-1 h-px bg-ink-100 dark:bg-ink-800" />
            <button onClick={() => { basculerTheme(); setOuvert(false); }} className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-[13.5px] hover:bg-ink-100 dark:hover:bg-ink-800">
              <Sun className="hidden h-4 w-4 dark:block" /><Moon className="h-4 w-4 dark:hidden" />Thème clair / sombre</button>
            <button onClick={deconnecter} className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-[13.5px] text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/10"><LogOut className="h-4 w-4" />Se déconnecter</button>
          </motion.div>
        </>)}
      </AnimatePresence>
    </div>
  );
}

/* ------------------------------------------------------------------ coquille */
export function Coquille({ children }: { children: ReactNode }) {
  const { env } = useSession();
  const [replie, setReplie] = useState(() => { try { return localStorage.getItem("menu_replie") === "1"; } catch { return false; } });
  const [mobile, setMobile] = useState(false);
  const [palette, setPalette] = useState(false);
  const loc = useLocation();
  useEffect(() => { setMobile(false); }, [loc.pathname]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPalette((p) => !p); } };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);
  const replier = () => { setReplie((r) => { try { localStorage.setItem("menu_replie", r ? "0" : "1"); } catch { /* */ } return !r; }); };
  return (
    <div className="flex h-full">
      <div className={clsx("fixed inset-x-0 top-0 z-[70] h-[3px]", env === "production" ? "bg-gradient-to-r from-rose-600 via-rose-400 to-rose-600" : "bg-gradient-to-r from-amber-400 via-accent-300 to-amber-400")} />
      <div className="sticky top-0 hidden h-screen shrink-0 lg:block"><Laterale replie={replie} onReplier={replier} /></div>
      <AnimatePresence>
        {mobile && (<>
          <motion.div className="fixed inset-0 z-[60] bg-ink-950/50 lg:hidden" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setMobile(false)} />
          <motion.div className="fixed inset-y-0 left-0 z-[61] lg:hidden" initial={{ x: -280 }} animate={{ x: 0 }} exit={{ x: -280 }} transition={{ type: "spring", stiffness: 380, damping: 36 }}>
            <Laterale replie={false} mobile onFermer={() => setMobile(false)} />
          </motion.div>
        </>)}
      </AnimatePresence>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 border-b border-ink-200/70 bg-ink-50/80 backdrop-blur-xl dark:border-ink-800 dark:bg-ink-950/75">
          <div className="mx-auto flex h-16 max-w-[1500px] items-center gap-3 px-4 sm:px-6 lg:px-8">
            <button className="rounded-xl p-2 text-ink-600 hover:bg-ink-100 dark:text-ink-300 dark:hover:bg-ink-800 lg:hidden" onClick={() => setMobile(true)} aria-label="Menu"><Menu className="h-5 w-5" /></button>
            <button onClick={() => setPalette(true)} className="hidden h-10 w-full max-w-sm items-center gap-2.5 rounded-xl border border-ink-200 bg-white px-3.5 text-[13.5px] text-ink-400 shadow-sm transition hover:border-brand-300 dark:border-ink-700 dark:bg-ink-900 sm:flex">
              <Search className="h-4 w-4" />Rechercher, aller à…<kbd className="ml-auto inline-flex items-center gap-0.5 rounded-md border border-ink-200 px-1.5 py-0.5 text-[11px] dark:border-ink-700"><Command className="h-3 w-3" />K</kbd>
            </button>
            <div className="ml-auto flex items-center gap-2.5">
              <SelecteurEnv />
              <Cloche />
              <MenuUtilisateur />
            </div>
          </div>
        </header>
        <main className="mx-auto w-full max-w-[1500px] flex-1 px-4 py-7 sm:px-6 lg:px-8">
          <motion.div key={loc.pathname} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .25, ease: "easeOut" }}>
            {children}
          </motion.div>
        </main>
      </div>
      <Palette ouverte={palette} onClose={() => setPalette(false)} />
    </div>
  );
}
