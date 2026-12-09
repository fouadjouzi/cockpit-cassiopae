"""Connexion, sessions, rôles et droits.

- Le mot de passe est vérifié par l'Active Directory (annuaire.py) : jamais stocké.
- Être dans l'AD ne suffit pas : il faut être inscrit dans le cockpit avec un rôle.
- Un rôle = une liste de droits (modifiable dans Administration > Rôles et droits).
"""
from __future__ import annotations

import datetime as dt
import hashlib
import json
import re
import secrets
import threading

from fastapi import Depends, HTTPException, Request

from . import annuaire, db, journal
from .config import CFG, DEMO

COOKIE = "cockpit_session"
RE_LOGIN = re.compile(r"^[a-z0-9._-]{1,64}$")
MAX_ECHECS, FENETRE_MIN = 5, 15

# --------------------------------------------------------------------------- catalogue des droits
DROITS = [
    # (code, module, libellé)
    ("effets.voir", "Effets", "Consulter les intégrations d'effets"),
    ("effets.executer", "Effets", "Valider et lancer une intégration"),
    ("rejets.voir", "Rejets", "Consulter les rejets"),
    ("rejets.executer", "Rejets", "Importer et intégrer des fichiers de rejet"),
    ("impots.voir", "Impôts", "Consulter les intégrations d'impôts"),
    ("impots.executer", "Impôts", "Intégrer des références et dates d'impôts"),
    ("facturation.voir", "Facturation IR", "Consulter la facturation"),
    ("facturation.preparer", "Facturation IR", "Préparer une facturation"),
    ("facturation.valider", "Facturation IR", "Valider et lancer une facturation"),
    ("facturation.regler", "Facturation IR", "Modifier les filtres métier"),
    ("outils.comptes", "Outils Cassiopae", "Comptes Cassiopae (création, désactivation, mot de passe, agence)"),
    ("outils.portefeuilles", "Outils Cassiopae", "Affectation des portefeuilles"),
    ("outils.caches", "Outils Cassiopae", "Vider les caches"),
    ("taches.voir", "Supervision", "Voir les tâches planifiées"),
    ("taches.gerer", "Supervision", "Activer, planifier et lancer les tâches"),
    ("admin.utilisateurs", "Administration", "Gérer les utilisateurs et les rôles"),
    ("admin.journal", "Administration", "Consulter le journal d'activité"),
    ("admin.parametres", "Administration", "Voir les paramètres et l'état des connexions"),
    ("env.production", "Environnements", "Agir sur la PRODUCTION (sinon recette seulement)"),
]
CODES = [d[0] for d in DROITS]

ROLES_DEFAUT = [
    ("admin", "Administrateur", "Tous les droits", CODES),
    ("dsi", "DSI", "Exploitation complète, sans la gestion des utilisateurs",
     [c for c in CODES if c != "admin.utilisateurs"]),
    ("backoffice", "Back-office", "Effets, rejets et impôts",
     ["effets.voir", "effets.executer", "rejets.voir", "rejets.executer", "impots.voir", "impots.executer",
      "taches.voir", "env.production"]),
    ("comptabilite", "Comptabilité", "Impôts, rejets et suivi de la facturation",
     ["effets.voir", "rejets.voir", "rejets.executer", "impots.voir", "impots.executer", "facturation.voir",
      "facturation.valider", "taches.voir", "env.production"]),
    ("consultation", "Consultation", "Lecture seule", ["effets.voir", "rejets.voir", "impots.voir", "facturation.voir",
                                                       "taches.voir"]),
]

# Comptes de démonstration, volontairement non nominatifs
COMPTES_DEMO = [("admin", "Administrateur", "admin", "DSI"),
                ("backoffice", "Back-office", "backoffice", "Back-office"),
                ("compta", "Comptabilité", "comptabilite", "Comptabilité"),
                ("lecture", "Consultation", "consultation", "Direction financière")]
ANNUAIRE_DEMO = [("test.recouvrement", "Test Recouvrement", "", "Recouvrement"),
                 ("test.backoffice", "Test Back-office", "", "Back-office"),
                 ("test.compta", "Test Comptabilité", "", "Comptabilité")]


def _empreinte(jeton: str) -> str:
    return hashlib.sha256(jeton.encode()).hexdigest()


