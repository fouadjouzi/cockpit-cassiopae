import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api, definirEnv, surSessionExpiree } from "./api";
import type { Config, Utilisateur } from "./types";

interface Session {
  config: Config | null;
  moi: Utilisateur | null;
  env: string;
  messageConnexion: string;
  chargement: boolean;
  changerEnv: (e: string) => void;
  connecte: (u: Utilisateur) => void;
  deconnecter: () => Promise<void>;
  peut: (...droits: string[]) => boolean;
  libelleEnv: (e?: string) => string;
}

const Ctx = createContext<Session>(null as unknown as Session);
export const useSession = () => useContext(Ctx);

function envInitial(u: Utilisateur | null): string {
  let e: string | null = null;
  try { e = localStorage.getItem(`env:${u?.login}`); } catch { /* stockage indisponible */ }
  const dispo = u?.environnements || [];
  return e && dispo.includes(e) ? e : dispo.includes("recette") ? "recette" : dispo[0] || "recette";
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [config, setConfig] = useState<Config | null>(null);
  const [moi, setMoi] = useState<Utilisateur | null>(null);
  const [env, setEnv] = useState("recette");
  const [chargement, setChargement] = useState(true);
  const [messageConnexion, setMessage] = useState("");
  const qc = useQueryClient();

  useEffect(() => {
    surSessionExpiree((msg) => { setMoi(null); setMessage(msg); qc.clear(); });
    (async () => {
      try { setConfig(await api<Config>("/api/config")); } catch { /* serveur injoignable : écran de connexion */ }
      try {
        const r = await fetch("/api/session", { credentials: "same-origin" });
        if (r.ok) { const u = await r.json(); const e = envInitial(u); definirEnv(e); setEnv(e); setMoi(u); }
      } finally { setChargement(false); }
    })();
  }, [qc]);

  const changerEnv = useCallback((e: string) => {
    definirEnv(e); setEnv(e);
    try { localStorage.setItem(`env:${moi?.login}`, e); } catch { /* */ }
    qc.invalidateQueries();
  }, [moi, qc]);

  const connecte = useCallback((u: Utilisateur) => {
    const e = envInitial(u); definirEnv(e); setEnv(e); setMessage(""); setMoi(u);
  }, []);

  const deconnecter = useCallback(async () => {
    await fetch("/api/session", { method: "DELETE", credentials: "same-origin" }).catch(() => {});
    setMoi(null); qc.clear();
  }, [qc]);

  const valeur = useMemo<Session>(() => ({
    config, moi, env, chargement, messageConnexion, changerEnv, connecte, deconnecter,
    peut: (...d) => !!moi && d.every((x) => moi.permissions.includes(x)),
    libelleEnv: (e) => config?.environnements.find((x) => x.code === (e || env))?.libelle || e || env,
  }), [config, moi, env, chargement, messageConnexion, changerEnv, connecte, deconnecter]);

  return <Ctx.Provider value={valeur}>{children}</Ctx.Provider>;
}

export function basculerTheme() {
  const sombre = !document.documentElement.classList.contains("dark");
  document.documentElement.classList.toggle("dark", sombre);
  try { localStorage.setItem("theme", sombre ? "dark" : "light"); } catch { /* */ }
}
