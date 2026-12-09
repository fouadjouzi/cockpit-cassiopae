"""Outils Cassiopae de la DSI : comptes utilisateurs, agences, caches, affectation des portefeuilles.

Chaque action est une opération tracée (qui, quand, quoi, résultat). Toutes les requêtes utilisent des variables liées.
"""
from __future__ import annotations

import datetime as dt
import io
import re
import secrets
import string
import time
import unicodedata

from ... import db, execution, operations, oracle, rapports
from ...config import CFG, DEMO

RE_UTICODE = re.compile(r"^[A-Za-z0-9_.-]{2,30}$")

AGENCES_CONNUES = [(10, "LeaseCo - Agence Nord"), (11, "LeaseCo - Agence Centre"), (12, "LeaseCo - Agence Est"),
                   (13, "LeaseCo - Agence Ouest"), (14, "LeaseCo - Agence Sud")]

# Réinitialisation du mot de passe : bloc PL/SQL de la procédure LeaseCo, avec variables liées (:uticode, :mdp)
PLSQL_MDP = """
DECLARE
    SUTICODE VARCHAR2(30) := :uticode;
    SNEWBATCHPASSWORD VARCHAR2(100) := :mdp;
    INTERATIONPWDSECURITY NUMBER := 1000;
    HASHALGOINTOPPARAM VARCHAR2(20);
    TXTTOHASH VARCHAR2(100);
    HASHEDPWD VARCHAR2(100);
    PWDSALT VARCHAR2(100);
    RNDSALT VARCHAR2(100);
    CURSOR C1 IS SELECT UTICODE, UTIPWDSALT FROM UTILISATEUR WHERE UTICODE = SUTICODE AND UTIFLAGINACTIF IS NULL;
BEGIN
    :nb := 0;
    FOR C1R IN C1 LOOP
        BEGIN
            SELECT TPATEXTE INTO HASHALGOINTOPPARAM FROM TOPPARAM WHERE TOPTABLE = 'AUTHENTICATION' AND TPAPARAM = 'UTIPWDHASHALGO'
               AND UGECODE = (SELECT UGECODE FROM UTILISATEUR WHERE UTICODE = SUTICODE AND UTIFLAGINACTIF IS NULL);
        EXCEPTION WHEN OTHERS THEN HASHALGOINTOPPARAM := 'SHA-256';
        END;
        IF HASHALGOINTOPPARAM IS NULL OR HASHALGOINTOPPARAM = '' THEN HASHALGOINTOPPARAM := 'SHA-256'; END IF;
        IF C1R.UTIPWDSALT IS NOT NULL THEN
            PWDSALT := UTL_RAW.CAST_TO_VARCHAR2(UTL_ENCODE.BASE64_DECODE(UTL_RAW.CAST_TO_RAW(C1R.UTIPWDSALT)));
        ELSE
            SELECT DBMS_RANDOM.STRING('A', 8) INTO RNDSALT FROM DUAL;
            PWDSALT := RNDSALT;
        END IF;
        TXTTOHASH := PWDSALT || SNEWBATCHPASSWORD || SUTICODE;
        HASHEDPWD := LOWER(RAWTOHEX(DBMS_CRYPTO.HASH(UTL_RAW.CAST_TO_RAW(TXTTOHASH), 4)));
        FOR COUNTER IN 1..INTERATIONPWDSECURITY LOOP
            HASHEDPWD := LOWER(RAWTOHEX(DBMS_CRYPTO.HASH(HASHEDPWD, 4)));
        END LOOP;
        UPDATE UTILISATEUR SET UTIPWD = HASHEDPWD, UTIPWDDTCHGD = SYSDATE, UTIPWDHASHALGORITHM = UPPER(TRIM(HASHALGOINTOPPARAM)),
               UTIFLAGPASSWORD = 1, UTIWHODUNNIT = UTICODE, UTILOCKED = 'N', UTILOCKTIME = NULL, UTIFLAGPERMANENT = 0, UTIATTEMPTS = 0
         WHERE UTICODE = SUTICODE AND UTIFLAGINACTIF IS NULL;
        IF C1R.UTIPWDSALT IS NULL THEN
            UPDATE UTILISATEUR SET UTIPWDSALT = UTL_RAW.CAST_TO_VARCHAR2(UTL_ENCODE.BASE64_ENCODE(UTL_RAW.CAST_TO_RAW(PWDSALT)))
             WHERE UTICODE = C1R.UTICODE AND UTIFLAGINACTIF IS NULL;
        END IF;
        :nb := :nb + 1;
    END LOOP;
    COMMIT;
EXCEPTION WHEN OTHERS THEN ROLLBACK; RAISE;
END;
"""

