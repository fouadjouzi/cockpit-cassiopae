"""Facturation des IR (procédure « Intégration de la facturation des IR »), avec double validation.

1. Préparer : « ce que le batch va facturer » à la date choisie, puis filtres métier (réglables) et exclusions manuelles.
2. Valider  : par une autre personne que celle qui a préparé (si double_validation).
3. Exécuter : table FACIR_MMAAAA <- FACID retenus ; FIRFLAGDIFFERE = 1 pour les autres (liste sauvegardée, restaurable) ;
              FIRFLAGFACSEPARE = 1 pour les retenus ; batchfacturation ; extraction des factures générées.
Le calcul des IR (fin de mois) est une tâche planifiée distincte.
"""
from __future__ import annotations

import datetime as dt
import ntpath
import os
import random
import time
import uuid

from ... import db, execution, journal, operations, oracle, rapports
from ...config import CFG, DEMO, RACINE
from ...config import env as config_env

SQL = os.path.join(RACINE, "sql", "facturation", "facturation.sql")
ETAPES = [("extraction", "Liste à facturer"), ("filtres", "Filtres métier"), ("validation", "Double validation"),
          ("preparation", "Préparation des FACIR"), ("batch", "Batch de facturation"), ("extraction_factures", "Factures générées"),
          ("rapport", "Rapport")]
OPERATEURS = {"egal": "est égal à", "different": "est différent de", "dans": "est dans la liste", "hors": "n'est pas dans la liste",
              "contient": "contient", "commence": "commence par", "vide": "est vide", "non_vide": "n'est pas vide",
              "sup": "est supérieur à", "inf": "est inférieur à"}
FILTRES_EXEMPLE = [
    {"id": "ex1", "libelle": "Exemple : exclure un type de contrat", "colonne": "TPGCODE", "operateur": "dans", "valeur": "", "actif": False},
    {"id": "ex2", "libelle": "Exemple : exclure les dossiers d'un état", "colonne": "DOSETAT", "operateur": "dans", "valeur": "", "actif": False},
]


# --------------------------------------------------------------------------- filtres métier
def filtres() -> list[dict]:
    return db.reglage("facturation.filtres", FILTRES_EXEMPLE)


def enregistrer_filtres(liste: list[dict], par: dict) -> list[dict]:
    propres = []
    for f in liste:
        if f.get("operateur") not in OPERATEURS:
            raise ValueError(f"Opérateur inconnu : {f.get('operateur')}")
        if not str(f.get("colonne") or "").strip() or not str(f.get("libelle") or "").strip():
            raise ValueError("Chaque filtre doit avoir un libellé et une colonne.")
        propres.append({"id": f.get("id") or uuid.uuid4().hex[:8], "libelle": f["libelle"].strip(), "colonne": f["colonne"].strip().upper(),
                        "operateur": f["operateur"], "valeur": str(f.get("valeur") or "").strip(), "actif": bool(f.get("actif"))})
    db.definir_reglage("facturation.filtres", propres, par["login"])
    journal.ecrire(par["login"], "facturation", "Filtres métier modifiés",
                   f"{sum(f['actif'] for f in propres)} actif(s) sur {len(propres)}", par.get("ip", ""))
    return propres


def _valeurs(v: str) -> list[str]:
    return [x.strip().upper() for x in v.replace(";", ",").split(",") if x.strip()]


def _applique(f: dict, ligne: dict) -> bool:
    v = ligne.get(f["colonne"])
    t = "" if v is None else str(v).strip().upper()
    op, val = f["operateur"], f["valeur"].strip().upper()
    if op == "vide":
        return t == ""
    if op == "non_vide":
        return t != ""
    if op in ("sup", "inf"):
        try:
            a, b = float(t), float(val.replace(",", "."))
        except ValueError:
            return False
        return a > b if op == "sup" else a < b
    return {"egal": t == val, "different": t != val, "dans": t in _valeurs(val), "hors": t not in _valeurs(val),
            "contient": val in t, "commence": t.startswith(val)}[op]


