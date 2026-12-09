"""Intégration des effets dans Cassiopae (batch EFFET), manuelle ou planifiée le 5, le 15 et le 25.

Préparer : extraction Oracle -> règles du mode opératoire -> contrôles  (rien n'est écrit)
Lancer   : fichier CSV -> dépôt sur le serveur batch -> batchrunproc -coEFFET -> log + TBAID
           -> vérification dans Cassiopae (règlements, rapprochement, lettrage, anomalies) -> rapport Excel
"""
from __future__ import annotations

import csv
import datetime as dt
import ntpath
import os
import random
import re
import time
from collections import defaultdict
from decimal import Decimal

from ... import db, execution, journal, operations, oracle, rapports
from ...config import CFG, DEMO, RACINE
from ...config import env as config_env
from . import regles

SQL = os.path.join(RACINE, "sql", "effets")
ETAPES = [("extraction", "Extraction des effets"), ("controle", "Contrôles"), ("validation", "Validation"),
          ("envoi", "Traitement Cassiopae"), ("verification", "Vérification du résultat"), ("rapport", "Rapport")]
RE_TBAID = re.compile(r"<<(\d{4,})")
RE_RC = re.compile(r"ReturnCode\s+(-?\d+)")


# --------------------------------------------------------------------------- accès aux données
def _extraire(env: str, echeance: dt.date) -> list[dict]:
    if DEMO:
        time.sleep(0.6)
        with open(os.path.join(RACINE, "demo", "effets_demo.csv"), encoding="utf-8", newline="") as f:
            lignes = list(csv.DictReader(f, delimiter=";"))
        for l in lignes:
            l["DATE_ECHEANCE"] = echeance.strftime("%d/%m/%Y")
        return lignes
    return oracle.requete(env, oracle.sql_fichier(os.path.join(SQL, "extraction_effets.sql")), {"date_echeance": echeance}, schema="effets")


def _controles(env: str, tbaid: int, lignes_csv: list[dict]) -> dict:
    if DEMO:
        return _controles_demo(tbaid, lignes_csv)
    res = {}
    for nom in ("batch", "integres", "lettrage", "rapprochement", "anomalies", "extraction"):
        try:
            res[nom] = oracle.colonnes_et_lignes(env, oracle.sql_fichier(os.path.join(SQL, "controles.sql"), nom), {"tbaid": tbaid})
        except Exception as e:  # noqa: BLE001
            res[nom] = {"colonnes": [], "lignes": [], "erreur": str(e)}
    return res


