"""Rejets d'effets : un fichier par banque -> conversion (remplace la moulinette Access) -> BatchImpPaymentFile.

Conversion constatée sur BQD (fichier banque -> fichier intégré par le batch) :
  - montant en centimes, sans séparateur      86506.62  -> 8650662
  - guillemets retirés                        "6358751" -> 6358751
  - code client sur 6 chiffres                5607      -> 005607
  - autres colonnes inchangées, séparateur « ; »
Un profil par banque (config.toml [rejets.banques.CODE]) permet les exceptions (ex. colonnes permutées chez BQB).
"""
from __future__ import annotations

import datetime as dt
import ntpath
import random
import re
from collections import Counter
from decimal import Decimal, InvalidOperation

from ... import db, execution, operations, rapports
from ...config import CFG
from ...config import env as config_env

# Positions (1 = première colonne) dans le fichier de la banque
COL_MONTANT, COL_REFERENCE, COL_DATE_REJET, COL_ECHEANCE, COL_CLIENT, COL_CONTRAT = 1, 2, 3, 4, 6, 7
NB_COLONNES = 11

PROFILS_DEFAUT = {
    "BQA": {"libelle": "Banque A", "motifs": ["BQA"]},
    # BQB : date d'échéance (col. 3) et date de rejet (col. 4) inversées par rapport aux autres banques
    # (constaté sur Fichier_Rejet_SOCIETE_LEASING_25-10-2026.txt) ; à valider en recette avec le batch.
    "BQB": {"libelle": "Banque B", "motifs": ["BQB"], "permuter": [[3, 4]], "a_confirmer": True},
    "BQC": {"libelle": "Banque C", "motifs": ["BQC"]},
    "BQD": {"libelle": "Banque D", "motifs": ["BQD"]},
    "BQL": {"libelle": "Banque L", "motifs": ["BQL"]},
    "BQM": {"libelle": "Banque M", "motifs": ["BQM", "BANQUEM"]},
}
RE_OK = re.compile(r"Traitement OK\s+(\S+)")
RE_KO = re.compile(r"Traitement KO\s+(\S+)\s*:\s*(.*)")


def profils() -> dict:
    p = {k: dict(v) for k, v in PROFILS_DEFAUT.items()}
    for code, v in (CFG["rejets"].get("banques") or {}).items():
        p[code.upper()] = {**p.get(code.upper(), {"libelle": code, "motifs": [code.upper()]}), **v}
    return p


def detecter(nom_fichier: str) -> str | None:
    n = re.sub(r"[^A-Z]", "", nom_fichier.upper())
    for code, p in profils().items():
        if any(m.replace(" ", "") in n for m in p["motifs"]):
            return code
    return None


def format_bqb(contenu: bytes) -> bool | None:
    """Reconnaît le format BQB au contenu : « ; » en fin de ligne et colonne 3 (échéance) antérieure à la colonne 4 (rejet).
    True = format BQB, False = format standard, None = indéterminé (fichier vide ou dates illisibles)."""
    texte = contenu.decode("cp1252", errors="replace")
    votes = Counter()
    for brute in texte.splitlines():
        if not brute.strip():
            continue
        cols = [c.strip().strip('"').strip() for c in brute.split(";")]
        try:
            d3, d4 = (dt.datetime.strptime(cols[i], "%d/%m/%Y").date() for i in (2, 3))
        except (ValueError, IndexError):
            continue
        if d3 != d4:
            votes["bqb" if d3 < d4 else "std"] += 1
    if not votes:
        return None
    return votes["bqb"] > votes["std"]


def _montant_centimes(v: str) -> tuple[str, Decimal]:
    d = Decimal(v.replace(" ", "").replace(",", "."))
    return str(int((d * 100).quantize(Decimal(1)))), d


