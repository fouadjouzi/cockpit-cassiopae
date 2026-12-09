/* Appels au serveur du cockpit. L'environnement choisi (recette / production) part dans l'en-tête X-Environnement. */

let envCourant = "recette";
let surExpiration: (msg: string) => void = () => {};

export function definirEnv(e: string) { envCourant = e; }
export function lireEnv() { return envCourant; }
export function surSessionExpiree(f: (msg: string) => void) { surExpiration = f; }

export class ErreurApi extends Error {
  constructor(public statut: number, message: string) { super(message); }
}

export async function api<T = any>(chemin: string, options: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, headers, ...reste } = options;
  const r = await fetch(chemin, {
    credentials: "same-origin",
    ...reste,
    headers: { "X-Environnement": envCourant, ...(json !== undefined ? { "Content-Type": "application/json" } : {}), ...(headers || {}) },
    body: json !== undefined ? JSON.stringify(json) : reste.body,
  });
  const texte = await r.text();
  let corps: any = null;
  try { corps = texte ? JSON.parse(texte) : null; } catch { corps = texte; }
  if (r.status === 401 && chemin !== "/api/session") surExpiration(corps?.detail || "Session expirée");
  if (!r.ok) throw new ErreurApi(r.status, (corps && corps.detail) || `Erreur ${r.status}`);
  return corps as T;
}

export const post = <T = any>(chemin: string, json: unknown = {}) => api<T>(chemin, { method: "POST", json });
export const put = <T = any>(chemin: string, json: unknown) => api<T>(chemin, { method: "PUT", json });
export const patch = <T = any>(chemin: string, json: unknown) => api<T>(chemin, { method: "PATCH", json });

export function lienFichier(opId: string, nom: string) { return `/api/operations/${opId}/fichiers/${encodeURIComponent(nom)}`; }

export function lireEnBase64(f: File): Promise<string> {
  return new Promise((ok, ko) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(",", 2)[1] || "");
    r.onerror = () => ko(new Error("Lecture du fichier impossible"));
    r.readAsDataURL(f);
  });
}

/* Téléchargement d'un fichier servi avec l'en-tête d'environnement (les liens simples ne l'envoient pas). */
export async function telecharger(chemin: string, nom: string) {
  const r = await fetch(chemin, { credentials: "same-origin", headers: { "X-Environnement": envCourant } });
  if (!r.ok) throw new ErreurApi(r.status, (await r.json().catch(() => ({})))?.detail || "Téléchargement impossible");
  const url = URL.createObjectURL(await r.blob());
  const a = Object.assign(document.createElement("a"), { href: url, download: nom });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