def initialiser() -> None:
    with db.connexion() as c:
        for code, lib, desc, perms in ROLES_DEFAUT:
            c.execute("INSERT OR IGNORE INTO roles VALUES (?,?,?,?,1)", (code, lib, desc, json.dumps(perms)))
        for login in CFG["securite"].get("administrateurs", []):
            c.execute("INSERT OR IGNORE INTO utilisateurs (login, role, actif, cree_le, cree_par) VALUES (?, 'admin', 1, ?, 'config.toml')",
                      (annuaire.normaliser(login), db.maintenant()))
        if DEMO:
            for login, nom, role, service in COMPTES_DEMO:
                c.execute("INSERT INTO utilisateurs (login, nom, role, service, actif, cree_le, cree_par, email) "
                          "VALUES (?,?,?,?,1,?, 'démo', ?) ON CONFLICT(login) DO UPDATE SET nom=excluded.nom, service=excluded.service",
                          (login, nom, role, service, db.maintenant(), f"{login}@demo.local"))
            c.execute("DELETE FROM annuaire WHERE login IN ('n.saidi', 'r.amrani', 'l.bouzid')")  # anciennes données de démo
            for login, nom, _, service in COMPTES_DEMO + ANNUAIRE_DEMO:
                c.execute("INSERT OR REPLACE INTO annuaire VALUES (?,?,?,?,?)", (login, nom, f"{login}@demo.local", service, db.maintenant()))


# --------------------------------------------------------------------------- utilisateurs
def _roles() -> dict:
    return {r["code"]: {**r, "permissions": json.loads(r["permissions"])} for r in db.lignes("SELECT * FROM roles")}


def _format(u: dict) -> dict:
    roles = _roles()
    r = roles.get(u["role"], {"libelle": u["role"], "permissions": []})
    perms = list(r["permissions"])
    return {**u, "libelle_role": r["libelle"], "permissions": perms, "affichage": u.get("nom") or u["login"],
            "preferences": json.loads(u.get("preferences") or "{}"),
            "environnements": [e for e in CFG["environnements"] if e != "production" or "env.production" in perms]}


def utilisateur(login: str) -> dict | None:
    u = db.ligne("SELECT * FROM utilisateurs WHERE login=?", (login.lower(),))
    return _format(u) if u else None


def _bloque(login: str) -> bool:
    depuis = (dt.datetime.now() - dt.timedelta(minutes=FENETRE_MIN)).isoformat(timespec="seconds")
    n = db.ligne("SELECT COUNT(*) n FROM journal WHERE login=? AND action='Connexion refusée' AND quand>=?", (login, depuis))
    return n["n"] >= MAX_ECHECS


def _rafraichir_annuaire(login: str, mdp: str) -> None:
    """À la connexion d'un administrateur : copie locale de l'annuaire (pour chercher les personnes à ajouter)."""
    try:
        profils = annuaire.lister_profils(login, mdp)
        with db.connexion() as c:
            for p in profils:
                c.execute("INSERT OR REPLACE INTO annuaire VALUES (?,?,?,?,?)",
                          (p["login"], p["nom"], p["email"], p["service"], db.maintenant()))
    except Exception:  # noqa: BLE001
        pass


def connecter(identifiant: str, mdp: str, ip: str) -> tuple[str, dict]:
    login = annuaire.normaliser(identifiant)
    if not RE_LOGIN.match(login) or not mdp:
        raise ValueError("Identifiant ou mot de passe incorrect.")
    if _bloque(login):
        journal.ecrire(login, "connexion", "Connexion bloquée", "trop de tentatives", ip)
        raise ValueError(f"Trop de tentatives : réessayez dans {FENETRE_MIN} minutes.")
    if annuaire.configure():
        try:
            profil = annuaire.verifier(login, mdp)
        except annuaire.AnnuaireInjoignable as e:
            journal.ecrire(login, "connexion", "Annuaire injoignable", str(e)[:200], ip)
            raise ValueError("L'annuaire Windows ne répond pas : réessayez dans quelques instants.")
        if profil is None:
            journal.ecrire(login, "connexion", "Connexion refusée", "mot de passe incorrect", ip)
            raise ValueError("Identifiant ou mot de passe incorrect.")
    elif DEMO:
        if mdp != CFG["securite"].get("mot_de_passe_demo", "demo"):
            journal.ecrire(login, "connexion", "Connexion refusée", "mot de passe incorrect", ip)
            raise ValueError("Identifiant ou mot de passe incorrect.")
        profil = {}
    else:
        raise ValueError("Connexion impossible : l'annuaire n'est pas configuré (section [annuaire] de config.toml).")
    u = db.ligne("SELECT * FROM utilisateurs WHERE login=?", (login,))
    if not u or not u["actif"]:
        journal.ecrire(login, "connexion", "Connexion refusée", "compte non autorisé dans le cockpit", ip)
        raise ValueError("Accès non autorisé : demandez à un administrateur de vous ajouter.")
    jeton = secrets.token_urlsafe(32)
    duree = dt.timedelta(hours=float(CFG["securite"].get("duree_session_heures", 8)))
    with db.connexion() as c:
        c.execute("UPDATE utilisateurs SET nom=COALESCE(?, nom), email=COALESCE(?, email), service=COALESCE(?, service), "
                  "derniere_connexion=? WHERE login=?",
                  (profil.get("nom"), profil.get("email"), profil.get("service"), db.maintenant(), login))
        c.execute("DELETE FROM sessions WHERE expire_le < ?", (db.maintenant(),))
        c.execute("INSERT INTO sessions VALUES (?,?,?,?,?)",
                  (_empreinte(jeton), login, db.maintenant(), (dt.datetime.now() + duree).isoformat(timespec="seconds"), ip))
    journal.ecrire(login, "connexion", "Connexion", "", ip)
    moi = utilisateur(login)
    if annuaire.configure() and "admin.utilisateurs" in moi["permissions"]:
        threading.Thread(target=_rafraichir_annuaire, args=(login, mdp), daemon=True).start()
    return jeton, moi


