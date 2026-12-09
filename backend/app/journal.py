"""Journal d'activité : qui a fait quoi, quand, d'où, sur quel environnement."""
from __future__ import annotations

from . import db


def ecrire(login: str | None, categorie: str, action: str, detail: str = "", ip: str = "",
           env: str | None = None, operation: str | None = None) -> None:
    db.executer("INSERT INTO journal (quand, login, categorie, action, detail, ip, env, operation) VALUES (?,?,?,?,?,?,?,?)",
                (db.maintenant(), login, categorie, action, detail, ip, env, operation))


def lire(login: str = "", categorie: str = "", depuis: str = "", env: str = "", limite: int = 1000) -> list[dict]:
    sql = "SELECT j.*, u.nom FROM journal j LEFT JOIN utilisateurs u ON u.login = j.login WHERE 1=1"
    p: list = []
    for col, val in (("j.login", login.lower()), ("j.categorie", categorie), ("j.env", env)):
        if val:
            sql += f" AND {col} = ?"
            p.append(val)
    if depuis:
        sql += " AND j.quand >= ?"
        p.append(depuis)
    sql += " ORDER BY j.id DESC LIMIT ?"
    p.append(min(int(limite), 10000))
    return db.lignes(sql, p)