def _controles_demo(tbaid: int, lignes_csv: list[dict]) -> dict:
    rib = {"BQA": 2101, "BQB": 2102, "BQC": 2103, "BQD": 2104, "BANQUE M": 2105}
    integres, lettrage, rappro = [], [], {}
    base = random.randint(8_400_000, 8_900_000)
    for i, l in enumerate(lignes_csv):
        regid, ribid = base + i, rib.get(l["BANQUE"], 2199)
        integres.append({"REGID": regid, "TBAID": tbaid, "RIBID": ribid, "REGREFERENCE": f"EF{tbaid}-{i + 1:05d}",
                         "CODE_CLIENT": l["CODE_CLIENT"], "CODE_CONTRAT": l["CODE_CONTRAT"], "REGDTECHEANCE": l["DATE_ECHEANCE"],
                         "REGMT": float(l["MONTANT"]), "BANQUE": l["BANQUE"], "NEWREFERENCE": l["NEWREFERENCE"]})
        lettrage.append({"REGID": base + 700_000 + i, "REGREFERENCE": f"OD-LET-{regid}", "REGMT": float(l["MONTANT"]), "REGTYPE": "OD LETTRAGE"})
        r = rappro.setdefault(ribid, {"RIBID": ribid, "BANQUE": l["BANQUE"], "NB_LIGNES": 0, "TOTAL_REGMT": Decimal(0)})
        r["NB_LIGNES"] += 1
        r["TOTAL_REGMT"] += Decimal(l["MONTANT"])
    rap = [{**r, "TOTAL_REGMT": float(r["TOTAL_REGMT"])} for r in sorted(rappro.values(), key=lambda x: -x["TOTAL_REGMT"])]
    cols = lambda rows: list(rows[0].keys()) if rows else []  # noqa: E731
    batch = [{"TBAID": tbaid, "TBACODE": "EFFET", "TBADTDEB": dt.datetime.now().strftime("%d/%m/%Y %H:%M:%S"), "UTICODE": "BATCHCPT", "TBASTATUT": "OK"}]
    noms = {2101: "BQA", 2102: "BQB", 2103: "BQC", 2104: "BQD", 2105: "BQM"}
    jour = dt.date.today().strftime("%d/%m/%Y")
    extraction = [{"NOM_BANQUE": noms.get(x["RIBID"], "AUTRE"), "DOCUMENT_NB": x["REGREFERENCE"], "PAYMENT_AMOUNT": x["REGMT"],
                   "ACCOUNTING_DATE": x["REGDTECHEANCE"], "PROCESS_DATE": jour, "DUE_DATE": x["REGDTECHEANCE"]} for x in integres]
    return {"extraction": {"colonnes": cols(extraction), "lignes": extraction},
            "batch": {"colonnes": cols(batch), "lignes": batch}, "integres": {"colonnes": cols(integres), "lignes": integres},
            "lettrage": {"colonnes": cols(lettrage), "lignes": lettrage}, "rapprochement": {"colonnes": cols(rap), "lignes": rap},
            "anomalies": {"colonnes": ["TBAORDRE", "TADORDRE", "TADTABLE", "TADDATASTRING"], "lignes": []}}


def analyser_log(texte: str) -> dict:
    tbaid = RE_TBAID.search(texte or "")
    rc = RE_RC.findall(texte or "")
    duree = re.search(r"Duree totale du traitement :(.+)", texte or "")
    return {"tbaid": int(tbaid.group(1)) if tbaid else None, "return_code": int(rc[-1]) if rc else None,
            "ok": "OK ReturnCode 0" in (texte or ""), "duree": duree.group(1).strip() if duree else None}


def _log_demo(nb: int):
    tbaid = random.randint(1_530_400, 1_539_999)

    def go(suivi):
        return execution.simuler([
            (0.3, "CBatch       TRACE   *****************************************************************************"),
            (0.1, "CBatch       TRACE   Procedure launcher 4.5.3-4.6.rev-84724"),
            (0.5, "Thot::Db     TRACE   Connection to SRV_ERP with user BATCH_USER"),
            (0.8, "Thot::Db     TRACE   Connection Success"),
            (0.3, "Thot::Db    INFO     Client Charset AL32UTF8"),
            (0.6, f"CBatch       TRACE   {nb}Elements treated"),
            (0.4, "Thot::Bulk  INFO     Insert Method"),
            (0.9, f"             TRACE      <<{tbaid}"),
            (0.2, "             TRACE      <<BATCHCPT"),
            (0.2, "             TRACE      <<BRD"),
            (1.6, "Thot::Db     TRACE   Commit"),
            (0.3, "CBatch       TRACE   OK ReturnCode 0"),
            (0.2, f"BatchName    TRACE   Duree totale du traitement :0 h 0 m {random.randint(5, 12)}s"),
        ], suivi)
    return go


