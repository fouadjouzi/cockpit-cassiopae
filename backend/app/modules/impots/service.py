"""Références et dates d'impôts : fichier Excel (Contrat, Référence, Date) -> valeurs CCHVALUE des dossiers.

Remplace « Impôt_script.xlsx » et ses formules : mêmes INSERT, mais avec des variables liées (pas de SQL collé à la main),
un contrôle préalable (dossier introuvable, valeur déjà présente) et une seule transaction (tout ou rien).
Une valeur déjà renseignée n'est jamais écrasée : elle est ignorée et signalée.
"""
from __future__ import annotations

import csv
import datetime as dt
import io
import time
import unicodedata

from ... import db, operations, oracle, rapports
from ...config import CFG, DEMO

ETAPES = [("lecture", "Lecture du fichier"), ("controle", "Contrôle dans Cassiopae"), ("validation", "Validation"),
          ("ecriture", "Écriture dans Cassiopae"), ("verification", "Vérification"), ("rapport", "Rapport")]

SQL_REF = ("INSERT INTO CCHVALUE (CVAID, CCHSID, ENTCODE, CVASTRINGVALUE, DOSID, CVAPKEYVALUE) "
           "SELECT SEQ_CVAID.nextval, :cchsid, 'DOSSIER', :valeur, d.DOSID, 'Dosid-' || d.DOSID || '||' FROM DOSSIER d "
           "WHERE d.DOSNUM = :dosnum AND NOT EXISTS (SELECT 1 FROM CCHVALUE c WHERE c.CCHSID = :cchsid AND c.ENTCODE = 'DOSSIER' "
           "AND c.DOSID = d.DOSID)")
SQL_DATE = ("INSERT INTO CCHVALUE (CVAID, CCHSID, ENTCODE, CVASTRINGVALUE, CVADTVALUE, DOSID, CVAPKEYVALUE) "
            "SELECT SEQ_CVAID.nextval, :cchsid, 'DOSSIER', NULL, TO_DATE(:valeur, 'DD/MM/YYYY'), d.DOSID, 'Dosid-' || d.DOSID || '||' "
            "FROM DOSSIER d WHERE d.DOSNUM = :dosnum AND NOT EXISTS (SELECT 1 FROM CCHVALUE c WHERE c.CCHSID = :cchsid "
            "AND c.ENTCODE = 'DOSSIER' AND c.DOSID = d.DOSID)")


def _norm(s) -> str:
    s = unicodedata.normalize("NFKD", str(s or "")).encode("ascii", "ignore").decode().lower()
    return "".join(ch for ch in s if ch.isalnum())


def _contrat(v) -> str:
    if isinstance(v, float) and v.is_integer():
        v = int(v)
    s = str(v or "").strip()
    return s[:-2] if s.endswith(".0") and s[:-2].isdigit() else s


def _date(v) -> str | None:
    if isinstance(v, dt.datetime):
        return v.strftime("%d/%m/%Y")
    if isinstance(v, dt.date):
        return v.strftime("%d/%m/%Y")
    s = str(v or "").strip()
    for f in ("%d/%m/%Y", "%Y-%m-%d", "%d-%m-%Y", "%d/%m/%y", "%Y-%m-%d %H:%M:%S"):
        try:
            return dt.datetime.strptime(s, f).strftime("%d/%m/%Y")
        except ValueError:
            pass
    return None


def lire_fichier(nom: str, contenu: bytes) -> list[dict]:
    """Repère les colonnes Contrat / Référence / Date par leur titre (première ligne), quel que soit leur ordre."""
    if nom.lower().endswith((".xlsx", ".xlsm")):
        from openpyxl import load_workbook
        ws = load_workbook(io.BytesIO(contenu), data_only=True, read_only=True).active
        rangees = [list(r) for r in ws.iter_rows(values_only=True)]
    else:
        texte = contenu.decode("utf-8-sig", errors="replace")
        rangees = list(csv.reader(io.StringIO(texte), delimiter=";" if texte.count(";") >= texte.count(",") else ","))
    if not rangees:
        raise ValueError("Fichier vide.")
    entete = [_norm(x) for x in rangees[0]]

    def col(*mots, sauf=()):
        for i, t in enumerate(entete):
            if all(m in t for m in mots) and not any(x in t for x in sauf):
                return i
        return None
    c_ctr = col("contrat")
    c_ref = col("reference", sauf=("enregistrement",))
    c_dat = col("date", sauf=("enregistrement",))
    if None in (c_ctr, c_ref, c_dat):
        raise ValueError("Colonnes attendues introuvables. La 1re ligne doit contenir : Code Contrat, Référence Impôt, Date Impôt.")
    res = []
    for n, r in enumerate(rangees[1:], start=2):
        if not any(x not in (None, "") for x in r[:max(c_ctr, c_ref, c_dat) + 1]):
            continue
        get = lambda i: r[i] if i < len(r) else None  # noqa: E731
        res.append({"ligne": n, "contrat": _contrat(get(c_ctr)), "reference": str(get(c_ref) or "").strip(),
                    "date": _date(get(c_dat)), "date_brute": str(get(c_dat) or "")})
    return res


