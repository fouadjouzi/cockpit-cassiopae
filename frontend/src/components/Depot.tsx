import { useRef, useState } from "react";
import clsx from "clsx";
import { motion } from "framer-motion";
import { FileUp } from "lucide-react";

/* Zone de dépôt de fichiers (glisser-déposer ou parcourir). */
export function Depot({ onFichiers, multiple, accept, titre, texte }: { onFichiers: (f: File[]) => void; multiple?: boolean; accept?: string; titre: string; texte?: string }) {
  const [survol, setSurvol] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  return (
    <motion.div whileHover={{ scale: 1.005 }} onClick={() => ref.current?.click()}
      onDragOver={(e) => { e.preventDefault(); setSurvol(true); }} onDragLeave={() => setSurvol(false)}
      onDrop={(e) => { e.preventDefault(); setSurvol(false); onFichiers(Array.from(e.dataTransfer.files)); }}
      className={clsx("group relative cursor-pointer overflow-hidden rounded-2xl border-2 border-dashed px-6 py-10 text-center transition",
        survol ? "border-brand-500 bg-brand-50/70 dark:bg-brand-500/10" : "border-ink-200 hover:border-brand-400 hover:bg-brand-50/30 dark:border-ink-700 dark:hover:bg-brand-500/5")}
      role="button" tabIndex={0} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && ref.current?.click()}>
      <div className="mx-auto mb-3 grid h-14 w-14 place-items-center rounded-2xl bg-gradient-to-br from-brand-500 to-brand-700 text-white shadow-lift transition group-hover:scale-105">
        <FileUp className="h-6 w-6" />
      </div>
      <div className="text-[15px] font-semibold">{titre}</div>
      <div className="mt-1 text-[13px] text-ink-500">{texte || "Glissez-déposez ici, ou cliquez pour parcourir"}</div>
      <input ref={ref} type="file" className="hidden" multiple={multiple} accept={accept}
        onChange={(e) => { onFichiers(Array.from(e.target.files || [])); e.target.value = ""; }} />
    </motion.div>
  );
}