# --------------------------------------------------------------------------- démo
_DEMO_UTILS = {
    "LINAB": ("BELKACEM", "Lina", None, "N"), "SOFIAK": ("KACI", "Sofia", None, "N"), "RAYANM": ("MANSOURI", "Rayan", None, "N"),
    "AMELT": ("TOUATI", "Amel", None, "Y"), "INESB": ("BRAHIMI", "Ines", 1, "Y"), "KARIMM": ("MERAD", "Karim", None, "N"),
    "NADIAS": ("SAIDI", "Nadia", None, "N"), "OMARZ": ("ZERROUKI", "Omar", None, "N"), "YANISD": ("DJEBBAR", "Yanis", None, "N"),
    "WALIDF": ("FERHAT", "Walid", None, "N"), "SAMIRH": ("HAMDI", "Samir", None, "N"), "MEHDIH": ("HAMDI", "Mehdi", None, "N"),
    "TAREKL": ("LOUNIS", "Tarek", None, "N"),
}
_DEMO_AGENCES_UTI: dict[str, list] = {"RAYANM": [(14, "AGENCE", 0)], "LINAB": [(10, "AGENCE", 1)]}
_DEMO_PORTFL = {"KARIMM", "NADIAS", "OMARZ", "YANISD", "WALIDF", "SAMIRH", "MEHDIH"}


def _op(titre: str, env: str, par: dict, etapes: list[tuple[str, str]], params: dict) -> dict:
    op = operations.creer("outils", params.get("action", "outil"), titre, env, par, etapes, params)
    operations.maj(op["id"], statut="en_cours", lance_par=par["login"], lance_le=db.maintenant(), valide_par=par["login"])
    return op


def _fin(op_id: str, statut: str, message: str, **resume) -> dict:
    operations.maj(op_id, statut=statut, fini_le=db.maintenant(), resume={"message": message, **resume},
                   erreur=message if statut == "echec" else None)
    operations._fin(op_id)
    return operations.lire(op_id)


def _verifier_code(u: str) -> str:
    u = (u or "").strip().upper()
    if not RE_UTICODE.match(u):
        raise ValueError("Code utilisateur Cassiopae invalide (lettres, chiffres, 2 à 30 caractères).")
    return u


# --------------------------------------------------------------------------- comptes
def chercher_comptes(env: str, q: str) -> list[dict]:
    q = (q or "").strip().upper()
    if len(q) < 2:
        return []
    if DEMO:
        return [{"UTICODE": k, "UTINOM": v[0], "UTIPRENOM": v[1], "INACTIF": bool(v[2]), "VERROUILLE": v[3] == "Y"}
                for k, v in _DEMO_UTILS.items() if q in k or q in v[0] or q in v[1].upper()][:30]
    r = oracle.requete(env, "SELECT UTICODE, UTINOM, UTIPRENOM, UTIFLAGINACTIF, UTILOCKED FROM UTILISATEUR "
                            "WHERE UPPER(UTICODE) LIKE :q OR UPPER(UTINOM) LIKE :q OR UPPER(UTIPRENOM) LIKE :q ORDER BY UTINOM",
                       {"q": f"%{q}%"}, limite=30)
    return [{"UTICODE": x["UTICODE"], "UTINOM": x["UTINOM"], "UTIPRENOM": x["UTIPRENOM"], "INACTIF": bool(x["UTIFLAGINACTIF"]),
             "VERROUILLE": x["UTILOCKED"] == "Y"} for x in r]