def _lire(code: str, contenu: bytes) -> list[tuple[int, str, list[str]]]:
    """Lignes du fichier banque, colonnes nettoyées et remises dans l'ordre standard (profil de la banque)."""
    p = profils()[code]
    texte = contenu.decode("utf-8-sig", errors="replace") if contenu[:3] == b"\xef\xbb\xbf" else contenu.decode("cp1252", errors="replace")
    res = []
    for num, brute in enumerate(texte.splitlines(), start=1):
        if not brute.strip():
            continue
        cols = [c.strip().strip('"').strip() for c in brute.split(";")]
        while len(cols) > int(p.get("nb_colonnes", NB_COLONNES)) and cols[-1] == "":
            cols.pop()                                        # « ; » final (fichiers BQB)
        for a, b in [tuple(x) for x in p.get("permuter") or []]:
            if max(a, b) <= len(cols):
                cols[a - 1], cols[b - 1] = cols[b - 1], cols[a - 1]
        res.append((num, brute, cols))
    return res


def echeance_fichier(code: str, contenu: bytes) -> dt.date | None:
    """Échéance lue dans le fichier : la date la plus fréquente de la colonne échéance (col. 4, col. 3 chez BQB avant remise en ordre)."""
    dates = Counter()
    for _, _, cols in _lire(code, contenu):
        try:
            dates[dt.datetime.strptime(cols[COL_ECHEANCE - 1], "%d/%m/%Y").date()] += 1
        except (ValueError, IndexError):
            pass
    return dates.most_common(1)[0][0] if dates else None


def convertir(code: str, contenu: bytes, echeance: dt.date | None = None) -> dict:
    """Convertit le fichier d'une banque. Renvoie {lignes:[...], fichier, echeance, nb, total, nb_erreurs, nb_alertes}."""
    p = profils()[code]
    echeance = echeance or echeance_fichier(code, contenu)
    lignes, sorties = [], []
    for num, brute, cols in _lire(code, contenu):
        anomalies: list[tuple[str, str]] = []
        if len(cols) != int(p.get("nb_colonnes", NB_COLONNES)):
            anomalies.append(("erreur", f"{len(cols)} colonnes au lieu de {p.get('nb_colonnes', NB_COLONNES)}"))
        montant = Decimal(0)
        try:
            cols[COL_MONTANT - 1], montant = _montant_centimes(cols[COL_MONTANT - 1])
            if montant <= 0:
                anomalies.append(("erreur", "Montant nul ou négatif"))
        except (InvalidOperation, IndexError):
            anomalies.append(("erreur", "Montant illisible"))
        if len(cols) >= COL_CLIENT:
            c = cols[COL_CLIENT - 1]
            if c.isdigit() and len(c) < 6:
                cols[COL_CLIENT - 1] = c.zfill(6)
            elif not (c.isdigit() and len(c) == 6):
                anomalies.append(("erreur", f"Code client invalide ({c or 'vide'})"))
        for pos, lib in ((COL_DATE_REJET, "Date de rejet"), (COL_ECHEANCE, "Échéance")):
            try:
                d = dt.datetime.strptime(cols[pos - 1], "%d/%m/%Y").date()
                if pos == COL_ECHEANCE and d != echeance:
                    anomalies.append(("alerte", f"Échéance {cols[pos - 1]} différente du reste du fichier ({echeance:%d/%m/%Y})"))
            except (ValueError, IndexError):
                anomalies.append(("erreur", f"{lib} illisible"))
        niveau = "erreur" if any(n == "erreur" for n, _ in anomalies) else "alerte" if anomalies else "ok"
        ligne = ";".join(cols)
        lignes.append({"num": num, "avant": brute, "apres": ligne, "montant": float(montant),
                       "client": cols[COL_CLIENT - 1] if len(cols) >= COL_CLIENT else "",
                       "contrat": cols[COL_CONTRAT - 1] if len(cols) >= COL_CONTRAT else "",
                       "reference": cols[COL_REFERENCE - 1] if len(cols) >= COL_REFERENCE else "",
                       "niveau": niveau, "anomalies": [m for _, m in anomalies]})
        if niveau != "erreur":
            sorties.append(ligne)
    doublons = Counter(l["reference"] for l in lignes if l["reference"])
    for l in lignes:
        if doublons[l["reference"]] > 1:
            l["anomalies"].append("Référence présente plusieurs fois")
            if l["niveau"] == "ok":
                l["niveau"] = "alerte"
    fichier = "".join(s + "\r\n" for s in sorties)
    return {"lignes": lignes, "fichier": fichier, "echeance": echeance, "nb": len(lignes), "nb_retenues": len(sorties),
            "total": float(sum(Decimal(str(l["montant"])) for l in lignes if l["niveau"] != "erreur")),
            "nb_erreurs": sum(l["niveau"] == "erreur" for l in lignes), "nb_alertes": sum(l["niveau"] == "alerte" for l in lignes)}


