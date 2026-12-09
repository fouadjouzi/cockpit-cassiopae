"""Moteur d'opérations commun à tous les modules.

Une opération = un traitement tracé de bout en bout : préparation, contrôles, validation, exécution, rapport.
Ses étapes, son log et son résultat sont visibles en direct dans l'interface.
Une seule opération d'écriture à la fois par environnement (verrou), pour ne jamais lancer deux batchs ensemble.
"""
from __future__ import annotations

import datetime as dt
import json
import os
import threading
import traceback
import uuid
from typing import Callable

from . import db, journal, notifications
from .config import CFG, DONNEES

STATUTS = {
    "preparation": "En préparation", "attente_validation": "À valider", "valide": "Validée",
    "en_cours": "En cours", "termine": "Terminée", "termine_alerte": "Terminée avec écarts",
    "echec": "Échec", "annule": "Annulée",
}
FINIS = ("termine", "termine_alerte", "echec", "annule")
_verrous = {e: threading.Lock() for e in CFG["environnements"]}
_occupe: dict[str, str] = {}


def dossier(op_id: str) -> str:
    d = os.path.join(DONNEES, "operations", op_id)
    os.makedirs(d, exist_ok=True)
    return d


def sauver(op_id: str, nom: str, obj) -> None:
    with open(os.path.join(dossier(op_id), f"{nom}.json"), "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, default=str)


def charger(op_id: str, nom: str, defaut=None):
    p = os.path.join(dossier(op_id), f"{nom}.json")
    if not os.path.exists(p):
        return defaut
    with open(p, encoding="utf-8") as f:
        return json.load(f)


def chemin_fichier(op_id: str, nom: str) -> str:
    return os.path.join(dossier(op_id), nom)


def _decoder(r: dict | None) -> dict | None:
    if not r:
        return None
    for k in ("parametres", "resume", "etapes"):
        r[k] = json.loads(r[k]) if r.get(k) else ({} if k != "etapes" else [])
    r["libelle_statut"] = STATUTS.get(r["statut"], r["statut"])
    return r


def creer(module: str, type_: str, titre: str, env: str, par: dict | None, etapes: list[tuple[str, str]],
          parametres: dict | None = None, origine: str = "manuel") -> dict:
    op_id = dt.datetime.now().strftime("%Y%m%d-%H%M%S-") + uuid.uuid4().hex[:5]
    et = [{"code": c, "libelle": l, "statut": "attente", "debut": None, "fin": None, "message": ""} for c, l in etapes]
    db.executer("INSERT INTO operations (id, module, type, titre, env, statut, origine, cree_par, cree_le, maj_le, parametres, "
                "resume, etapes, log) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                (op_id, module, type_, titre, env, "preparation", origine, (par or {}).get("login", "planificateur"),
                 db.maintenant(), db.maintenant(), json.dumps(parametres or {}, ensure_ascii=False, default=str), "{}",
                 json.dumps(et, ensure_ascii=False), ""))
    return lire(op_id)


def lire(op_id: str) -> dict | None:
    return _decoder(db.ligne("SELECT o.*, u.nom AS cree_par_nom, v.nom AS valide_par_nom, l.nom AS lance_par_nom FROM operations o "
                             "LEFT JOIN utilisateurs u ON u.login=o.cree_par LEFT JOIN utilisateurs v ON v.login=o.valide_par "
                             "LEFT JOIN utilisateurs l ON l.login=o.lance_par WHERE o.id=?", (op_id,)))


def lister(module: str = "", env: str = "", statut: str = "", limite: int = 200, sans_log: bool = True) -> list[dict]:
    cols = "o.id, o.module, o.type, o.titre, o.env, o.statut, o.origine, o.cree_par, o.cree_le, o.maj_le, o.valide_par, " \
           "o.lance_par, o.lance_le, o.fini_le, o.parametres, o.resume, o.etapes, o.erreur" + ("" if sans_log else ", o.log")
    sql = f"SELECT {cols}, u.nom AS cree_par_nom FROM operations o LEFT JOIN utilisateurs u ON u.login=o.cree_par WHERE 1=1"
    p: list = []
    for col, val in (("o.module", module), ("o.env", env), ("o.statut", statut)):
        if val:
            sql += f" AND {col}=?"
            p.append(val)
    sql += " ORDER BY o.cree_le DESC LIMIT ?"
    p.append(limite)
    return [_decoder(r) for r in db.lignes(sql, p)]


def maj(op_id: str, **champs) -> None:
    for k in ("parametres", "resume", "etapes"):
        if k in champs:
            champs[k] = json.dumps(champs[k], ensure_ascii=False, default=str)
    champs["maj_le"] = db.maintenant()
    db.executer(f"UPDATE operations SET {', '.join(f'{k}=?' for k in champs)} WHERE id=?", (*champs.values(), op_id))


def resume(op_id: str, **valeurs) -> dict:
    r = lire(op_id)["resume"]
    r.update(valeurs)
    maj(op_id, resume=r)
    return r