def _existe(env: str, u: str) -> bool:
    if DEMO:
        return u in _DEMO_UTILS
    return bool(oracle.requete(env, "SELECT 1 FROM UTILISATEUR WHERE UTICODE = :u", {"u": u}))


def creer_compte(env: str, nouveau: str, modele: str, nom: str, prenom: str, par: dict) -> dict:
    nouveau, modele = _verifier_code(nouveau), _verifier_code(modele)
    if not nom.strip() or not prenom.strip():
        raise ValueError("Nom et prénom obligatoires.")
    if _existe(env, nouveau):
        raise ValueError(f"Le code {nouveau} existe déjà dans Cassiopae.")
    if not _existe(env, modele):
        raise ValueError(f"Le compte modèle {modele} est introuvable.")
    op = _op(f"Création du compte {nouveau}", env, par, [("front", "Compte (front)"), ("back", "Droits (back)")],
             {"action": "creation_compte", "uticode": nouveau, "modele": modele})
    try:
        operations.etape(op["id"], "front", "en_cours")
        if DEMO:
            time.sleep(0.6)
            _DEMO_UTILS[nouveau] = (nom.upper(), prenom, None, "N")
        else:
            with oracle.connexion(env, "front") as c:
                c.cursor().callproc("p_duplicate_user_fo", [nouveau, modele, nom.strip(), prenom.strip()])
                c.commit()
        operations.etape(op["id"], "front", "ok", f"Copie de {modele}")
        operations.etape(op["id"], "back", "en_cours")
        if not DEMO:
            with oracle.connexion(env) as c:
                c.cursor().callproc("p_duplicate_accesrights_bo", [nouveau, modele])
                c.commit()
        operations.etape(op["id"], "back", "ok", "Droits copiés")
        return _fin(op["id"], "termine", f"Compte {nouveau} créé sur le modèle de {modele}")
    except Exception as e:
        return _fin(op["id"], "echec", str(e)[:500])


def desactiver_compte(env: str, uticode: str, par: dict, reactiver: bool = False) -> dict:
    u = _verifier_code(uticode)
    titre = f"{'Réactivation' if reactiver else 'Désactivation'} du compte {u}"
    op = _op(titre, env, par, [("maj", titre)], {"action": "reactivation" if reactiver else "desactivation", "uticode": u})
    try:
        if DEMO:
            if u not in _DEMO_UTILS:
                raise ValueError(f"Compte {u} introuvable.")
            v = _DEMO_UTILS[u]
            _DEMO_UTILS[u] = (v[0], v[1], None if reactiver else 1, "N" if reactiver else "Y")
            n = 1
        else:
            with oracle.connexion(env) as c:
                cur = c.cursor()
                if reactiver:
                    cur.execute("UPDATE UTILISATEUR SET UTIFLAGINACTIF = NULL, UTILOCKED = 'N', UTIATTEMPTS = 0 WHERE UTICODE = :u", {"u": u})
                else:
                    cur.execute("UPDATE UTILISATEUR SET UTIFLAGINACTIF = 1, UTILOCKED = 'Y' WHERE UTICODE = :u", {"u": u})
                n = cur.rowcount
                if n != 1:
                    c.rollback()
                    raise ValueError(f"Compte {u} introuvable.")
                c.commit()
        operations.etape(op["id"], "maj", "ok")
        return _fin(op["id"], "termine", f"Compte {u} {'réactivé' if reactiver else 'désactivé et verrouillé'}")
    except Exception as e:
        operations.etape(op["id"], "maj", "erreur", str(e)[:300])
        return _fin(op["id"], "echec", str(e)[:500])