# --------------------------------------------------------------------------- contrôle dans Cassiopae
def _etat_cassiopae(env: str, contrats: list[str]) -> dict[str, dict]:
    """{contrat: {dosid, ref_existante, date_existante}} pour les contrats trouvés."""
    if DEMO:
        time.sleep(0.5)
        res = {}
        for c in contrats:
            if not c.isdigit() or int(c) % 37 == 0:
                continue
            res[c] = {"dosid": int(c) * 7 + 11, "ref": int(c) % 11 == 0, "date": int(c) % 11 == 0 or int(c) % 13 == 0}
        return res
    cr, cd = CFG["impots"]["cchsid_reference"], CFG["impots"]["cchsid_date"]
    res: dict[str, dict] = {}
    for i in range(0, len(contrats), 500):
        lot = contrats[i:i + 500]
        binds = {f"c{k}": v for k, v in enumerate(lot)}
        sql = (f"SELECT TO_CHAR(d.DOSNUM) AS DOSNUM, d.DOSID, "
               f"(SELECT COUNT(*) FROM CCHVALUE c WHERE c.CCHSID=:cr AND c.ENTCODE='DOSSIER' AND c.DOSID=d.DOSID) AS NB_REF, "
               f"(SELECT COUNT(*) FROM CCHVALUE c WHERE c.CCHSID=:cd AND c.ENTCODE='DOSSIER' AND c.DOSID=d.DOSID) AS NB_DATE "
               f"FROM DOSSIER d WHERE TO_CHAR(d.DOSNUM) IN ({', '.join(':' + k for k in binds)})")
        for r in oracle.requete(env, sql, {**binds, "cr": cr, "cd": cd}):
            res[str(r["DOSNUM"])] = {"dosid": r["DOSID"], "ref": r["NB_REF"] > 0, "date": r["NB_DATE"] > 0}
    return res


def preparer(env: str, nom: str, contenu: bytes, par: dict) -> dict:
    op = operations.creer("impots", "integration", f"Impôts · {nom}", env, par, ETAPES, {"fichier": nom})
    operations.etape(op["id"], "lecture", "en_cours")
    try:
        lignes = lire_fichier(nom, contenu)
    except Exception as e:
        operations.etape(op["id"], "lecture", "erreur", str(e))
        operations.maj(op["id"], statut="echec", erreur=str(e), fini_le=db.maintenant())
        raise ValueError(str(e))
    operations.etape(op["id"], "lecture", "ok", f"{len(lignes)} ligne(s)")
    operations.etape(op["id"], "controle", "en_cours")
    vus = set()
    etat = _etat_cassiopae(env, sorted({l["contrat"] for l in lignes if l["contrat"]}))
    for l in lignes:
        l["anomalies"] = []
        if not l["contrat"] or not l["reference"] or not l["date"]:
            manque = [n for n, v in (("contrat", l["contrat"]), ("référence", l["reference"]), ("date", l["date"])) if not v]
            l.update(statut="invalide", anomalies=[f"{', '.join(manque).capitalize()} manquant(e) ou illisible"])
        elif l["contrat"] in vus:
            l.update(statut="doublon", anomalies=["Contrat déjà présent plus haut dans le fichier"])
        elif l["contrat"] not in etat:
            l.update(statut="introuvable", anomalies=["Dossier introuvable dans Cassiopae"])
        else:
            e = etat[l["contrat"]]
            l["dosid"] = e["dosid"]
            l["ecrire_ref"], l["ecrire_date"] = not e["ref"], not e["date"]
            if e["ref"]:
                l["anomalies"].append("Référence déjà renseignée (conservée)")
            if e["date"]:
                l["anomalies"].append("Date déjà renseignée (conservée)")
            l["statut"] = "a_integrer" if (l["ecrire_ref"] or l["ecrire_date"]) else "deja_renseigne"
        vus.add(l["contrat"])
    operations.sauver(op["id"], "lignes", lignes)
    compte = {s: sum(l["statut"] == s for l in lignes) for s in ("a_integrer", "deja_renseigne", "introuvable", "invalide", "doublon")}
    nb_val = sum(l.get("ecrire_ref", False) + l.get("ecrire_date", False) for l in lignes if l["statut"] == "a_integrer")
    probleme = compte["introuvable"] + compte["invalide"] + compte["doublon"]
    operations.etape(op["id"], "controle", "alerte" if probleme or compte["deja_renseigne"] else "ok",
                     f"{compte['a_integrer']} dossier(s) à compléter" + (f" · {probleme} en anomalie" if probleme else "")
                     + (f" · {compte['deja_renseigne']} déjà renseigné(s)" if compte["deja_renseigne"] else ""))
    operations.maj(op["id"], statut="attente_validation", resume={**compte, "nb": len(lignes), "nb_valeurs": nb_val})
    return operations.lire(op["id"])


