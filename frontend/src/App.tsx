import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { SessionProvider, useSession } from "@/lib/session";
import { ToastProvider } from "@/components/ui/toast";
import { Coquille } from "@/layout/Coquille";
import Connexion from "@/pages/Connexion";
import TableauDeBord from "@/pages/TableauDeBord";
import { EffetsDetail, EffetsListe, EffetsNouveau } from "@/pages/Effets";
import { RejetsDetail, RejetsListe, RejetsNouveau } from "@/pages/Rejets";
import { ImpotsDetail, ImpotsListe, ImpotsNouveau } from "@/pages/Impots";
import { FacturationDetail, FacturationFiltres, FacturationListe, FacturationNouveau } from "@/pages/Facturation";
import { OutilDetail, Outils } from "@/pages/Outils";
import Supervision from "@/pages/Supervision";
import Administration from "@/pages/Administration";
import { Carte, Vide } from "@/components/ui";

const client = new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false, staleTime: 2000 } } });

function Protege({ droit, children }: { droit?: string | ((p: string[]) => boolean); children: JSX.Element }) {
  const { moi } = useSession();
  const ok = !droit || (typeof droit === "string" ? moi?.permissions.includes(droit) : droit(moi?.permissions || []));
  return ok ? children : <Carte><Vide titre="Accès non autorisé" texte="Votre rôle ne permet pas d'ouvrir cette page. Demandez l'accès à un administrateur." /></Carte>;
}

function Racine() {
  const { moi, chargement } = useSession();
  if (chargement) return <div className="grid h-full place-items-center"><Loader2 className="h-7 w-7 animate-spin text-brand-500" /></div>;
  if (!moi) return <Connexion />;
  return (
    <Coquille>
      <Routes>
        <Route path="/" element={<TableauDeBord />} />
        <Route path="/effets" element={<Protege droit="effets.voir"><EffetsListe /></Protege>} />
        <Route path="/effets/nouveau" element={<Protege droit="effets.executer"><EffetsNouveau /></Protege>} />
        <Route path="/effets/:id" element={<Protege droit="effets.voir"><EffetsDetail /></Protege>} />
        <Route path="/rejets" element={<Protege droit="rejets.voir"><RejetsListe /></Protege>} />
        <Route path="/rejets/nouveau" element={<Protege droit="rejets.executer"><RejetsNouveau /></Protege>} />
        <Route path="/rejets/:id" element={<Protege droit="rejets.voir"><RejetsDetail /></Protege>} />
        <Route path="/impots" element={<Protege droit="impots.voir"><ImpotsListe /></Protege>} />
        <Route path="/impots/nouveau" element={<Protege droit="impots.executer"><ImpotsNouveau /></Protege>} />
        <Route path="/impots/:id" element={<Protege droit="impots.voir"><ImpotsDetail /></Protege>} />
        <Route path="/facturation" element={<Protege droit="facturation.voir"><FacturationListe /></Protege>} />
        <Route path="/facturation/nouveau" element={<Protege droit="facturation.preparer"><FacturationNouveau /></Protege>} />
        <Route path="/facturation/filtres" element={<Protege droit="facturation.regler"><FacturationFiltres /></Protege>} />
        <Route path="/facturation/:id" element={<Protege droit="facturation.voir"><FacturationDetail /></Protege>} />
        <Route path="/outils" element={<Protege droit={(p) => p.some((x) => x.startsWith("outils."))}><Outils /></Protege>} />
        <Route path="/outils/:id" element={<Protege droit={(p) => p.some((x) => x.startsWith("outils."))}><OutilDetail /></Protege>} />
        <Route path="/supervision" element={<Protege droit="taches.voir"><Supervision /></Protege>} />
        <Route path="/administration" element={<Protege droit={(p) => p.some((x) => x.startsWith("admin."))}><Administration /></Protege>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Coquille>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={client}>
      <BrowserRouter>
        <ToastProvider>
          <SessionProvider><Racine /></SessionProvider>
        </ToastProvider>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