def generer_mot_de_passe() -> str:
    alpha = string.ascii_letters + string.digits
    while True:
        m = "".join(secrets.choice(alpha) for _ in range(10)) + secrets.choice("@#$%") + secrets.choice(string.digits)
        if any(c.islower() for c in m) and any(c.isupper() for c in m):
            return m


def reinitialiser_mot_de_passe(env: str, uticode: str, par: dict) -> dict:
    """Renvoie l'opération + le mot de passe provisoire (affiché UNE fois, jamais enregistré ni journalisé)."""
    u = _verifier_code(uticode)
    # Usage LeaseCo : mot de passe provisoire = UTICODE (changement imposé à la 1re connexion, UTIFLAGPASSWORD = 1)
    mdp = u if CFG["outils"].get("mot_de_passe_provisoire", "uticode") == "uticode" else generer_mot_de_passe()
    op = _op(f"Mot de passe de {u}", env, par, [("maj", "Réinitialisation")], {"action": "mot_de_passe", "uticode": u})
    try:
        if DEMO:
            if u not in _DEMO_UTILS or _DEMO_UTILS[u][2]:
                raise ValueError(f"Compte {u} introuvable ou inactif.")
            n = 1
        else:
            with oracle.connexion(env) as c:
                cur = c.cursor()
                nb = cur.var(int)
                cur.execute(PLSQL_MDP, {"uticode": u, "mdp": mdp, "nb": nb})
                n = nb.getvalue()
        if not n:
            raise ValueError(f"Compte {u} introuvable ou inactif.")
        operations.etape(op["id"], "maj", "ok", "Mot de passe provisoire à changer à la 1re connexion")
        return {"operation": _fin(op["id"], "termine", f"Mot de passe de {u} réinitialisé (compte déverrouillé)"), "mot_de_passe": mdp}
    except Exception as e:
        operations.etape(op["id"], "maj", "erreur", str(e)[:300])
        return {"operation": _fin(op["id"], "echec", str(e)[:500]), "mot_de_passe": None}


# --------------------------------------------------------------------------- agences
def agences(env: str) -> list[dict]:
    connues = [{"ACTID": a, "LIBELLE": l} for a, l in AGENCES_CONNUES]
    if DEMO:
        return connues
    try:
        r = oracle.requete(env, "SELECT ACTID, ACTLIBCOURT AS LIBELLE FROM ACTEUR WHERE ACTID IN "
                                "(SELECT ACTID FROM ACTROLE WHERE ROLCODE = 'AGENCE') ORDER BY ACTID")
        return r or connues
    except Exception:  # noqa: BLE001  (colonne du libellé différente : liste connue)
        return connues


def agences_compte(env: str, uticode: str) -> list[dict]:
    u = _verifier_code(uticode)
    noms = {a["ACTID"]: a["LIBELLE"] for a in agences(env)}
    if DEMO:
        r = [{"ACTID": a, "ROLCODE": rc, "DEFAULTBRANCH": d} for a, rc, d in _DEMO_AGENCES_UTI.get(u, [])]
    else:
        r = oracle.requete(env, "SELECT ACTID, ROLCODE, DEFAULTBRANCH FROM LKUTIARO WHERE UTICODE = :u", {"u": u})
    return [{**x, "LIBELLE": noms.get(x["ACTID"], str(x["ACTID"])),
             "PROFIL": "Validation" if x["DEFAULTBRANCH"] == 0 else "Consultation et vérification"} for x in r]


