"""Règles de préparation du fichier d'effets (reprise fidèle du mode opératoire).

Entrée : lignes issues de la requête BO (dictionnaires, clés en MAJUSCULES) avec au minimum
    CODE_CLIENT, CODE_CONTRAT, DATE_ECHEANCE, MONTANT, BANQUE, NEWREFERENCE, REFERENCE
Sortie : lignes normalisées + contrôles, puis contenu CSV attendu par batchrunproc (-coEFFET).
"""
from __future__ import annotations

import datetime as dt
from collections import Counter, defaultdict
from decimal import Decimal, InvalidOperation

COLONNES_OBLIGATOIRES = [
    "CODE_CLIENT", "CODE_CONTRAT", "DATE_ECHEANCE", "MONTANT", "BANQUE", "NEWREFERENCE", "REFERENCE",
]
# Ordre exact des colonnes du fichier CSV du batch (sans en-tête)
COLONNES_CSV = ["CODE_CLIENT", "CODE_CONTRAT", "DATE_ECHEANCE", "MONTANT", "BANQUE", "NEWREFERENCE"]


def _vide(v) -> bool:
    return v is None or (isinstance(v, str) and v.strip() == "")


def _texte_entier(v) -> str:
    """Valeur -> texte sans '.0' parasite (cas d'un nombre lu depuis Excel/Oracle)."""
    if v is None:
        return ""
    if isinstance(v, float) and v.is_integer():
        return str(int(v))
    if isinstance(v, Decimal) and v == v.to_integral_value():
        return str(int(v))
    s = str(v).strip()
    if s.endswith(".0") and s[:-2].isdigit():
        s = s[:-2]
    return s


def normaliser_code_client(v) -> tuple[str, bool]:
    """Étape 3 : code client sur exactement 6 chiffres (zéros à gauche). Retourne (code, complété?)."""
    s = _texte_entier(v)
    if s.isdigit() and len(s) < 6:
        return s.zfill(6), True
    return s, False


def normaliser_montant(v) -> Decimal:
    """Étape 4 : séparateur décimal ',' -> '.', valeur numérique."""
    if isinstance(v, Decimal):
        return v
    if isinstance(v, (int, float)):
        return Decimal(str(v))
    s = str(v).strip().replace(" ", "").replace(" ", "").replace(",", ".")
    return Decimal(s)


def format_montant(d: Decimal) -> str:
    """25000,00 -> 25000 ; 1500,50 -> 1500.5 ; 485521,73 -> 485521.73 (comme Excel enregistre en CSV)."""
    d = d.quantize(Decimal("0.01"))
    s = format(d.normalize(), "f")
    return s


def normaliser_date(v) -> dt.date:
    if isinstance(v, dt.datetime):
        return v.date()
    if isinstance(v, dt.date):
        return v
    s = str(v).strip()
    for f in ("%d/%m/%Y", "%Y-%m-%d", "%d-%m-%Y", "%d/%m/%y", "%Y-%m-%d %H:%M:%S", "%d/%m/%Y %H:%M:%S"):
        try:
            return dt.datetime.strptime(s, f).date()
        except ValueError:
            continue
    raise ValueError(f"date illisible : {s!r}")


