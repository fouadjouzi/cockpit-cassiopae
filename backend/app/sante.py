"""État des connexions (tableau de bord et paramètres) : Oracle et serveur batch par environnement, annuaire, messagerie."""
from __future__ import annotations

import concurrent.futures as cf
import socket
import time
from urllib.parse import urlparse

from . import annuaire, execution, notifications, oracle
from .config import CFG, DEMO

_cache: dict = {"t": 0, "v": None}


def _tcp(hote: str, port: int, delai: float = 3) -> str:
    with socket.create_connection((hote, port), timeout=delai):
        return f"{hote}:{port} joignable"


def _essai(f, *a) -> dict:
    t0 = time.time()
    try:
        return {"ok": True, "detail": f(*a), "ms": int((time.time() - t0) * 1000)}
    except Exception as e:  # noqa: BLE001
        return {"ok": False, "detail": str(e)[:200], "ms": int((time.time() - t0) * 1000)}


def verifier(forcer: bool = False) -> dict:
    if not forcer and _cache["v"] and time.time() - _cache["t"] < 60:
        return _cache["v"]
    if DEMO:
        # Démo : rien n'est réellement testé → voyants gris (ok = None), jamais verts
        sim = {"ok": None, "detail": "mode démo : non testé", "ms": 0}
        v = {"demo": True, "environnements": {e: {"oracle": dict(sim), "batch": dict(sim)} for e in CFG["environnements"]},
             "annuaire": dict(sim), "messagerie": dict(sim)}
    else:
        taches = {}
        with cf.ThreadPoolExecutor(8) as ex:
            for e in CFG["environnements"]:
                taches[(e, "oracle")] = ex.submit(_essai, oracle.tester, e)
                taches[(e, "batch")] = ex.submit(_essai, execution.tester, e)
            a = CFG["annuaire"]
            if annuaire.configure():
                u = urlparse(a["serveur"])
                taches[("", "annuaire")] = ex.submit(_essai, _tcp, u.hostname, u.port or (636 if u.scheme == "ldaps" else 389))
            m = CFG["messagerie"]
            if notifications.messagerie_configuree():
                taches[("", "messagerie")] = ex.submit(_essai, _tcp, m["serveur"], int(m.get("port", 25)))
        v = {"environnements": {e: {} for e in CFG["environnements"]}}
        for (e, nom), f in taches.items():
            if e:
                v["environnements"][e][nom] = f.result()
            else:
                v[nom] = f.result()
        v.setdefault("annuaire", {"ok": False, "detail": "non configuré", "ms": 0})
        v.setdefault("messagerie", {"ok": False, "detail": "non configurée", "ms": 0})
    v["verifie_le"] = time.strftime("%Y-%m-%dT%H:%M:%S")
    _cache.update(t=time.time(), v=v)
    return v