def affecter_agence(env: str, uticode: str, actid: int, profil: int, par: dict) -> dict:
    u = _verifier_code(uticode)
    if profil not in (0, 1):
        raise ValueError("Profil invalide.")
    lib = {a["ACTID"]: a["LIBELLE"] for a in agences(env)}.get(actid)
    if not lib:
        raise ValueError("Agence inconnue.")
    if any(a["ACTID"] == actid for a in agences_compte(env, u)):
        raise ValueError(f"{u} est déjà affecté à {lib}.")
    op = _op(f"Agence de {u} : {lib}", env, par, [("maj", "Affectation")], {"action": "agence", "uticode": u, "actid": actid, "profil": profil})
    try:
        if DEMO:
            _DEMO_AGENCES_UTI.setdefault(u, []).append((actid, "AGENCE", profil))
        else:
            with oracle.connexion(env) as c:
                c.cursor().execute("INSERT INTO LKUTIARO (ACTID, UTICODE, ROLCODE, DEFAULTBRANCH) VALUES (:a, :u, 'AGENCE', :p)",
                                   {"a": actid, "u": u, "p": profil})
                c.commit()
        operations.etape(op["id"], "maj", "ok")
        return _fin(op["id"], "termine", f"{u} affecté à {lib} ({'validation' if profil == 0 else 'consultation et vérification'})")
    except Exception as e:
        return _fin(op["id"], "echec", str(e)[:500])


# --------------------------------------------------------------------------- caches
def vider_caches(env: str, par: dict) -> dict:
    op = operations.creer("outils", "caches", "Vidage des caches Cassiopae", env, par, [("caches", "CleanCache (front et back)")],
                          {"action": "caches"})

    def go(o):
        operations.etape(o["id"], "caches", "en_cours")
        res = execution.executer(env, "caches", {}, {}, None, lambda t: operations.log(o["id"], t), max_s=1800,
                                 demo=lambda s: execution.simuler([(0.5, "CleanCache : choix 3 (front et back)"),
                                                                   (1.5, "Caches front vidés"), (1.0, "Caches back vidés")], s))
        operations.log(o["id"], res["log"])
        operations.etape(o["id"], "caches", "ok")
        operations.resume(o["id"], message="Caches front et back vidés")
        return "termine"
    operations.demarrer(op["id"], go, par)
    return operations.lire(op["id"])


# --------------------------------------------------------------------------- portefeuilles
def _norm(s) -> str:
    return unicodedata.normalize("NFKD", str(s or "")).encode("ascii", "ignore").decode().upper().strip()


def _mots(s) -> set[str]:
    return {m for m in re.split(r"[^A-Z]+", _norm(s)) if len(m) > 1}


def _utilisateurs_actifs(env: str) -> list[dict]:
    if DEMO:
        return [{"UTICODE": k, "UTINOM": v[0], "UTIPRENOM": v[1]} for k, v in _DEMO_UTILS.items() if not v[2]]
    return oracle.requete(env, "SELECT UTICODE, UTINOM, UTIPRENOM FROM UTILISATEUR WHERE UTIFLAGINACTIF IS NULL")


def correspondre(nom: str, utilisateurs: list[dict]) -> tuple[str | None, list[dict]]:
    """Le nom de famille est cherché DANS le libellé reçu (ordre nom/prénom indifférent). Homonymes départagés par le prénom."""
    mots = _mots(nom)
    cands = [u for u in utilisateurs if _mots(u["UTINOM"]) and _mots(u["UTINOM"]) <= mots]
    if len(cands) > 1:
        fins = [u for u in cands if _mots(u["UTIPRENOM"]) & mots]
        cands = fins or cands
    return (cands[0]["UTICODE"] if len(cands) == 1 else None), cands


def _habilites(env: str, codes: list[str]) -> set[str]:
    if not codes:
        return set()
    if DEMO:
        return {c for c in codes if c in _DEMO_PORTFL}
    binds = {f"u{i}": c for i, c in enumerate(codes)}
    r = oracle.requete(env, f"SELECT DISTINCT UTICODE FROM LKDOSUTITSM WHERE TSMMETIER = 'PORTFL' AND UTICODE IN "
                            f"({', '.join(':' + k for k in binds)})", binds)
    return {x["UTICODE"] for x in r}