def lancer(op_id: str, par: dict) -> dict:
    op = operations.lire(op_id)
    if op["statut"] != "attente_validation":
        raise ValueError("Ce fichier n'est plus à valider.")
    if not op["resume"].get("a_integrer"):
        raise ValueError("Aucun dossier à compléter.")
    operations.etape(op_id, "validation", "ok", f"Validé par {par['affichage']}")
    operations.maj(op_id, valide_par=par["login"], valide_le=db.maintenant())
    operations.demarrer(op_id, _executer, par)
    return operations.lire(op_id)


def _executer(op: dict) -> str:
    op_id, env = op["id"], op["env"]
    lignes = operations.charger(op_id, "lignes", [])
    cibles = [l for l in lignes if l["statut"] == "a_integrer"]
    cr, cd = CFG["impots"]["cchsid_reference"], CFG["impots"]["cchsid_date"]
    refs = [{"cchsid": cr, "valeur": l["reference"], "dosnum": l["contrat"]} for l in cibles if l["ecrire_ref"]]
    dates = [{"cchsid": cd, "valeur": l["date"], "dosnum": l["contrat"]} for l in cibles if l["ecrire_date"]]
    operations.etape(op_id, "ecriture", "en_cours")
    if DEMO:
        time.sleep(1.2)
        n_ref, n_date = len(refs), len(dates)
    else:
        with oracle.connexion(env) as c:
            cur = c.cursor()
            try:
                n_ref = n_date = 0
                if refs:
                    cur.executemany(SQL_REF, refs, arraydmlrowcounts=True)
                    n_ref = sum(cur.getarraydmlrowcounts())
                if dates:
                    cur.executemany(SQL_DATE, dates, arraydmlrowcounts=True)
                    n_date = sum(cur.getarraydmlrowcounts())
                c.commit()
            except Exception:
                c.rollback()
                raise
    operations.etape(op_id, "ecriture", "ok", f"{n_ref} référence(s) · {n_date} date(s) enregistrée(s)")
    operations.etape(op_id, "verification", "en_cours")
    etat = _etat_cassiopae(env, [l["contrat"] for l in cibles]) if not DEMO else {l["contrat"]: {"ref": True, "date": True} for l in cibles}
    manquants = [l["contrat"] for l in cibles if not (etat.get(l["contrat"], {}).get("ref") and etat.get(l["contrat"], {}).get("date"))]
    for l in cibles:
        l["resultat"] = "manquant" if l["contrat"] in manquants else "integre"
    operations.sauver(op_id, "lignes", lignes)
    operations.etape(op_id, "verification", "alerte" if manquants else "ok",
                     f"{len(manquants)} dossier(s) incomplet(s)" if manquants else "Toutes les valeurs sont présentes")
    operations.etape(op_id, "rapport", "en_cours")
    chemin = rapport(op_id)
    operations.resume(op_id, nb_ref_ecrites=n_ref, nb_dates_ecrites=n_date, nb_manquants=len(manquants), pieces_email=[chemin],
                      message=f"{len(cibles) - len(manquants)} dossier(s) complété(s)")
    operations.etape(op_id, "rapport", "ok")
    return "termine_alerte" if manquants else "termine"


LIB = {"a_integrer": "Complété", "deja_renseigne": "Déjà renseigné", "introuvable": "Dossier introuvable", "invalide": "Ligne invalide",
       "doublon": "Doublon"}


def rapport(op_id: str) -> str:
    op = operations.lire(op_id)
    lignes = operations.charger(op_id, "lignes", [])
    r = op["resume"]
    synthese = [("Fichier", op["parametres"]["fichier"]), ("Environnement", CFG["environnements"][op["env"]]["libelle"]),
                ("Validé par", op.get("valide_par_nom") or op.get("valide_par")), ("Lignes lues", r["nb"]),
                ("Dossiers complétés", r["a_integrer"]), ("Déjà renseignés (ignorés)", r["deja_renseigne"]),
                ("Introuvables", r["introuvable"]), ("Invalides ou doublons", r["invalide"] + r["doublon"])]
    rows = [{"Ligne": l["ligne"], "Contrat": l["contrat"], "Référence": l["reference"], "Date": l["date"] or l["date_brute"],
             "Résultat": LIB[l["statut"]], "Remarque": " / ".join(l["anomalies"])} for l in lignes]
    return rapports.classeur("Références et dates d'impôts", synthese,
                             [("Détail", ["Ligne", "Contrat", "Référence", "Date", "Résultat", "Remarque"], rows)],
                             operations.chemin_fichier(op_id, f"Impots_{op_id}.xlsx"))


def modele() -> bytes:
    from openpyxl import Workbook
    wb = Workbook()
    ws = wb.active
    ws.title = "Impôts"
    ws.append(["Code Contrat", "Référence Impot", "Date Impot"])
    ws.append([146586, "F019.N14/10041678261", dt.datetime(2026, 9, 17)])
    ws.column_dimensions["A"].width, ws.column_dimensions["B"].width, ws.column_dimensions["C"].width = 16, 28, 14
    ws["C2"].number_format = "DD/MM/YYYY"
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()
