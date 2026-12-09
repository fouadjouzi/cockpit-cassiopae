export type Statut = "preparation" | "attente_validation" | "valide" | "en_cours" | "termine" | "termine_alerte" | "echec" | "annule";

export interface Etape { code: string; libelle: string; statut: "attente" | "en_cours" | "ok" | "alerte" | "erreur" | "ignore"; debut?: string | null; fin?: string | null; message?: string }

export interface Operation {
  id: string; module: string; type: string; titre: string; env: string; statut: Statut; libelle_statut: string; origine: string;
  cree_par: string; cree_par_nom?: string; cree_le: string; maj_le: string; valide_par?: string; valide_par_nom?: string; valide_le?: string;
  lance_par?: string; lance_par_nom?: string; lance_le?: string; fini_le?: string; parametres: Record<string, any>; resume: Record<string, any>;
  etapes: Etape[]; erreur?: string | null; log?: string; fichiers?: string[]; occupe?: string | null;
}

export interface Utilisateur {
  login: string; nom?: string; email?: string; service?: string; role: string; libelle_role: string; actif: number; affichage: string;
  permissions: string[]; environnements: string[]; derniere_connexion?: string; cree_le?: string; cree_par?: string; preferences?: Record<string, any>;
}

export interface Config { nom: string; mode: string; annuaire: boolean; domaine: string; environnements: { code: string; libelle: string }[] }

export interface Tache {
  code: string; module: string; libelle: string; description: string; env: string; actif: boolean; jours: (number | "fin")[]; heure: string;
  destinataires: string[]; options: Record<string, any>; derniere_execution?: string; derniere_operation?: string; dernier_statut?: string;
  prochaine?: string | null; maj_par?: string; maj_le?: string;
}