def _dossiers(env: str, contrats: list[str]) -> dict[str, dict]:
    if DEMO:
        return {c: {"dosid": int(c) * 3, "actuel": (["KARIMM", "NADIAS", None][int(c) % 3])} for c in contrats if c.isdigit() and int(c) % 29}
    res = {}
    for i in range(0, len(contrats), 500):
        binds = {f"c{k}": v for k, v in enumerate(contrats[i:i + 500])}
        for x in oracle.requete(env, "SELECT TO_CHAR(d.DOSNUM) AS DOSNUM, d.DOSID, (SELECT MAX(l.UTICODE) FROM LKDOSUTITSM l WHERE "
                                     "l.DOSID = d.DOSID AND l.TSMMETIER = 'PORTFL') AS ACTUEL FROM DOSSIER d WHERE TO_CHAR(d.DOSNUM) IN "
                                     f"({', '.join(':' + k for k in binds)})", binds):
            res[x["DOSNUM"]] = {"dosid": x["DOSID"], "actuel": x["ACTUEL"]}
    return res


def lire_portefeuilles(nom: str, contenu: bytes) -> list[dict]:
    from openpyxl import load_workbook
    if not nom.lower().endswith((".xlsx", ".xlsm")):
        raise ValueError("Fichier Excel (.xlsx) attendu.")
    ws = load_workbook(io.BytesIO(contenu), data_only=True, read_only=True).active
    rangees = [list(r) for r in ws.iter_rows(values_only=True)]
    entete = [_norm(x) for x in (rangees[0] if rangees else [])]
    c_ctr = next((i for i, t in enumerate(entete) if "CONTRAT" in t), None)
    c_res = next((i for i, t in enumerate(entete) if "RESPONSABLE" in t or "GESTIONNAIRE" in t or "PORTEFEUILLE" in t), None)
    if c_ctr is None or c_res is None:
        raise ValueError("Colonnes introuvables : la 1re ligne doit contenir « Contrat » et « Responsable portefeuille ».")
    res = []
    for n, r in enumerate(rangees[1:], start=2):
        ctr, resp = (r[c_ctr] if c_ctr < len(r) else None), (r[c_res] if c_res < len(r) else None)
        if ctr in (None, "") and resp in (None, ""):
            continue
        if isinstance(ctr, float) and ctr.is_integer():
            ctr = int(ctr)
        res.append({"ligne": n, "contrat": str(ctr or "").strip(), "responsable": str(resp or "").strip()})
    return res


def _classer(env: str, op_id: str) -> dict:
    lignes = operations.charger(op_id, "lignes", [])
    corr = operations.charger(op_id, "correspondances", {})
    hab = _habilites(env, sorted({c for c in corr.values() if c}))
    dossiers = operations.charger(op_id, "dossiers", {})
    for l in lignes:
        u = corr.get(l["responsable"])
        d = dossiers.get(l["contrat"])
        l["uticode"] = u
        if not l["contrat"].isdigit():
            l["statut"], l["remarque"] = "invalide", "Numéro de contrat invalide"
        elif not d:
            l["statut"], l["remarque"] = "introuvable", "Dossier introuvable"
        elif not u:
            l["statut"], l["remarque"] = "sans_utilisateur", "Responsable non identifié : choisissez son code"
        elif u not in hab:
            l["statut"], l["remarque"] = "non_habilite", f"{u} n'a pas l'habilitation PORTFL (à créer par le paramétrage)"
        elif d["actuel"] == u:
            l["statut"], l["remarque"] = "deja", "Déjà affecté à ce responsable"
        else:
            l["statut"] = "maj" if d["actuel"] else "creation"
            l["remarque"] = f"Remplace {d['actuel']}" if d["actuel"] else "Nouvelle affectation"
    operations.sauver(op_id, "lignes", lignes)
    compte = {s: sum(l["statut"] == s for l in lignes) for s in ("maj", "creation", "deja", "introuvable", "sans_utilisateur", "non_habilite", "invalide")}
    noms = {}
    for l in lignes:
        noms.setdefault(l["responsable"], {"nom": l["responsable"], "uticode": l["uticode"], "nb": 0, "habilite": l["uticode"] in hab})
        noms[l["responsable"]]["nb"] += 1
    operations.sauver(op_id, "noms", list(noms.values()))
    a_faire = compte["maj"] + compte["creation"]
    pb = compte["introuvable"] + compte["sans_utilisateur"] + compte["non_habilite"] + compte["invalide"]
    operations.etape(op_id, "controle", "alerte" if pb else "ok", f"{a_faire} dossier(s) à affecter" + (f" · {pb} en anomalie" if pb else ""))
    operations.maj(op_id, statut="attente_validation", resume={**compte, "nb": len(lignes), "a_faire": a_faire, "anomalies": pb})
    return operations.lire(op_id)


