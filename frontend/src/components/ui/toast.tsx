import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from "lucide-react";

type Niveau = "succes" | "erreur" | "info" | "alerte";
interface Toast { id: number; niveau: Niveau; titre: string; texte?: string }
const Ctx = createContext<(niveau: Niveau, titre: string, texte?: string) => void>(() => {});
export const useToast = () => useContext(Ctx);

const ICONES = { succes: CheckCircle2, erreur: XCircle, info: Info, alerte: AlertTriangle };
const COULEURS = { succes: "text-emerald-500", erreur: "text-rose-500", info: "text-brand-500", alerte: "text-amber-500" };

export function ToastProvider({ children }: { children: ReactNode }) {
  const [liste, setListe] = useState<Toast[]>([]);
  const ajouter = useCallback((niveau: Niveau, titre: string, texte?: string) => {
    const id = Date.now() + Math.random();
    setListe((l) => [...l.slice(-3), { id, niveau, titre, texte }]);
    setTimeout(() => setListe((l) => l.filter((t) => t.id !== id)), niveau === "erreur" ? 9000 : 5000);
  }, []);
  return (
    <Ctx.Provider value={ajouter}>
      {children}
      <div className="pointer-events-none fixed bottom-5 right-5 z-[100] flex w-[380px] max-w-[calc(100vw-2.5rem)] flex-col gap-2.5" role="status">
        <AnimatePresence>
          {liste.map((t) => {
            const I = ICONES[t.niveau];
            return (
              <motion.div key={t.id} layout initial={{ opacity: 0, y: 16, scale: .97 }} animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, x: 40 }} transition={{ type: "spring", stiffness: 380, damping: 30 }}
                className="pointer-events-auto flex items-start gap-3 rounded-2xl border border-ink-200/80 bg-white/95 p-4 shadow-xl backdrop-blur dark:border-ink-700 dark:bg-ink-850/95">
                <I className={`mt-0.5 h-5 w-5 shrink-0 ${COULEURS[t.niveau]}`} />
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold">{t.titre}</div>
                  {t.texte && <div className="mt-0.5 text-[13px] text-ink-500 dark:text-ink-400">{t.texte}</div>}
                </div>
                <button onClick={() => setListe((l) => l.filter((x) => x.id !== t.id))} className="text-ink-400 hover:text-ink-700 dark:hover:text-ink-200" aria-label="Fermer">
                  <X className="h-4 w-4" />
                </button>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </Ctx.Provider>
  );
}