def deconnecter(jeton: str | None, ip: str = "") -> None:
    if not jeton:
        return
    s = db.ligne("SELECT login FROM sessions WHERE empreinte=?", (_empreinte(jeton),))
    db.executer("DELETE FROM sessions WHERE empreinte=?", (_empreinte(jeton),))
    if s:
        journal.ecrire(s["login"], "connexion", "Déconnexion", "", ip)


def session(jeton: str | None) -> dict | None:
    if not jeton:
        return None
    r = db.ligne("SELECT u.* FROM sessions s JOIN utilisateurs u ON u.login = s.login "
                 "WHERE s.empreinte=? AND s.expire_le >= ? AND u.actif = 1", (_empreinte(jeton), db.maintenant()))
    return _format(r) if r else None


# --------------------------------------------------------------------------- dépendances FastAPI
def ip(request: Request) -> str:
    return request.client.host if request.client else ""


def connecte(request: Request) -> dict:
    u = session(request.cookies.get(COOKIE))
    if not u:
        raise HTTPException(401, "Session expirée : reconnectez-vous.")
    u["ip"] = ip(request)
    u["env"] = env_demande(request, u)
    return u


def env_demande(request: Request, u: dict) -> str:
    """Environnement choisi dans l'interface (en-tête X-Environnement). La production exige le droit env.production."""
    e = request.headers.get("X-Environnement") or ("recette" if "recette" in CFG["environnements"] else next(iter(CFG["environnements"])))
    if e not in CFG["environnements"]:
        raise HTTPException(400, f"Environnement inconnu : {e}")
    if e == "production" and "env.production" not in u["permissions"]:
        raise HTTPException(403, "Vous n'avez pas accès à la production.")
    return e


def exiger(*droits: str):
    def dep(u: dict = Depends(connecte)) -> dict:
        manquants = [d for d in droits if d not in u["permissions"]]
        if manquants:
            raise HTTPException(403, "Votre rôle ne permet pas cette action.")
        return u
    return dep


# --------------------------------------------------------------------------- administration
def lister() -> list[dict]:
    return [_format(u) for u in db.lignes("SELECT * FROM utilisateurs ORDER BY actif DESC, COALESCE(nom, login)")]


def ajouter(login: str, role: str, nom: str | None, par: dict) -> dict:
    login = annuaire.normaliser(login)
    if not RE_LOGIN.match(login):
        raise ValueError("Identifiant invalide : indiquez l'identifiant Windows (ex. k.benali).")
    if role not in _roles():
        raise ValueError("Rôle inconnu.")
    if utilisateur(login):
        raise ValueError("Cet utilisateur existe déjà.")
    a = db.ligne("SELECT * FROM annuaire WHERE login=?", (login,)) or {}
    db.executer("INSERT INTO utilisateurs (login, nom, email, service, role, actif, cree_le, cree_par) VALUES (?,?,?,?,?,1,?,?)",
                (login, (nom or "").strip() or a.get("nom"), a.get("email"), a.get("service"), role, db.maintenant(), par["login"]))
    journal.ecrire(par["login"], "administration", "Utilisateur ajouté", f"{login} · {_roles()[role]['libelle']}", par["ip"])
    return utilisateur(login)