def chemins(env: str, code: str, echeance: dt.date) -> dict:
    base = config_env(env)["serveur_batch"]["dossier_rejets"]
    rep = ntpath.join(base, f"{echeance:%Y}", f"Prel_PRD{echeance:%m%Y}", f"{echeance:%d}", code)
    return {"dossier": rep, "fichier": ntpath.join(rep, f"FichierRejet{code}.txt"), "log": ntpath.join(rep, f"log_rejet{code}.txt")}


def analyser_log(texte: str) -> dict:
    ok, ko = [], []
    for l in (texte or "").splitlines():
        m = RE_KO.search(l)
        if m:
            parts = m.group(1).split("-")
            ko.append({"identifiant": m.group(1), "client": parts[0] if parts else "", "contrat": parts[1] if len(parts) > 1 else "",
                       "motif": m.group(2).replace("Batch ImpPaymentFile:", "").strip()})
            continue
        m = RE_OK.search(l)
        if m:
            ok.append(m.group(1))
    return {"nb_ok": len(ok), "nb_ko": len(ko), "ko": ko,
            "nb_rejets_reglement": len(re.findall(r"Rejet Reglement", texte or "")),
            "nb_annulations": len(re.findall(r"Annulation Regid", texte or ""))}


# --------------------------------------------------------------------------- opérations
def preparer(env: str, echeance: dt.date | None, fichiers: list[tuple[str, bytes, str | None]], par: dict) -> dict:
    """fichiers : [(nom, contenu, code banque forcé ou None)]. L'échéance est lue dans chaque fichier (echeance ne sert qu'à forcer)."""
    banques, inconnus = [], []
    for nom, contenu, code in fichiers:
        bqb = format_bqb(contenu)
        code = (code or detecter(nom) or ("BQB" if bqb else "")).upper()
        if code not in profils():
            inconnus.append(nom)
            continue
        if bqb is True and code != "BQB":
            raise ValueError(f"{nom} a le format des fichiers BQB (échéance en colonne 3) : choisissez Banque B.")
        if bqb is False and code == "BQB":
            raise ValueError(f"{nom} n'a pas le format des fichiers BQB (échéance en colonne 4) : vérifiez la banque choisie.")
        if any(b["code"] == code for b in banques):
            raise ValueError(f"Deux fichiers pour la même banque ({profils()[code]['libelle']}).")
        ech = echeance or echeance_fichier(code, contenu)
        if not ech:
            raise ValueError(f"Échéance introuvable dans le fichier {nom} : vérifiez son format.")
        banques.append({"code": code, "nom": nom, "contenu": contenu, "echeance": ech})
    if inconnus:
        raise ValueError("Banque non reconnue pour : " + ", ".join(inconnus) + ". Choisissez-la dans la liste.")
    if not banques:
        raise ValueError("Aucun fichier.")
    etapes = [("conversion", "Conversion et contrôles"), ("validation", "Validation")] + \
             [(f"batch_{b['code']}", f"Intégration {profils()[b['code']]['libelle']}") for b in banques] + [("rapport", "Rapport")]
    echeances = sorted({b["echeance"] for b in banques})
    echeance = echeances[0]
    titre = "Rejets du " + " et ".join(f"{e:%d/%m/%Y}" for e in echeances)
    op = operations.creer("rejets", "integration", titre, env, par, etapes,
                          {"echeance": echeance.isoformat(), "echeances": [e.isoformat() for e in echeances]})
    operations.etape(op["id"], "conversion", "en_cours")
    res = []
    for b in banques:
        c = convertir(b["code"], b["contenu"], b["echeance"])
        operations.sauver(op["id"], f"lignes_{b['code']}", c["lignes"])
        with open(operations.chemin_fichier(op["id"], f"FichierRejet{b['code']}.txt"), "w", encoding="cp1252", errors="replace", newline="") as f:
            f.write(c["fichier"])
        with open(operations.chemin_fichier(op["id"], f"source_{b['code']}.txt"), "wb") as f:
            f.write(b["contenu"])
        p = profils()[b["code"]]
        res.append({"code": b["code"], "libelle": p["libelle"], "source": b["nom"], "nb": c["nb"], "nb_retenues": c["nb_retenues"],
                    "total": c["total"], "nb_erreurs": c["nb_erreurs"], "nb_alertes": c["nb_alertes"],
                    "a_confirmer": bool(p.get("a_confirmer")), "statut": "a_integrer", "echeance": b["echeance"].isoformat()})
    nb_err = sum(b["nb_erreurs"] for b in res)
    nb_al = sum(b["nb_alertes"] for b in res)
    operations.etape(op["id"], "conversion", "alerte" if nb_err or nb_al else "ok",
                     f"{len(res)} banque(s) · {sum(b['nb'] for b in res)} ligne(s)" + (f" · {nb_err} écartée(s)" if nb_err else "")
                     + (f" · {nb_al} à vérifier" if nb_al else ""))
    operations.maj(op["id"], statut="attente_validation", resume={
        "banques": res, "nb": sum(b["nb"] for b in res), "nb_retenues": sum(b["nb_retenues"] for b in res),
        "total": sum(b["total"] for b in res), "nb_erreurs": nb_err, "nb_alertes": nb_al})
    return operations.lire(op["id"])


