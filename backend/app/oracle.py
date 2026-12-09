"""Accès à Oracle (Cassiopae) par environnement. Mode « léger » d'oracledb : aucun client Oracle à installer.

Toutes les requêtes passent par des variables liées (:nom) : aucune valeur n'est collée dans le SQL.
"""
from __future__ import annotations

import contextlib
import datetime as dt
from decimal import Decimal

from .config import env as config_env


def _json(v):
    if isinstance(v, Decimal):
        return int(v) if v == v.to_integral_value() else float(v)
    if isinstance(v, (dt.datetime, dt.date)):
        return v.strftime("%d/%m/%Y") if not isinstance(v, dt.datetime) or (v.hour, v.minute, v.second) == (0, 0, 0) \
            else v.strftime("%d/%m/%Y %H:%M:%S")
    return v


@contextlib.contextmanager
def connexion(env: str, schema: str = "back"):
    """schema « back » = BATCH_USER (données), « front » = FRONT_USER (comptes utilisateurs),
    « effets » = schéma EFFET (extraction des effets ; à défaut de compte dédié, BATCH_USER)."""
    import oracledb

    o = config_env(env)["oracle"]
    if not o.get("dsn"):
        raise RuntimeError(f"Base Oracle non configurée pour l'environnement « {env} ».")
    if schema == "front":
        user, mdp = o["utilisateur_front"], o["mot_de_passe_front"]
    elif schema == "effets" and o.get("utilisateur_effets") and o.get("mot_de_passe_effets"):
        user, mdp = o["utilisateur_effets"], o["mot_de_passe_effets"]
    else:
        user, mdp = o["utilisateur"], o["mot_de_passe"]
    cnx = oracledb.connect(user=user, password=mdp, dsn=o["dsn"], tcp_connect_timeout=10)
    try:
        yield cnx
    finally:
        cnx.close()


def requete(env: str, sql: str, binds: dict | None = None, schema: str = "back", limite: int | None = None) -> list[dict]:
    with connexion(env, schema) as c:
        cur = c.cursor()
        cur.execute(sql, binds or {})
        cols = [d[0] for d in cur.description]
        rows = cur.fetchmany(limite) if limite else cur.fetchall()
        return [{k: _json(v) for k, v in zip(cols, r)} for r in rows]


def colonnes_et_lignes(env: str, sql: str, binds: dict | None = None) -> dict:
    with connexion(env) as c:
        cur = c.cursor()
        cur.execute(sql, binds or {})
        cols = [d[0] for d in cur.description]
        return {"colonnes": cols, "lignes": [{k: _json(v) for k, v in zip(cols, r)} for r in cur.fetchall()]}


def tester(env: str) -> str:
    r = requete(env, "SELECT SYS_CONTEXT('USERENV','DB_NAME') AS base, SYS_CONTEXT('USERENV','SESSION_USER') AS compte FROM dual")
    return f"{r[0]['BASE']} · {r[0]['COMPTE']}"


def sql_fichier(chemin: str, bloc: str | None = None) -> str:
    """Lit un fichier .sql ; avec bloc, renvoie la section « -- @bloc » jusqu'à la suivante."""
    with open(chemin, encoding="utf-8") as f:
        texte = f.read()
    if bloc is None:
        return texte.strip().rstrip(";")
    morceaux, courant, nom = {}, [], None
    for ligne in texte.splitlines():
        if ligne.strip().startswith("-- @"):
            if nom:
                morceaux[nom] = "\n".join(courant).strip().rstrip(";")
            nom, courant = ligne.strip()[4:].strip(), []
        elif nom:
            courant.append(ligne)
    if nom:
        morceaux[nom] = "\n".join(courant).strip().rstrip(";")
    return morceaux[bloc]