# --------------------------------------------------------------------------- préparation
def preparer(env: str, echeance: dt.date, par: dict | None, origine: str = "manuel", destinataires: list[str] | None = None) -> dict:
    op = operations.creer("effets", "integration", f"Effets du {echeance.strftime('%d/%m/%Y')}", env, par, ETAPES,
                          {"echeance": echeance.isoformat(), "destinataires": destinataires or []}, origine)
    operations.etape(op["id"], "extraction", "en_cours")
    courante = "extraction"
    try:
        brutes = _extraire(env, echeance)
        operations.etape(op["id"], "extraction", "ok", f"{len(brutes)} effet(s) trouvé(s)")
        courante = "controle"
        operations.etape(op["id"], "controle", "en_cours")
        prep = regles.preparer_lignes(brutes, echeance)
    except Exception as e:
        operations.etape(op["id"], courante, "erreur", str(e)[:300])
        operations.maj(op["id"], statut="echec", erreur=str(e), fini_le=db.maintenant())
        raise
    st = prep["stats"]
    operations.sauver(op["id"], "lignes", prep["lignes"])
    deja = _deja_integree(env, echeance, op["id"])
    msg = []
    if st["nb_erreurs"]:
        msg.append(f"{st['nb_erreurs']} écarté(s)")
    if st["nb_alertes"]:
        msg.append(f"{st['nb_alertes']} à vérifier")
    if deja:
        msg.append(f"échéance déjà intégrée le {deja['fini_le'][:10]}")
    operations.etape(op["id"], "controle", "alerte" if (st["nb_erreurs"] or st["nb_alertes"] or deja) else "ok",
                     " · ".join(msg) or "Aucune anomalie")
    operations.maj(op["id"], statut="attente_validation", resume={
        "nb": st["nb"], "total": st["total"], "nb_erreurs": st["nb_erreurs"], "nb_alertes": st["nb_alertes"],
        "nb_corrections": st["nb_ref_remplacees"] + st["nb_clients_completes"], "stats": st,
        "deja_integree": deja["id"] if deja else None, "message": " · ".join(msg)})
    return operations.lire(op["id"])


def _deja_integree(env: str, echeance: dt.date, sauf: str) -> dict | None:
    return db.ligne("SELECT id, fini_le FROM operations WHERE module='effets' AND env=? AND statut IN ('termine','termine_alerte') "
                    "AND json_extract(parametres,'$.echeance')=? AND id<>? ORDER BY fini_le DESC", (env, echeance.isoformat(), sauf))


# --------------------------------------------------------------------------- lancement
def lancer(op_id: str, exclus: list[int], ecraser: bool, par: dict | None) -> dict:
    op = operations.lire(op_id)
    if op["statut"] != "attente_validation":
        raise ValueError("Cette intégration n'est plus à valider.")
    lignes = operations.charger(op_id, "lignes", [])
    ex = set(exclus)
    retenues = [l for l in lignes if l["_id"] not in ex and l["niveau"] != "erreur"]
    if not retenues:
        raise ValueError("Aucun effet retenu.")
    echeance = dt.date.fromisoformat(op["parametres"]["echeance"])
    contenu = regles.generer_csv(retenues).encode("cp1252", errors="replace")
    nom = regles.nom_fichier(echeance)
    with open(operations.chemin_fichier(op_id, nom), "wb") as f:
        f.write(contenu)
    total = sum(Decimal(l["MONTANT"]) for l in retenues)
    operations.sauver(op_id, "retenues", [l["_id"] for l in retenues])
    operations.etape(op_id, "validation", "ok", f"{len(retenues)} effet(s) · validé par {(par or {}).get('affichage', 'planificateur')}")
    operations.maj(op_id, statut="valide", valide_par=(par or {}).get("login", "planificateur"), valide_le=db.maintenant(),
                   parametres={**op["parametres"], "ecraser": ecraser, "fichier": nom})
    operations.resume(op_id, nb_envoyes=len(retenues), total_envoye=float(total), nb_exclus=len(lignes) - len(retenues), fichier=nom)
    operations.demarrer(op_id, _executer, par)
    return operations.lire(op_id)


