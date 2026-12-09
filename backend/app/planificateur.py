"""Tâches planifiées (effets du 5/15/25, calcul des IR en fin de mois…), réglables depuis l'interface.

Planning : liste de jours du mois (1-31, ou « fin » pour le dernier jour) + heure HH:MM.
Le planificateur tourne dans le serveur du cockpit : il se réveille toutes les 30 secondes.
"""
from __future__ import annotations

import calendar
import datetime as dt
import json
import threading
import time
from typing import Callable

from . import db, journal, notifications
from .config import CFG

_TACHES: dict[str, dict] = {}       # code -> {fonction, ...défauts}
_demarre = False


def enregistrer(code: str, module: str, libelle: str, description: str, fonction: Callable[[str, dict, list[str]], str],
                jours: list, heure: str, env: str = "production", options: dict | None = None, actif: bool = False) -> None:
    _TACHES[code] = {"fonction": fonction}
    if not db.ligne("SELECT 1 FROM taches WHERE code=?", (code,)):
        db.executer("INSERT INTO taches (code, module, libelle, description, env, actif, jours, heure, destinataires, options, "
                    "maj_le) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
                    (code, module, libelle, description, env if env in CFG["environnements"] else next(iter(CFG["environnements"])),
                     1 if actif else 0, json.dumps(jours), heure, "[]", json.dumps(options or {}), db.maintenant()))
    else:
        db.executer("UPDATE taches SET libelle=?, description=?, module=? WHERE code=?", (libelle, description, module, code))


def _jours_du_mois(jours: list, annee: int, mois: int) -> list[int]:
    dernier = calendar.monthrange(annee, mois)[1]
    res = set()
    for j in jours:
        if j == "fin":
            res.add(dernier)
        elif isinstance(j, int) and 1 <= j <= 31:
            res.add(min(j, dernier))
    return sorted(res)


def prochaine(t: dict, apres: dt.datetime | None = None) -> str | None:
    if not t["actif"]:
        return None
    apres = apres or dt.datetime.now()
    hh, mm = map(int, t["heure"].split(":"))
    for k in range(0, 14):
        a, m = (apres.year + (apres.month - 1 + k) // 12, (apres.month - 1 + k) % 12 + 1)
        for j in _jours_du_mois(t["jours"], a, m):
            d = dt.datetime(a, m, j, hh, mm)
            if d > apres and not (t.get("derniere_execution") or "").startswith(d.date().isoformat()):
                return d.isoformat(timespec="minutes")
    return None


def _decoder(t: dict) -> dict:
    t = dict(t)
    for k, d in (("jours", []), ("destinataires", []), ("options", {})):
        t[k] = json.loads(t[k]) if t.get(k) else d
    t["actif"] = bool(t["actif"])
    t["prochaine"] = prochaine(t)
    t["disponible"] = t["code"] in _TACHES
    return t


def lister() -> list[dict]:
    return [_decoder(t) for t in db.lignes("SELECT * FROM taches ORDER BY module, code") if t["code"] in _TACHES]


def lire(code: str) -> dict:
    t = db.ligne("SELECT * FROM taches WHERE code=?", (code,))
    if not t:
        raise KeyError(code)
    return _decoder(t)


def modifier(code: str, valeurs: dict, par: dict) -> dict:
    t = lire(code)
    champs = {}
    if "actif" in valeurs:
        champs["actif"] = 1 if valeurs["actif"] else 0
    if "jours" in valeurs:
        jours = [j if j == "fin" else int(j) for j in valeurs["jours"]]
        if not jours or any(j != "fin" and not 1 <= j <= 31 for j in jours):
            raise ValueError("Jours invalides : nombres de 1 à 31, ou « fin » pour le dernier jour du mois.")
        champs["jours"] = json.dumps(jours)
    if "heure" in valeurs:
        h = str(valeurs["heure"])
        try:
            dt.datetime.strptime(h, "%H:%M")
        except ValueError:
            raise ValueError("Heure invalide (format HH:MM).")
        champs["heure"] = h
    if "env" in valeurs:
        if valeurs["env"] not in CFG["environnements"]:
            raise ValueError("Environnement inconnu.")
        champs["env"] = valeurs["env"]
    if "destinataires" in valeurs:
        champs["destinataires"] = json.dumps([d.strip() for d in valeurs["destinataires"] if d.strip()])
    if "options" in valeurs:
        champs["options"] = json.dumps({**t["options"], **valeurs["options"]})
    if champs:
        champs.update(maj_par=par["login"], maj_le=db.maintenant())
        db.executer(f"UPDATE taches SET {', '.join(f'{k}=?' for k in champs)} WHERE code=?", (*champs.values(), code))
        journal.ecrire(par["login"], "taches", "Tâche modifiée",
                       f"{t['libelle']} · " + ", ".join(k for k in champs if k not in ("maj_par", "maj_le")), par.get("ip", ""))
    return lire(code)


def executer(code: str, par: dict | None = None, env: str | None = None) -> str:
    """Lance la tâche maintenant (planificateur ou bouton « Lancer maintenant »). Renvoie l'id de l'opération créée."""
    t = lire(code)
    env = env or t["env"]
    try:
        op_id = _TACHES[code]["fonction"](env, t["options"], t["destinataires"])
        statut = "lancee"
    except Exception as e:  # noqa: BLE001
        op_id, statut = None, "echec"
        notifications.notifier("erreur", f"Tâche « {t['libelle']} » non lancée", str(e)[:300], "/supervision", "taches.voir")
        journal.ecrire(par["login"] if par else "planificateur", "taches", "Tâche en échec", f"{t['libelle']} · {e}"[:300], env=env)
        if par:
            raise
    db.executer("UPDATE taches SET derniere_execution=?, derniere_operation=?, dernier_statut=? WHERE code=?",
                (db.maintenant(), op_id, statut, code))
    if par:
        journal.ecrire(par["login"], "taches", "Tâche lancée manuellement", t["libelle"], par.get("ip", ""), env, op_id)
    return op_id


def _boucle() -> None:
    while True:
        try:
            maintenant = dt.datetime.now()
            for t in lister():
                if not t["actif"]:
                    continue
                hh, mm = map(int, t["heure"].split(":"))
                prevu = maintenant.replace(hour=hh, minute=mm, second=0, microsecond=0)
                if maintenant.day in _jours_du_mois(t["jours"], maintenant.year, maintenant.month) \
                        and prevu <= maintenant < prevu + dt.timedelta(hours=2) \
                        and not (t.get("derniere_execution") or "").startswith(maintenant.date().isoformat()):
                    executer(t["code"])
        except Exception:  # noqa: BLE001
            import traceback
            traceback.print_exc()
        time.sleep(30)


def demarrer() -> None:
    global _demarre
    if not _demarre:
        _demarre = True
        threading.Thread(target=_boucle, daemon=True, name="planificateur").start()