# --------------------------------------------------------------------------- données
def _a_facturer(env: str, date_fact: dt.date) -> list[dict]:
    if DEMO:
        time.sleep(0.8)
        rnd = random.Random(date_fact.toordinal())
        res = []
        for i in range(286):
            dosnum = 136000 + rnd.randint(0, 13000)
            res.append({"DOSID": dosnum * 3 + 7, "DOSNUM": dosnum, "DOSAVENANT": rnd.choice([0, 0, 0, 1]), "TPGCODE": rnd.choice(["CBM", "CBI", "LOA"]),
                        "TACCODE": rnd.choice(["MOB", "IMMO", "VEH"]), "DOSPOOL": rnd.choice([None, None, None, "P01"]),
                        "DOSETAT": rnd.choice(["EC", "EC", "EC", "RES"]), "MANID": rnd.randint(1, 4), "ACTIDGESTION": 2,
                        "ACTIDCLIENT": 100000 + i, "ACTCODE": f"{rnd.randint(100000, 125000):06d}", "ROLCODE": "CLIENT",
                        "FACID": 4_400_000 + i * 3, "FIRFLAGFACSEPARE": None, "FIRFLAGCHQ": 0, "DEVCODE": "DZD", "POOL_REEL": None,
                        "FIRMTFORFAITACQUIS": 0, "DACFLAGIRNONREVERSE": 0, "JALCODE": "VE", "DACDELAIA": 0, "DACDELAIE": 0, "DACTYPEDELAI": None})
        return res
    return oracle.requete(env, oracle.sql_fichier(SQL, "a_facturer"), {"date_fact": date_fact, "gestion": CFG["facturation"]["acteur_gestion"]})


def table_liste(date_fact: dt.date) -> str:
    return f"{CFG['facturation'].get('prefixe_table', 'FACIR_')}{date_fact:%m%Y}"


# --------------------------------------------------------------------------- opérations
def preparer(env: str, date_fact: dt.date, par: dict) -> dict:
    op = operations.creer("facturation", "facturation", f"Facturation IR au {date_fact:%d/%m/%Y}", env, par, ETAPES,
                          {"date_facturation": date_fact.isoformat(), "table": table_liste(date_fact)})
    operations.etape(op["id"], "extraction", "en_cours")
    try:
        lignes = _a_facturer(env, date_fact)
    except Exception as e:
        operations.etape(op["id"], "extraction", "erreur", str(e)[:300])
        operations.maj(op["id"], statut="echec", erreur=str(e), fini_le=db.maintenant())
        raise
    operations.etape(op["id"], "extraction", "ok", f"{len(lignes)} facture(s) IR à facturer")
    operations.etape(op["id"], "filtres", "en_cours")
    actifs = [f for f in filtres() if f["actif"]]
    for i, l in enumerate(lignes):
        l["_id"] = i
        l["exclu_par"] = next((f["libelle"] for f in actifs if _applique(f, l)), None)
    operations.sauver(op["id"], "lignes", lignes)
    nb_ex = sum(1 for l in lignes if l["exclu_par"])
    operations.etape(op["id"], "filtres", "ok", f"{len(actifs)} filtre(s) actif(s) · {nb_ex} facture(s) écartée(s)")
    operations.maj(op["id"], statut="attente_validation", resume={
        "nb": len(lignes), "nb_exclues_filtres": nb_ex, "nb_retenues": len(lignes) - nb_ex,
        "filtres": [f["libelle"] for f in actifs], "colonnes": list(lignes[0].keys()) if lignes else []})
    return operations.lire(op["id"])