def preparer_portefeuilles(env: str, nom: str, contenu: bytes, date_effet: dt.date, par: dict) -> dict:
    lignes = lire_portefeuilles(nom, contenu)
    op = operations.creer("outils", "portefeuilles", f"Portefeuilles · {nom}", env, par,
                          [("lecture", "Lecture du fichier"), ("correspondance", "Responsables → codes Cassiopae"),
                           ("controle", "Contrôles (dossiers, habilitation PORTFL)"), ("validation", "Validation"),
                           ("ecriture", "Mise à jour puis création"), ("verification", "Vérification")],
                          {"fichier": nom, "date_effet": date_effet.isoformat()})
    operations.etape(op["id"], "lecture", "ok", f"{len(lignes)} contrat(s)")
    utils = _utilisateurs_actifs(env)
    corr, ambigus = {}, 0
    for n in sorted({l["responsable"] for l in lignes if l["responsable"]}):
        code, cands = correspondre(n, utils)
        corr[n] = code
        ambigus += code is None
    operations.sauver(op["id"], "lignes", lignes)
    operations.sauver(op["id"], "correspondances", corr)
    operations.sauver(op["id"], "dossiers", _dossiers(env, sorted({l["contrat"] for l in lignes if l["contrat"].isdigit()})))
    operations.etape(op["id"], "correspondance", "alerte" if ambigus else "ok",
                     f"{len(corr) - ambigus}/{len(corr)} responsable(s) identifié(s)" + (f" · {ambigus} à choisir" if ambigus else ""))
    return _classer(env, op["id"])


def candidats(env: str, op_id: str) -> list[dict]:
    utils = _utilisateurs_actifs(env)
    res = []
    for n in operations.charger(op_id, "noms", []):
        _, c = correspondre(n["nom"], utils)
        res.append({**n, "candidats": [{"UTICODE": u["UTICODE"], "NOM": f"{u['UTIPRENOM'] or ''} {u['UTINOM'] or ''}".strip()} for u in c]})
    return res


def corriger(op_id: str, nom: str, uticode: str | None, par: dict) -> dict:
    op = operations.lire(op_id)
    if op["statut"] != "attente_validation":
        raise ValueError("Ce fichier n'est plus modifiable.")
    corr = operations.charger(op_id, "correspondances", {})
    if nom not in corr:
        raise ValueError("Responsable inconnu dans ce fichier.")
    corr[nom] = _verifier_code(uticode) if uticode else None
    operations.sauver(op_id, "correspondances", corr)
    return _classer(op["env"], op_id)