def modifier(login: str, role: str | None, actif: bool | None, par: dict) -> dict:
    u = utilisateur(login)
    if not u:
        raise ValueError("Utilisateur inconnu.")
    roles = _roles()
    if role is not None and role not in roles:
        raise ValueError("Rôle inconnu.")
    if u["login"] == par["login"] and ((role and "admin.utilisateurs" not in roles[role]["permissions"]) or actif is False):
        raise ValueError("Vous ne pouvez pas retirer vos propres droits d'administration.")
    changements = []
    with db.connexion() as c:
        if role is not None and role != u["role"]:
            c.execute("UPDATE utilisateurs SET role=? WHERE login=?", (role, u["login"]))
            changements.append(f"rôle : {u['libelle_role']} → {roles[role]['libelle']}")
        if actif is not None and bool(actif) != bool(u["actif"]):
            c.execute("UPDATE utilisateurs SET actif=? WHERE login=?", (1 if actif else 0, u["login"]))
            if not actif:
                c.execute("DELETE FROM sessions WHERE login=?", (u["login"],))
            changements.append("réactivé" if actif else "désactivé")
        _verifier_admin_restant(c)
    if changements:
        journal.ecrire(par["login"], "administration", "Utilisateur modifié", f"{u['login']} · {', '.join(changements)}", par["ip"])
    return utilisateur(login)


def _verifier_admin_restant(c) -> None:
    admins = 0
    for r in c.execute("SELECT u.login, r.permissions FROM utilisateurs u JOIN roles r ON r.code=u.role WHERE u.actif=1"):
        admins += "admin.utilisateurs" in json.loads(r["permissions"])
    if admins == 0:
        raise ValueError("Il doit rester au moins un administrateur actif.")


def roles() -> list[dict]:
    nb = {r["role"]: r["n"] for r in db.lignes("SELECT role, COUNT(*) n FROM utilisateurs WHERE actif=1 GROUP BY role")}
    return [{**r, "nb_utilisateurs": nb.get(r["code"], 0)} for r in _roles().values()]


def enregistrer_role(code: str, libelle: str, description: str, permissions: list[str], par: dict) -> dict:
    code = re.sub(r"[^a-z0-9_]", "", (code or "").lower())[:32]
    if not code or not libelle.strip():
        raise ValueError("Code et libellé obligatoires.")
    inconnus = set(permissions) - set(CODES)
    if inconnus:
        raise ValueError(f"Droits inconnus : {', '.join(sorted(inconnus))}")
    existant = _roles().get(code)
    with db.connexion() as c:
        if existant:
            c.execute("UPDATE roles SET libelle=?, description=?, permissions=? WHERE code=?",
                      (libelle.strip(), description, json.dumps(permissions), code))
        else:
            c.execute("INSERT INTO roles VALUES (?,?,?,?,0)", (code, libelle.strip(), description, json.dumps(permissions)))
        _verifier_admin_restant(c)
    avant = set(existant["permissions"]) if existant else set()
    detail = f"{libelle} · +{len(set(permissions) - avant)} / -{len(avant - set(permissions))} droit(s)"
    journal.ecrire(par["login"], "administration", "Rôle modifié" if existant else "Rôle créé", detail, par["ip"])
    return next(r for r in roles() if r["code"] == code)


def supprimer_role(code: str, par: dict) -> None:
    r = _roles().get(code)
    if not r:
        raise ValueError("Rôle inconnu.")
    if r["systeme"]:
        raise ValueError("Les rôles fournis avec le cockpit ne peuvent pas être supprimés (modifiez leurs droits).")
    if db.ligne("SELECT 1 FROM utilisateurs WHERE role=?", (code,)):
        raise ValueError("Ce rôle est attribué à des utilisateurs : changez d'abord leur rôle.")
    db.executer("DELETE FROM roles WHERE code=?", (code,))
    journal.ecrire(par["login"], "administration", "Rôle supprimé", r["libelle"], par["ip"])


def chercher_annuaire(q: str) -> list[dict]:
    q = f"%{(q or '').strip().lower()}%"
    return db.lignes("SELECT a.*, (u.login IS NOT NULL) AS inscrit FROM annuaire a LEFT JOIN utilisateurs u ON u.login=a.login "
                     "WHERE lower(a.login) LIKE ? OR lower(a.nom) LIKE ? OR lower(COALESCE(a.service,'')) LIKE ? "
                     "ORDER BY a.nom LIMIT 20", (q, q, q))


def definir_preferences(login: str, prefs: dict) -> None:
    db.executer("UPDATE utilisateurs SET preferences=? WHERE login=?", (json.dumps(prefs)[:4000], login))


initialiser()