def valider_et_lancer(op_id: str, exclus: list[int], par: dict) -> dict:
    op = operations.lire(op_id)
    if op["statut"] != "attente_validation":
        raise ValueError("Cette facturation n'est plus à valider.")
    if CFG["facturation"].get("double_validation", True) and op["cree_par"] == par["login"]:
        raise ValueError("Double validation : la facturation doit être validée par une autre personne que celle qui l'a préparée.")
    lignes = operations.charger(op_id, "lignes", [])
    ex = set(exclus)
    retenues = [l["FACID"] for l in lignes if not l["exclu_par"] and l["_id"] not in ex and l.get("FACID")]
    if not retenues:
        raise ValueError("Aucune facture retenue.")
    operations.sauver(op_id, "retenues", retenues)
    operations.etape(op_id, "validation", "ok", f"Préparé par {op.get('cree_par_nom') or op['cree_par']} · validé par {par['affichage']}")
    operations.maj(op_id, valide_par=par["login"], valide_le=db.maintenant())
    operations.resume(op_id, nb_retenues=len(retenues), nb_exclues_manuel=len(ex))
    operations.demarrer(op_id, _executer, par)
    return operations.lire(op_id)


def _executer(op: dict) -> str:
    op_id, env = op["id"], op["env"]
    date_fact = dt.date.fromisoformat(op["parametres"]["date_facturation"])
    table = op["parametres"]["table"]
    retenues = operations.charger(op_id, "retenues", [])

    operations.etape(op_id, "preparation", "en_cours")
    if DEMO:
        time.sleep(1.0)
        differees = [9_000_000 + i for i in range(random.randint(40, 90))]
    else:
        with oracle.connexion(env) as c:
            cur = c.cursor()
            try:
                existe = cur.execute("SELECT COUNT(*) FROM USER_TABLES WHERE TABLE_NAME = :t", {"t": table}).fetchone()[0]
                if existe:
                    cur.execute(f"DELETE FROM {table}")
                else:
                    cur.execute(f"CREATE TABLE {table} (FACID NUMBER)")
                cur.executemany(f"INSERT INTO {table} (FACID) VALUES (:1)", [(f,) for f in retenues])
                differees = [r[0] for r in cur.execute(oracle.sql_fichier(SQL, "a_differer").format(table=table)).fetchall()]
                operations.sauver(op_id, "differees", differees)          # sauvegardé AVANT la mise à jour (restauration possible)
                cur.execute(f"UPDATE FACIR SET FIRFLAGDIFFERE = 1 WHERE FIRFLAGDIFFERE IS NULL AND FACIDCALCULE IS NULL "
                            f"AND FACID NOT IN (SELECT FACID FROM {table})")
                cur.execute(f"UPDATE FACIR SET FIRFLAGFACSEPARE = 1 WHERE FIRFLAGDIFFERE IS NULL AND FACIDCALCULE IS NULL "
                            f"AND FACID IN (SELECT FACID FROM {table})")
                # Contrôle « savoir ce que le batch va facturer », AVANT validation définitive :
                # il doit renvoyer exactement les FACID retenus, sinon on annule tout et on ne lance pas le batch.
                cur.execute(oracle.sql_fichier(SQL, "a_facturer"), {"date_fact": date_fact, "gestion": CFG["facturation"]["acteur_gestion"]})
                i_facid = [d[0] for d in cur.description].index("FACID")
                prevues = {r[i_facid] for r in cur.fetchall() if r[i_facid] is not None}
                attendues = set(retenues)
                if prevues != attendues:
                    en_trop, manquantes = len(prevues - attendues), len(attendues - prevues)
                    raise RuntimeError(f"Contrôle avant batch : le batch facturerait {len(prevues)} facture(s) au lieu de {len(attendues)} "
                                       f"({en_trop} en trop, {manquantes} manquante(s)). Rien n'a été modifié, le batch n'est pas lancé.")
                c.commit()
            except Exception:
                c.rollback()
                raise
    operations.sauver(op_id, "differees", differees)
    operations.etape(op_id, "preparation", "ok", f"{table} : {len(retenues)} FACID · {len(differees)} mise(s) en différé (restaurable) · "
                                                 f"contrôle « ce que le batch va facturer » conforme")

    operations.etape(op_id, "batch", "en_cours")
    rep = config_env(env)["serveur_batch"]["dossier_facturation"]
    res = execution.executer(env, "facturation", {"date": f"{date_fact:%Y%m%d}", "tmp": ntpath.join(rep, f"Fact_ir_{date_fact:%d%m%Y}.tmp"),
                                                  "log": ntpath.join(rep, f"Fact_ir_{date_fact:%d%m%Y}.log")},
                             {}, ntpath.join(rep, f"Fact_ir_{date_fact:%d%m%Y}.log"), lambda t: operations.log(op_id, t),
                             demo=lambda s: execution.simuler([(0.4, "CBatch       TRACE   Batch facturation IR"),
                                                               (0.6, "Thot::Db     TRACE   Connection Success"),
                                                               (1.5, f"CBatch       TRACE   {len(retenues)} facture(s) traitée(s)"),
                                                               (0.3, "CBatch       TRACE   OK ReturnCode 0")], s))
    operations.log(op_id, res["log"])
    if "ReturnCode" in res["log"] and "OK ReturnCode 0" not in res["log"]:
        raise RuntimeError("Le batch de facturation a signalé une erreur : consultez le log.")
    operations.etape(op_id, "batch", "ok")

    operations.etape(op_id, "extraction_factures", "en_cours")
    depuis = min(date_fact, dt.date.today())
    if DEMO:
        factures = [{"FACID": 7_700_000 + i, "FACTYPE": "FACIR", "CODE_ACTEUR": f"{random.randint(100000, 125000):06d}",
                     "NUM_DOSSIER": random.randint(136000, 149000), "FACDTTRAIT": dt.date.today().strftime("%d/%m/%Y"), "TACCODE": "MOB"}
                    for i in range(len(retenues))]
        cols = list(factures[0].keys()) if factures else []
    else:
        r = oracle.colonnes_et_lignes(env, oracle.sql_fichier(SQL, "factures"), {"depuis": depuis})
        factures, cols = r["lignes"], r["colonnes"]
    operations.sauver(op_id, "factures", {"colonnes": cols, "lignes": factures})
    ecart = len(factures) - len(retenues)
    operations.etape(op_id, "extraction_factures", "ok" if ecart == 0 else "alerte",
                     f"{len(factures)} facture(s) générée(s) pour {len(retenues)} retenue(s)")
    operations.etape(op_id, "rapport", "en_cours")
    chemin = rapport(op_id)
    operations.resume(op_id, nb_factures=len(factures), nb_differees=len(differees), ecart=ecart, pieces_email=[chemin],
                      message=f"{len(factures)} facture(s) IR générée(s)" + (f" · écart de {ecart}" if ecart else ""))
    operations.etape(op_id, "rapport", "ok")
    return "termine" if ecart == 0 else "termine_alerte"