def etape(op_id: str, code: str, statut: str, message: str = "") -> None:
    """statut : attente | en_cours | ok | alerte | erreur | ignore."""
    op = lire(op_id)
    for e in op["etapes"]:
        if e["code"] == code:
            e["statut"] = statut
            if statut == "en_cours":
                e["debut"] = db.maintenant()
            elif statut != "attente":
                e["fin"] = db.maintenant()
                e["debut"] = e["debut"] or e["fin"]
            if message:
                e["message"] = message
    maj(op_id, etapes=op["etapes"])


def log(op_id: str, texte: str) -> None:
    db.executer("UPDATE operations SET log=?, maj_le=? WHERE id=?", (texte[-600000:], db.maintenant(), op_id))


def occupation(env: str) -> str | None:
    return _occupe.get(env)


def demarrer(op_id: str, fonction: Callable[[dict], str], par: dict | None, verrouiller: bool = True) -> None:
    """Lance fonction(op) en arrière-plan. Elle renvoie le statut final (termine / termine_alerte / attente_validation)."""
    op = lire(op_id)
    verrou = _verrous[op["env"]]
    if verrouiller and not verrou.acquire(blocking=False):
        autre = lire(_occupe.get(op["env"], "")) or {}
        raise RuntimeError(f"Une autre opération est en cours sur {CFG['environnements'][op['env']]['libelle']} : "
                           f"{autre.get('titre', '…')}. Attendez qu'elle se termine.")
    if verrouiller:
        _occupe[op["env"]] = op_id
    maj(op_id, statut="en_cours", lance_par=(par or {}).get("login", "planificateur"), lance_le=db.maintenant(), erreur=None)

    def go():
        try:
            statut = fonction(lire(op_id)) or "termine"
            maj(op_id, statut=statut, fini_le=db.maintenant())
            _fin(op_id)
        except Exception as e:  # noqa: BLE001
            courant = lire(op_id)
            for et in courant["etapes"]:
                if et["statut"] == "en_cours":
                    et.update(statut="erreur", fin=db.maintenant(), message=str(e)[:500])
            maj(op_id, statut="echec", erreur=str(e)[:2000], etapes=courant["etapes"], fini_le=db.maintenant())
            traceback.print_exc()
            _fin(op_id)
        finally:
            if verrouiller:
                _occupe.pop(op["env"], None)
                verrou.release()
    threading.Thread(target=go, daemon=True, name=f"op-{op_id}").start()


ROUTES = {"effets": "/effets", "rejets": "/rejets", "impots": "/impots", "facturation": "/facturation",
          "outils": "/outils", "taches": "/supervision"}


def lien(op: dict) -> str:
    return f"{CFG['app'].get('url', '').rstrip('/')}{ROUTES.get(op['module'], '')}/{op['id']}"


def _fin(op_id: str) -> None:
    op = lire(op_id)
    env_lib = CFG["environnements"][op["env"]]["libelle"]
    niveau = {"termine": "succes", "termine_alerte": "alerte", "echec": "erreur", "attente_validation": "alerte"}.get(op["statut"], "info")
    message = op["erreur"] or op["resume"].get("message", "")
    notifications.notifier(niveau, f"{op['titre']} · {op['libelle_statut']}", f"{env_lib} · {message}"[:400],
                           f"{ROUTES.get(op['module'], '')}/{op['id']}", f"{op['module']}.voir" if op["module"] in ROUTES else "")
    journal.ecrire(op.get("lance_par") or "planificateur", op["module"], f"{op['titre']} : {op['libelle_statut'].lower()}",
                   message[:300], env=op["env"], operation=op_id)
    # e-mail : destinataires de la tâche planifiée qui l'a lancée, ou paramètres de l'opération
    dest = op["parametres"].get("destinataires") or []
    if dest:
        pieces = [p for p in op["resume"].get("pieces_email", []) if os.path.exists(p)]
        lignes = [("Environnement", env_lib), ("Statut", op["libelle_statut"])] + [
            (k, str(v)) for k, v in op["resume"].get("email", {}).items()]
        if op["erreur"]:
            lignes.append(("Erreur", op["erreur"][:300]))
        test = op["env"] != "production"
        bandeau = (f"TEST — Cet envoi provient de l'environnement de {env_lib.upper()}. Il s'agit d'un essai : "
                   "aucune donnée de production n'a été modifiée.") if test else ""
        intro = op["resume"].get("email_intro", "")
        sujet = (f"[TEST · {env_lib}] " if test else "") + f"{op['titre']} — {op['libelle_statut']}"
        texte = "\n\n".join(x for x in [bandeau, intro, "\n".join(f"{k} : {v}" for k, v in lignes), lien(op)] if x)
        notifications.email(dest, sujet, texte, notifications.html_rapport(op["titre"], niveau, lignes, lien(op), bandeau, intro), pieces)


def annuler(op_id: str, par: dict, motif: str = "") -> dict:
    op = lire(op_id)
    if op["statut"] not in ("preparation", "attente_validation", "valide"):
        raise ValueError("Seule une opération pas encore lancée peut être annulée.")
    maj(op_id, statut="annule", fini_le=db.maintenant(), erreur=motif or None)
    journal.ecrire(par["login"], op["module"], f"{op['titre']} : annulée", motif, par.get("ip", ""), op["env"], op_id)
    return lire(op_id)