def lancer_portefeuilles(op_id: str, par: dict) -> dict:
    op = operations.lire(op_id)
    if op["statut"] != "attente_validation":
        raise ValueError("Ce fichier n'est plus à valider.")
    if not op["resume"]["a_faire"]:
        raise ValueError("Aucun dossier à affecter.")
    operations.etape(op_id, "validation", "ok", f"Validé par {par['affichage']}")
    operations.maj(op_id, valide_par=par["login"], valide_le=db.maintenant())

    def go(o):
        env = o["env"]
        lignes = operations.charger(op_id, "lignes", [])
        date_effet = dt.date.fromisoformat(o["parametres"]["date_effet"]).strftime("%d/%m/%Y")
        maj = [{"u": l["uticode"], "n": l["contrat"]} for l in lignes if l["statut"] == "maj"]
        cre = [{"u": l["uticode"], "n": l["contrat"], "d": date_effet} for l in lignes if l["statut"] == "creation"]
        operations.etape(op_id, "ecriture", "en_cours")
        if DEMO:
            time.sleep(1.0)
            n_maj, n_cre = len(maj), len(cre)
        else:
            with oracle.connexion(env) as c:
                cur = c.cursor()
                try:
                    n_maj = n_cre = 0
                    if maj:   # UPDATE d'abord, INSERT ensuite (procédure LeaseCo)
                        cur.executemany("UPDATE LKDOSUTITSM SET UTICODE = :u WHERE TSMMETIER = 'PORTFL' AND DOSID = "
                                        "(SELECT DOSID FROM DOSSIER WHERE TO_CHAR(DOSNUM) = :n)", maj, arraydmlrowcounts=True)
                        n_maj = sum(cur.getarraydmlrowcounts())
                    if cre:
                        cur.executemany("INSERT INTO LKDOSUTITSM SELECT d.DOSID, 'PROD', 'PORTFL', :u, TO_DATE(:d, 'DD/MM/YYYY'), 0, NULL, NULL "
                                        "FROM DOSSIER d WHERE TO_CHAR(d.DOSNUM) = :n AND NOT EXISTS (SELECT 1 FROM LKDOSUTITSM l "
                                        "WHERE l.DOSID = d.DOSID AND l.TSMMETIER = 'PORTFL')", cre, arraydmlrowcounts=True)
                        n_cre = sum(cur.getarraydmlrowcounts())
                    c.commit()
                except Exception:
                    c.rollback()
                    raise
        operations.etape(op_id, "ecriture", "ok", f"{n_maj} mise(s) à jour · {n_cre} création(s)")
        operations.etape(op_id, "verification", "en_cours")
        cibles = [l for l in lignes if l["statut"] in ("maj", "creation")]
        etat = _dossiers(env, [l["contrat"] for l in cibles]) if not DEMO else {l["contrat"]: {"actuel": l["uticode"]} for l in cibles}
        ko = [l for l in cibles if etat.get(l["contrat"], {}).get("actuel") != l["uticode"]]
        for l in cibles:
            l["resultat"] = "KO" if l in ko else "OK"
        operations.sauver(op_id, "lignes", lignes)
        operations.etape(op_id, "verification", "alerte" if ko else "ok", f"{len(ko)} dossier(s) non conforme(s)" if ko else "Tous les dossiers sont affectés")
        chemin = rapports.classeur("Affectation des portefeuilles", [("Fichier", o["parametres"]["fichier"]), ("Date d'effet", date_effet),
                                                                      ("Mises à jour", n_maj), ("Créations", n_cre), ("Non conformes", len(ko))],
                                   [("Détail", ["ligne", "contrat", "responsable", "uticode", "statut", "remarque", "resultat"], lignes)],
                                   operations.chemin_fichier(op_id, "Portefeuilles.xlsx"))
        operations.resume(op_id, n_maj=n_maj, n_cre=n_cre, n_ko=len(ko), pieces_email=[chemin],
                          message=f"{n_maj + n_cre} dossier(s) affecté(s)" + (f" · {len(ko)} non conforme(s)" if ko else ""))
        return "termine_alerte" if ko else "termine"
    operations.demarrer(op_id, go, par)
    return operations.lire(op_id)