def restaurer_differees(op_id: str, par: dict) -> int:
    """Remet FIRFLAGDIFFERE à vide pour les FACIR que CETTE facturation a mises en différé (et toujours non calculées)."""
    op = operations.lire(op_id)
    ids = operations.charger(op_id, "differees", [])
    if not ids:
        raise ValueError("Aucune facture différée à restaurer pour cette opération.")
    if op["resume"].get("restaure_le"):
        raise ValueError("Déjà restauré.")
    n = len(ids)
    if not DEMO:
        n = 0
        with oracle.connexion(op["env"]) as c:
            cur = c.cursor()
            for i in range(0, len(ids), 900):
                lot = ids[i:i + 900]
                binds = {f"f{k}": v for k, v in enumerate(lot)}
                cur.execute(f"UPDATE FACIR SET FIRFLAGDIFFERE = NULL WHERE FIRFLAGDIFFERE = 1 AND FACIDCALCULE IS NULL "
                            f"AND FACID IN ({', '.join(':' + k for k in binds)})", binds)
                n += cur.rowcount
            c.commit()
    operations.resume(op_id, restaure_le=db.maintenant(), restaure_par=par["login"], nb_restaurees=n)
    journal.ecrire(par["login"], "facturation", "FACIR différées restaurées", f"{n} facture(s) · {op['titre']}", par.get("ip", ""), op["env"], op_id)
    return n