def lancer(op_id: str, ecraser: bool, par: dict) -> dict:
    op = operations.lire(op_id)
    if op["statut"] != "attente_validation":
        raise ValueError("Ces rejets ne sont plus à valider.")
    if not op["resume"]["nb_retenues"]:
        raise ValueError("Aucune ligne à intégrer.")
    operations.etape(op_id, "validation", "ok", f"Validé par {par['affichage']}")
    operations.maj(op_id, valide_par=par["login"], valide_le=db.maintenant(), parametres={**op["parametres"], "ecraser": ecraser})
    operations.demarrer(op_id, _executer, par)
    return operations.lire(op_id)


def _log_demo(lignes: list[dict]):
    def go(suivi):
        etapes = [(0.4, "CBatch       TRACE   Procedure launcher 4.5.3-4.6.rev-84724"), (0.5, "Thot::Db     TRACE   Connection Success")]
        for i, l in enumerate(lignes):
            parts = l["apres"].split(";")
            ident = f"{l['client']}-{l['contrat']}-{parts[7] if len(parts) > 7 else 1}-{parts[8] if len(parts) > 8 else 0}-{l['contrat']}"
            if random.random() < 0.12:
                etapes.append((0.25, f"TRACE   Traitement KO {ident} : Batch ImpPaymentFile: "
                                     + random.choice(["Montants différents", "Règlement introuvable", "Effet déjà rejeté"])))
            else:
                regid = random.randint(5_120_000, 5_129_999)
                etapes += [(0.15, f"TRACE   Annulation Regid: OD{random.randint(18_900_000, 18_999_999)} NewCreid: "
                                  f"{random.randint(12_300_000, 12_399_999)} NewRegid: {regid + 3000}"),
                           (0.05, f"TRACE   Rejet Reglement : {regid}"), (0.05, f"TRACE   Traitement OK {ident}")]
        etapes += [(0.3, "Thot::Db     TRACE   Commit"), (0.2, f"BatchName    TRACE   Duree totale du traitement :0 h 0 m {random.randint(3, 9)}s")]
        return execution.simuler(etapes, suivi)
    return go