def preparer_lignes(lignes_brutes: list[dict], echeance: dt.date) -> dict:
    """Applique toutes les règles et contrôles. Ne bloque rien : chaque ligne porte ses anomalies."""
    if lignes_brutes:
        cles = {k.upper() for k in lignes_brutes[0].keys()}
        manquantes = [c for c in COLONNES_OBLIGATOIRES if c not in cles]
        if manquantes:
            raise ValueError(
                "La requête d'extraction ne renvoie pas les colonnes obligatoires : " + ", ".join(manquantes)
            )

    lignes = []
    for i, brute in enumerate(lignes_brutes, start=1):
        b = {k.upper(): v for k, v in brute.items()}
        anomalies: list[tuple[str, str]] = []  # (niveau, message)

        code_client, complete = normaliser_code_client(b["CODE_CLIENT"])
        if complete:
            anomalies.append(("info", "Code client complété à 6 chiffres"))
        if not (code_client.isdigit() and len(code_client) == 6):
            anomalies.append(("erreur", f"Code client invalide ({code_client or 'vide'})"))

        code_contrat = _texte_entier(b["CODE_CONTRAT"])
        if not code_contrat:
            anomalies.append(("erreur", "Code contrat vide"))

        try:
            date_ech = normaliser_date(b["DATE_ECHEANCE"])
            date_txt = date_ech.strftime("%d/%m/%Y")
            if date_ech != echeance:
                anomalies.append(("erreur", f"Échéance {date_txt} ≠ échéance choisie"))
        except ValueError as e:
            date_txt = str(b["DATE_ECHEANCE"])
            anomalies.append(("erreur", str(e)))

        try:
            montant = normaliser_montant(b["MONTANT"])
            montant_txt = format_montant(montant)
            if montant <= 0:
                anomalies.append(("erreur", "Montant nul ou négatif"))
        except (InvalidOperation, ValueError):
            montant = Decimal(0)
            montant_txt = str(b["MONTANT"])
            anomalies.append(("erreur", f"Montant illisible ({b['MONTANT']!r})"))

        banque = "" if _vide(b["BANQUE"]) else str(b["BANQUE"]).strip()
        if not banque:
            anomalies.append(("erreur", "Banque chaîne vide"))

        # Étape 2 : NEWREFERENCE vide -> valeur de REFERENCE
        ref_remplacee = False
        if _vide(b["NEWREFERENCE"]):
            ref = _texte_entier(b["REFERENCE"])
            ref_remplacee = True
            if ref:
                anomalies.append(("info", "NEWREFERENCE vide : REFERENCE reprise"))
            else:
                anomalies.append(("erreur", "NEWREFERENCE et REFERENCE vides"))
        else:
            ref = _texte_entier(b["NEWREFERENCE"])

        # Un « ; » ou un retour à la ligne dans une valeur décalerait les colonnes du CSV (ORA-00913 « trop de valeurs »)
        for nom, val in (("Code client", code_client), ("Code contrat", code_contrat), ("Banque", banque), ("Référence", ref)):
            if any(c in str(val) for c in ";\r\n"):
                anomalies.append(("erreur", f"{nom} contient un caractère interdit (« ; » ou retour à la ligne) : {str(val)!r}"))

        niveaux = {n for n, _ in anomalies}
        niveau = "erreur" if "erreur" in niveaux else ("info" if "info" in niveaux else "ok")
        extras = {k: (v.isoformat() if isinstance(v, (dt.date, dt.datetime)) else v)
                  for k, v in b.items() if k not in COLONNES_OBLIGATOIRES}
        for k, v in extras.items():
            if isinstance(v, Decimal):
                extras[k] = float(v)

        lignes.append({
            "_id": i,
            "CODE_CLIENT": code_client,
            "CODE_CONTRAT": code_contrat,
            "DATE_ECHEANCE": date_txt,
            "MONTANT": montant_txt,
            "MONTANT_NUM": float(montant),
            "BANQUE": banque,
            "NEWREFERENCE": ref,
            "REF_REMPLACEE": ref_remplacee,
            "CLIENT_COMPLETE": complete,
            "niveau": niveau,
            "anomalies": [m for _, m in anomalies],
            "extras": extras,
        })

    # Contrôles transverses : doublons
    cpt_contrat = Counter(l["CODE_CONTRAT"] for l in lignes)
    cpt_ref = Counter(l["NEWREFERENCE"] for l in lignes if l["NEWREFERENCE"])
    for l in lignes:
        if cpt_contrat[l["CODE_CONTRAT"]] > 1:
            l["anomalies"].append("Contrat présent plusieurs fois")
            if l["niveau"] == "ok":
                l["niveau"] = "alerte"
        if l["NEWREFERENCE"] and cpt_ref[l["NEWREFERENCE"]] > 1:
            l["anomalies"].append("Référence présente plusieurs fois")
            if l["niveau"] in ("ok", "info"):
                l["niveau"] = "alerte"

    return {"lignes": lignes, "stats": statistiques(lignes)}


def statistiques(lignes: list[dict]) -> dict:
    par_banque: dict[str, dict] = defaultdict(lambda: {"nb": 0, "total": Decimal(0)})
    total = Decimal(0)
    for l in lignes:
        m = Decimal(l["MONTANT"]) if _est_decimal(l["MONTANT"]) else Decimal(0)
        par_banque[l["BANQUE"] or "?"]["nb"] += 1
        par_banque[l["BANQUE"] or "?"]["total"] += m
        total += m
    return {
        "nb": len(lignes),
        "total": float(total),
        "nb_erreurs": sum(1 for l in lignes if l["niveau"] == "erreur"),
        "nb_alertes": sum(1 for l in lignes if l["niveau"] == "alerte"),
        "nb_ref_remplacees": sum(1 for l in lignes if l["REF_REMPLACEE"]),
        "nb_clients_completes": sum(1 for l in lignes if l["CLIENT_COMPLETE"]),
        "par_banque": sorted(
            ({"banque": k, "nb": v["nb"], "total": float(v["total"])} for k, v in par_banque.items()),
            key=lambda x: -x["total"],
        ),
    }


def _est_decimal(s: str) -> bool:
    try:
        Decimal(s)
        return True
    except (InvalidOperation, ValueError):
        return False


def generer_csv(lignes: list[dict], separateur: str = ";", fin_de_ligne: str = "\r\n") -> str:
    """Étape 5 : CSV sans en-tête, séparateur ';'. Refuse toute ligne qui n'aurait pas exactement 6 colonnes."""
    sortie = []
    for l in lignes:
        valeurs = [str(l[c]).strip() for c in COLONNES_CSV]
        if any(any(ch in v for ch in (separateur, "\r", "\n")) for v in valeurs):
            raise ValueError(f"Ligne {l.get('_id')} (contrat {l.get('CODE_CONTRAT')}) : une valeur contient « ; » ou un retour à la ligne, "
                             "le fichier aurait des colonnes en trop. Écartez cette ligne avant de lancer.")
        sortie.append(separateur.join(valeurs) + fin_de_ligne)
    return "".join(sortie)


def nom_fichier(echeance: dt.date) -> str:
    return f"FICHIER_EFFET_{echeance.strftime('%d-%m-%Y')}.csv"