def rapport(op_id: str) -> str:
    op = operations.lire(op_id)
    r = op["resume"]
    lignes = operations.charger(op_id, "lignes", [])
    ret = set(operations.charger(op_id, "retenues", []))
    f = operations.charger(op_id, "factures", {"colonnes": [], "lignes": []})
    cols = [c for c in r.get("colonnes", []) if c != "_id"]
    synthese = [("Date de facturation", dt.date.fromisoformat(op["parametres"]["date_facturation"]).strftime("%d/%m/%Y")),
                ("Environnement", CFG["environnements"][op["env"]]["libelle"]), ("Préparé par", op.get("cree_par_nom") or op["cree_par"]),
                ("Validé par", op.get("valide_par_nom") or op.get("valide_par")), ("Table des FACID", op["parametres"]["table"]),
                ("Factures à facturer (liste)", r.get("nb")), ("Écartées par les filtres", r.get("nb_exclues_filtres")),
                ("Retenues", r.get("nb_retenues")), ("Factures générées", r.get("nb_factures")), ("Mises en différé", r.get("nb_differees"))]
    return rapports.classeur("Facturation des IR", synthese, [
        ("Factures générées", f["colonnes"], f["lignes"]),
        ("Retenues", cols, [l for l in lignes if l.get("FACID") in ret]),
        ("Écartées", cols + ["exclu_par"], [{**l, "exclu_par": l["exclu_par"] or "Exclue à la validation"} for l in lignes if l.get("FACID") not in ret]),
    ], operations.chemin_fichier(op_id, f"Facturation_IR_{op['parametres']['date_facturation']}.xlsx"))


# --------------------------------------------------------------------------- calcul des IR (tâche planifiée)
def calcul(env: str, options: dict, destinataires: list[str]) -> str:
    fin = dt.date.today()
    op = operations.creer("facturation", "calcul", f"Calcul des IR au {fin:%d/%m/%Y}", env, None,
                          [("batch", "Batch de calcul des IR"), ("liste", "Liste à facturer")],
                          {"date": fin.isoformat(), "destinataires": destinataires}, "planifie")
    execution.commande("calcul_ir", env, date=f"{fin:%Y%m%d}", log="x", tmp="x")      # lève une erreur claire si non configurée

    def go(o):
        rep = config_env(env)["serveur_batch"]["dossier_facturation"]
        log = ntpath.join(rep, f"Calcul_ir_{fin:%d%m%Y}.log")
        operations.etape(o["id"], "batch", "en_cours")
        res = execution.executer(env, "calcul_ir", {"date": f"{fin:%Y%m%d}", "log": log, "tmp": ntpath.join(rep, f"Calcul_ir_{fin:%d%m%Y}.tmp")},
                                 {}, log, lambda t: operations.log(o["id"], t))
        operations.log(o["id"], res["log"])
        operations.etape(o["id"], "batch", "ok")
        operations.etape(o["id"], "liste", "en_cours")
        n = len(_a_facturer(env, fin))
        operations.etape(o["id"], "liste", "ok", f"{n} facture(s) IR prête(s) à facturer")
        operations.resume(o["id"], nb=n, message=f"{n} facture(s) IR à facturer ce mois-ci", email={"Factures à facturer": n})
        return "termine"
    operations.demarrer(op["id"], go, None)
    return op["id"]