def _executer(op: dict) -> str:
    op_id, env = op["id"], op["env"]
    echeance = dt.date.fromisoformat(op["parametres"]["echeance"])
    d = echeance.strftime("%d-%m-%Y")
    rep = ntpath.join(config_env(env)["serveur_batch"]["dossier_effets"], f"Effets_{d}")
    csv_distant = ntpath.join(rep, f"FICHIER_EFFET_{d}.csv")
    with open(operations.chemin_fichier(op_id, op["parametres"]["fichier"]), "rb") as f:
        contenu = f.read()
    r = op["resume"]

    operations.etape(op_id, "envoi", "en_cours")
    res = execution.executer(
        env, "effets", {"csv": csv_distant, "log1": ntpath.join(rep, f"effetcl1_{d}.log"), "log": ntpath.join(rep, f"effetcl_{d}.log"),
                        "log2": ntpath.join(rep, f"effetcl2_{d}.log")},
        {csv_distant: contenu}, ntpath.join(rep, f"effetcl_{d}*.log"), lambda t: operations.log(op_id, t),
        existe_deja=[csv_distant], ecraser=op["parametres"].get("ecraser", False), demo=_log_demo(r["nb_envoyes"]))
    operations.log(op_id, res["log"])
    a = analyser_log(res["log"])
    operations.resume(op_id, commande=res["commande"], tbaid=a["tbaid"], duree_batch=a["duree"], dossier=rep)
    if not a["ok"] or not a["tbaid"]:
        err = re.search(r"ERROR\s+(?:Error:\s*)?(.+)", res["log"] or "")
        raise RuntimeError(f"Cassiopae a signalé une erreur : {err.group(1).strip()}" if err
                           else f"Cassiopae a signalé une erreur (code retour {a['return_code']}). Consultez le log.")
    operations.etape(op_id, "envoi", "ok", f"Lot n° {a['tbaid']} · {a['duree'] or ''}".strip(" ·"))

    operations.etape(op_id, "verification", "en_cours")
    lignes = {l["_id"]: l for l in operations.charger(op_id, "lignes", [])}
    lignes_csv = [{c: lignes[i][c] for c in regles.COLONNES_CSV} for i in operations.charger(op_id, "retenues", [])]
    c = _controles(env, a["tbaid"], lignes_csv)
    operations.sauver(op_id, "controles", c)
    rap = c.get("rapprochement", {}).get("lignes", [])
    if rap:
        nb_int = sum(int(x.get("NB_LIGNES") or 0) for x in rap)
        tot_int = sum(Decimal(str(x.get("TOTAL_REGMT") or 0)) for x in rap)
    else:
        lig = c.get("integres", {}).get("lignes", [])
        nb_int, tot_int = len(lig), sum(Decimal(str(x.get("REGMT") or 0)) for x in lig)
    nb_ano = len(c.get("anomalies", {}).get("lignes", []))
    ecart_nb, ecart_mt = nb_int - r["nb_envoyes"], float(tot_int - Decimal(str(r["total_envoye"])))
    conforme = ecart_nb == 0 and abs(ecart_mt) < 0.005 and nb_ano == 0
    operations.etape(op_id, "verification", "ok" if conforme else "alerte",
                     "Conforme : montants et nombres identiques" if conforme else
                     " · ".join(x for x in [f"écart {ecart_nb} effet(s)" if ecart_nb else "", f"écart {ecart_mt:,.2f}" if abs(ecart_mt) >= .005 else "",
                                            f"{nb_ano} anomalie(s)" if nb_ano else ""] if x))

    operations.etape(op_id, "rapport", "en_cours")
    chemin = rapport(op_id)
    pieces = [chemin]
    ext = c.get("extraction") or {}
    if ext.get("colonnes"):
        pieces = [extraction_excel(op_id, a["tbaid"], ext)]
    # destinataires : ceux de la tâche planifiée + la liste « e-mail après intégration » du module
    dest = sorted({*op["parametres"].get("destinataires", []), *destinataires()})
    if dest:
        operations.maj(op_id, parametres={**operations.lire(op_id)["parametres"], "destinataires": dest})
    operations.resume(op_id, nb_integres=nb_int, total_integre=float(tot_int), ecart_nb=ecart_nb, ecart_montant=ecart_mt,
                      nb_anomalies=nb_ano, nb_lettrage=len(c.get("lettrage", {}).get("lignes", [])),
                      verdict="conforme" if conforme else "a_verifier", pieces_email=pieces,
                      email_intro=(f"Bonjour, veuillez trouver ci-joint l'extraction des effets en convention intégrés dans Cassiopae "
                                   f"pour l'échéance du {echeance:%d/%m/%Y} (lot n° {a['tbaid']})."),
                      message=f"{nb_int} règlement(s) créé(s) · lot {a['tbaid']}" + ("" if conforme else " · écarts à vérifier"),
                      email={"Échéance": echeance.strftime("%d/%m/%Y"), "Effets envoyés": r["nb_envoyes"],
                             "Montant envoyé": f"{r['total_envoye']:,.2f}".replace(",", " "), "Règlements créés": nb_int,
                             "Lot Cassiopae (TBAID)": a["tbaid"], "Résultat": "conforme" if conforme else "écarts à vérifier"})
    operations.etape(op_id, "rapport", "ok", os.path.basename(chemin))
    return "termine" if conforme else "termine_alerte"


