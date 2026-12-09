const nf2 = new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const nf0 = new Intl.NumberFormat("fr-FR");
const compact = new Intl.NumberFormat("fr-FR", { notation: "compact", maximumFractionDigits: 1 });

export const montant = (v?: number | null) => nf2.format(v || 0);
export const nombre = (v?: number | null) => nf0.format(v || 0);
export const compacte = (v?: number | null) => compact.format(v || 0);
export const pluriel = (n: number, mot: string, motPluriel?: string) => `${nombre(n)} ${n > 1 ? motPluriel || mot + "s" : mot}`;

const MOIS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
const MOIS_LONGS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

export function dateFr(iso?: string | null) {
  if (!iso) return "";
  const [a, m, j] = iso.slice(0, 10).split("-");
  return `${j}/${m}/${a}`;
}
export function dateHeure(iso?: string | null) {
  if (!iso) return "";
  return `${dateFr(iso)} ${iso.slice(11, 16)}`;
}
export function dateCourte(iso?: string | null) {
  if (!iso) return "";
  const d = new Date(iso.slice(0, 10) + "T00:00:00");
  return `${d.getDate()} ${MOIS[d.getMonth()]}`;
}
export function moisLong(d: Date) { return `${MOIS_LONGS[d.getMonth()]} ${d.getFullYear()}`; }
export function isoJour(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
export function relatif(iso?: string | null) {
  if (!iso) return "";
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 0) {
    const f = -s;
    if (f < 3600) return `dans ${Math.max(1, Math.round(f / 60))} min`;
    if (f < 86400) return `dans ${Math.round(f / 3600)} h`;
    return `dans ${Math.round(f / 86400)} j`;
  }
  if (s < 60) return "à l'instant";
  if (s < 3600) return `il y a ${Math.round(s / 60)} min`;
  if (s < 86400) return `il y a ${Math.round(s / 3600)} h`;
  if (s < 86400 * 7) return `il y a ${Math.round(s / 86400)} j`;
  return dateFr(iso);
}
export function duree(debut?: string | null, fin?: string | null) {
  if (!debut) return "";
  const s = Math.max(0, ((fin ? new Date(fin) : new Date()).getTime() - new Date(debut).getTime()) / 1000);
  if (s < 60) return `${Math.round(s)} s`;
  return `${Math.floor(s / 60)} min ${String(Math.round(s % 60)).padStart(2, "0")} s`;
}
export function initiales(nom: string) {
  return nom.split(/[\s.\-_(]+/).filter(Boolean).slice(0, 2).map((x) => x[0]?.toUpperCase()).join("");
}
export function salutation() {
  const h = new Date().getHours();
  return h < 5 ? "Bonne nuit" : h < 18 ? "Bonjour" : "Bonsoir";
}