def _executer(op: dict) -> str:
    op_id, env = op["id"], op["env"]
    echeance = dt.date.fromisoformat(op["parametres"]["echeance"])
    banques = op["resume"]["banques"]
    logs, tous_ko, echecs = {}, [], []
    for b in banques:
        code = b["code"]
        if not b["nb_retenues"]:
            operations.etape(op_id, f"batch_{code}", "ignore", "Aucune ligne valide")
            continue
        operations.etape(op_id, f"batch_{code}", "en_cours")
        ch = chemins(env, code, dt.date.fromisoformat(b["echeance"]) if b.get("echeance") else echeance)
        with open(operations.chemin_fichier(op_id, f"FichierRejet{code}.txt"), "rb") as f:
            contenu = f.read()
        lignes = [l for l in operations.charger(op_id, f"lignes_{code}", []) if l["niveau"] != "erreur"]
        precedent = "".join(f"===== {k} =====\n{v}\n" for k, v in logs.items())
        res = execution.executer(env, "rejets", {"fichier": ch["fichier"], "log": ch["log"]}, {ch["fichier"]: contenu}, ch["log"],
                                 lambda t, p=precedent, c=code: operations.log(op_id, f"{p}===== {c} =====\n{t}"),
                                 existe_deja=[ch["log"]], ecraser=op["parametres"].get("ecraser", False), demo=_log_demo(lignes))
        logs[code] = res["log"]
        a = analyser_log(res["log"])
        err = re.search(r"ERROR\s+(?:Error:?\s*)?(.+)", res["log"] or "")
        if err or not (a["nb_ok"] or a["nb_ko"]):
            motif = err.group(1).strip() if err else "aucune ligne traitée par Cassiopae"
            echecs.append(f"{b['libelle']} : {motif}")
            b.update(statut="echec", erreur=motif, commande=res["commande"])
            operations.resume(op_id, banques=banques)
            operations.etape(op_id, f"batch_{code}", "erreur", motif)
            continue
        for k in a["ko"]:
            k["banque"] = b["libelle"]
        tous_ko += a["ko"]
        b.update(statut="integre", nb_ok=a["nb_ok"], nb_ko=a["nb_ko"], nb_rejets_reglement=a["nb_rejets_reglement"], commande=res["commande"])
        operations.resume(op_id, banques=banques)
        operations.etape(op_id, f"batch_{code}", "alerte" if a["nb_ko"] else "ok", f"{a['nb_ok']} OK · {a['nb_ko']} KO")
    operations.log(op_id, "".join(f"===== {k} =====\n{v}\n" for k, v in logs.items()))
    operations.sauver(op_id, "ko", tous_ko)
    if echecs:
        raise RuntimeError("Cassiopae n'a pas intégré : " + " · ".join(echecs))
    operations.etape(op_id, "rapport", "en_cours")
    chemin = rapport(op_id)
    nb_ok = sum(b.get("nb_ok", 0) for b in banques)
    operations.resume(op_id, banques=banques, nb_ok=nb_ok, nb_ko=len(tous_ko), pieces_email=[chemin],
                      message=f"{nb_ok} rejet(s) intégré(s)" + (f" · {len(tous_ko)} KO à traiter" if tous_ko else ""),
                      email={"Échéance": f"{echeance:%d/%m/%Y}", "Banques": ", ".join(b["libelle"] for b in banques),
                             "Rejets intégrés": nb_ok, "Lignes KO": len(tous_ko)})
    operations.etape(op_id, "rapport", "ok")
    return "termine_alerte" if tous_ko else "termine"


def rapport(op_id: str) -> str:
    op = operations.lire(op_id)
    ech = dt.date.fromisoformat(op["parametres"]["echeance"])
    ko = operations.charger(op_id, "ko", [])
    synthese = [("Échéance", f"{ech:%d/%m/%Y}"), ("Environnement", CFG["environnements"][op["env"]]["libelle"]),
                ("Validé par", op.get("valide_par_nom") or op.get("valide_par"))]
    for b in op["resume"]["banques"]:
        synthese.append((b["libelle"], f"{b['nb_retenues']} ligne(s) · {b.get('nb_ok', 0)} OK · {b.get('nb_ko', 0)} KO"))
    feuilles = [("Lignes KO", ["banque", "client", "contrat", "motif", "identifiant"], ko)]
    for b in op["resume"]["banques"]:
        l = operations.charger(op_id, f"lignes_{b['code']}", [])
        feuilles.append((b["libelle"], ["num", "client", "contrat", "reference", "montant", "niveau", "apres"],
                         [{**x, "niveau": {"ok": "OK", "alerte": "À vérifier", "erreur": "Écartée"}[x["niveau"]]} for x in l]))
    return rapports.classeur(f"Rejets d'effets — {ech:%d/%m/%Y}", synthese, feuilles,
                             operations.chemin_fichier(op_id, f"Rejets_{ech:%d-%m-%Y}.xlsx"))