def destinataires() -> list[str]:
    """Adresses qui reçoivent l'extraction après chaque intégration (réglables dans le module Effets)."""
    return db.reglage("effets.destinataires", [])


def definir_destinataires(liste: list[str], par: dict) -> list[str]:
    propres = sorted({x.strip().lower() for x in liste if x and x.strip()})
    mauvaises = [x for x in propres if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[a-z]{2,}", x)]
    if mauvaises:
        raise ValueError("Adresse(s) invalide(s) : " + ", ".join(mauvaises))
    db.definir_reglage("effets.destinataires", propres, par["login"])
    journal.ecrire(par["login"], "effets", "Destinataires de l'extraction modifiés", ", ".join(propres) or "aucun", par.get("ip", ""))
    return propres


def extraction_excel(op_id: str, tbaid, ext: dict) -> str:
    op = operations.lire(op_id)
    ech = dt.date.fromisoformat(op["parametres"]["echeance"]).strftime("%d-%m-%Y")
    total = sum(Decimal(str(x.get("PAYMENT_AMOUNT") or 0)) for x in ext["lignes"])
    synthese = [("Échéance", ech.replace("-", "/")), ("Lot Cassiopae (TBAID)", tbaid), ("Nombre de règlements", len(ext["lignes"])),
                ("Montant total", float(total))]
    return rapports.classeur(f"Effets intégrés — échéance du {ech.replace('-', '/')}", synthese,
                             [("Effets intégrés", ext["colonnes"], ext["lignes"])],
                             operations.chemin_fichier(op_id, f"Extraction_effets_{ech}_lot_{tbaid}.xlsx"))


def rapport(op_id: str) -> str:
    op = operations.lire(op_id)
    r, c = op["resume"], operations.charger(op_id, "controles", {})
    ech = dt.date.fromisoformat(op["parametres"]["echeance"]).strftime("%d-%m-%Y")
    lignes = operations.charger(op_id, "lignes", [])
    retenues = set(operations.charger(op_id, "retenues", []))
    synthese = [("Échéance", ech.replace("-", "/")), ("Environnement", CFG["environnements"][op["env"]]["libelle"]),
                ("Fichier", r.get("fichier")), ("Validé par", op.get("valide_par_nom") or op.get("valide_par")),
                ("Lot Cassiopae (TBAID)", r.get("tbaid")), ("Effets envoyés", r.get("nb_envoyes")), ("Montant envoyé", r.get("total_envoye")),
                ("Règlements créés", r.get("nb_integres")), ("Montant intégré", r.get("total_integre")),
                ("Résultat", "CONFORME" if r.get("verdict") == "conforme" else "À VÉRIFIER")]
    feuilles = [("Fichier envoyé", regles.COLONNES_CSV, [l for l in lignes if l["_id"] in retenues])]
    for nom, titre in [("integres", "Règlements créés"), ("rapprochement", "Par banque"), ("lettrage", "Lettrage"), ("anomalies", "Anomalies")]:
        b = c.get(nom) or {"colonnes": [], "lignes": []}
        feuilles.append((titre, b["colonnes"], b["lignes"]))
    exclues = [{**{k: l[k] for k in regles.COLONNES_CSV}, "MOTIF": " / ".join(l["anomalies"]) or "Exclu à la validation"}
               for l in lignes if l["_id"] not in retenues]
    if exclues:
        feuilles.append(("Effets écartés", regles.COLONNES_CSV + ["MOTIF"], exclues))
    return rapports.classeur(f"Intégration des effets — {ech}", synthese, feuilles,
                             operations.chemin_fichier(op_id, f"Integration_effets_{ech}_lot_{r.get('tbaid')}.xlsx"))


# --------------------------------------------------------------------------- tâche planifiée
def auto(env: str, options: dict, destinataires: list[str]) -> str:
    """Tâche du 5, du 15 et du 25 : prépare, applique les garde-fous, et intègre seulement si tout est propre."""
    echeance = dt.date.today()
    op = preparer(env, echeance, None, "planifie", destinataires)
    r = op["resume"]
    if r["nb"] == 0:
        operations.maj(op["id"], statut="termine", fini_le=db.maintenant(), resume={**r, "message": "Aucun effet à cette échéance."})
        return op["id"]
    raisons = []
    if r.get("deja_integree"):
        raisons.append("échéance déjà intégrée")
    if r["nb_alertes"]:
        raisons.append(f"{r['nb_alertes']} effet(s) à vérifier")
    if r["nb_erreurs"] and options.get("si_anomalie", "arreter") == "arreter":
        raisons.append(f"{r['nb_erreurs']} effet(s) en erreur")
    seuil = float(options.get("ecart_max_pct") or 0)
    if seuil:
        moy = _moyenne_recente(env)
        if moy and abs(r["total"] - moy) / moy * 100 > seuil:
            raisons.append(f"montant inhabituel ({r['total']:,.0f} contre {moy:,.0f} en moyenne)".replace(",", " "))
    if raisons:
        txt = "Arrêt de sécurité : " + ", ".join(raisons) + ". Vérifiez puis validez dans le cockpit."
        operations.resume(op["id"], message=txt, garde_fou=raisons)
        operations.etape(op["id"], "validation", "alerte", txt)
        operations._fin(op["id"])
        return op["id"]
    erreurs = [l["_id"] for l in operations.charger(op["id"], "lignes", []) if l["niveau"] == "erreur"]
    lancer(op["id"], erreurs, False, None)
    return op["id"]


def _moyenne_recente(env: str) -> float | None:
    r = db.lignes("SELECT resume FROM operations WHERE module='effets' AND env=? AND statut IN ('termine','termine_alerte') "
                  "ORDER BY fini_le DESC LIMIT 6", (env,))
    import json
    tot = [json.loads(x["resume"]).get("total_envoye") for x in r]
    tot = [t for t in tot if t]
    return sum(tot) / len(tot) if tot else None


def tendance(env: str, limite: int = 12) -> list[dict]:
    """Montants intégrés par échéance (graphique du tableau de bord)."""
    import json
    res = defaultdict(lambda: {"total": 0.0, "nb": 0})
    for x in db.lignes("SELECT parametres, resume FROM operations WHERE module='effets' AND env=? AND statut IN ('termine','termine_alerte') "
                       "ORDER BY cree_le DESC LIMIT 60", (env,)):
        p, r = json.loads(x["parametres"]), json.loads(x["resume"])
        res[p["echeance"]]["total"] += r.get("total_integre") or 0
        res[p["echeance"]]["nb"] += r.get("nb_integres") or 0
    return [{"echeance": k, **v} for k, v in sorted(res.items())][-limite:]
