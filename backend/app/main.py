"""Cockpit Cassiopae — serveur web (FastAPI).

Lancement (depuis le dossier backend) :  python -m uvicorn app.main:app --host 0.0.0.0 --port 8080
"""
from __future__ import annotations

import base64
import binascii
import datetime as dt
import os
import re

from fastapi import Depends, FastAPI, HTTPException, Request, Response
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from . import journal, notifications, operations, planificateur, sante, securite
from .config import CFG, DEMO, RACINE
from .modules.effets import service as effets
from .modules.facturation import service as facturation
from .modules.impots import service as impots
from .modules.outils import service as outils
from .modules.rejets import service as rejets
from .securite import COOKIE, connecte, exiger

app = FastAPI(title=CFG["app"]["nom"], docs_url=None, redoc_url=None)
MAX_FICHIER = 25 * 1024 * 1024


@app.exception_handler(ValueError)
def _valeur(_r: Request, e: ValueError):
    return JSONResponse({"detail": str(e)}, status_code=400)


@app.exception_handler(FileExistsError)
def _existe(_r: Request, e: FileExistsError):
    return JSONResponse({"detail": str(e)}, status_code=409)


@app.exception_handler(RuntimeError)
def _runtime(_r: Request, e: RuntimeError):
    return JSONResponse({"detail": str(e)}, status_code=409)


def _b64(contenu: str) -> bytes:
    try:
        b = base64.b64decode(contenu.split(",", 1)[-1], validate=True)
    except (binascii.Error, ValueError):
        raise HTTPException(400, "Fichier illisible.")
    if len(b) > MAX_FICHIER:
        raise HTTPException(413, "Fichier trop volumineux (25 Mo maximum).")
    return b


def _date(s: str) -> dt.date:
    try:
        return dt.date.fromisoformat(s)
    except (TypeError, ValueError):
        raise HTTPException(400, "Date invalide.")


def _op_visible(op_id: str, u: dict) -> dict:
    op = operations.lire(op_id)
    if not op:
        raise HTTPException(404, "Opération introuvable.")
    if not _peut_voir(op["module"], u):
        raise HTTPException(403, "Votre rôle ne permet pas de consulter cette opération.")
    if op["env"] not in u["environnements"]:
        raise HTTPException(403, "Environnement non autorisé.")
    return op


def _peut_voir(module: str, u: dict) -> bool:
    p = u["permissions"]
    if module == "outils":
        return any(x.startswith("outils.") for x in p)
    return f"{module}.voir" in p


# --------------------------------------------------------------------------- application et session
@app.get("/api/config")
def config():
    return {"nom": CFG["app"]["nom"], "mode": CFG["app"]["mode"], "annuaire": bool(CFG["annuaire"].get("actif")),
            "domaine": CFG["annuaire"].get("domaine_netbios", "LeaseCo"),
            "environnements": [{"code": k, "libelle": v["libelle"]} for k, v in CFG["environnements"].items()]}


class Connexion(BaseModel):
    identifiant: str
    mot_de_passe: str


@app.post("/api/session")
def connexion(d: Connexion, request: Request, response: Response):
    try:
        jeton, u = securite.connecter(d.identifiant, d.mot_de_passe, securite.ip(request))
    except ValueError as e:
        raise HTTPException(401, str(e))
    response.set_cookie(COOKIE, jeton, httponly=True, samesite="strict", secure=bool(CFG["securite"].get("cookie_https")),
                        max_age=int(float(CFG["securite"].get("duree_session_heures", 8)) * 3600))
    return u


@app.get("/api/session")
def moi(u: dict = Depends(connecte)):
    return u


@app.delete("/api/session")
def deconnexion(request: Request, response: Response):
    securite.deconnecter(request.cookies.get(COOKIE), securite.ip(request))
    response.delete_cookie(COOKIE)
    return {"ok": True}


@app.put("/api/moi/preferences")
def preferences(prefs: dict, u: dict = Depends(connecte)):
    securite.definir_preferences(u["login"], prefs)
    return {"ok": True}


# --------------------------------------------------------------------------- tableau de bord, santé, notifications
@app.get("/api/tableau-de-bord")
def tableau_de_bord(u: dict = Depends(connecte)):
    env = u["env"]
    debut_mois = dt.date.today().replace(day=1).isoformat()
    ops = [o for o in operations.lister(env=env, limite=400) if _peut_voir(o["module"], u)]
    mois = [o for o in ops if o["cree_le"] >= debut_mois]
    eff = [o for o in mois if o["module"] == "effets" and o["statut"] in ("termine", "termine_alerte")]
    rej = [o for o in mois if o["module"] == "rejets" and o["statut"] in ("termine", "termine_alerte")]
    taches = [t for t in planificateur.lister() if t["actif"] and t["env"] == env] if "taches.voir" in u["permissions"] else []
    return {
        "kpis": {"operations_mois": len(mois), "echecs_mois": sum(o["statut"] == "echec" for o in mois),
                 "effets_montant": sum(o["resume"].get("total_integre") or 0 for o in eff),
                 "effets_nb": sum(o["resume"].get("nb_integres") or 0 for o in eff),
                 "rejets_ok": sum(o["resume"].get("nb_ok") or 0 for o in rej), "rejets_ko": sum(o["resume"].get("nb_ko") or 0 for o in rej),
                 "a_valider": sum(o["statut"] == "attente_validation" for o in ops)},
        "a_valider": [o for o in ops if o["statut"] == "attente_validation"][:8],
        "en_cours": [o for o in ops if o["statut"] == "en_cours"][:5],
        "recentes": ops[:10],
        "prochaines": sorted([t for t in taches if t["prochaine"]], key=lambda t: t["prochaine"])[:5],
        "tendance": effets.tendance(env) if "effets.voir" in u["permissions"] else [],
        "activite": _activite(ops),
    }


def _activite(ops: list[dict]) -> list[dict]:
    """Nombre d'opérations par jour sur 14 jours (mini-graphique)."""
    jours = [(dt.date.today() - dt.timedelta(days=i)).isoformat() for i in range(13, -1, -1)]
    return [{"jour": j, "nb": sum(o["cree_le"].startswith(j) for o in ops),
             "echecs": sum(o["cree_le"].startswith(j) and o["statut"] == "echec" for o in ops)} for j in jours]


@app.get("/api/sante")
def etat_connexions(forcer: bool = False, u: dict = Depends(connecte)):
    v = sante.verifier(forcer and "admin.parametres" in u["permissions"])
    if "admin.parametres" not in u["permissions"]:          # détail technique réservé
        v = {**v, "environnements": {e: {k: {"ok": x["ok"]} for k, x in d.items()} for e, d in v["environnements"].items()},
             "annuaire": {"ok": v["annuaire"]["ok"]}, "messagerie": {"ok": v["messagerie"]["ok"]}}
    return v


@app.get("/api/notifications")
def mes_notifications(u: dict = Depends(connecte)):
    return notifications.pour(u)


class Lu(BaseModel):
    ids: list[int] | None = None


@app.post("/api/notifications/lu")
def lu(d: Lu, u: dict = Depends(connecte)):
    notifications.marquer_lu(u, d.ids)
    return {"ok": True}


# --------------------------------------------------------------------------- opérations (commun)
@app.get("/api/operations")
def liste_operations(module: str = "", statut: str = "", limite: int = 200, u: dict = Depends(connecte)):
    if module and not _peut_voir(module, u):
        raise HTTPException(403, "Module non autorisé.")
    return [o for o in operations.lister(module, u["env"], statut, min(limite, 1000)) if _peut_voir(o["module"], u)]


@app.get("/api/operations/{op_id}")
def lire_operation(op_id: str, u: dict = Depends(connecte)):
    op = _op_visible(op_id, u)
    op["fichiers"] = sorted(f for f in os.listdir(operations.dossier(op_id)) if f.endswith((".xlsx", ".csv", ".txt")))
    op["occupe"] = operations.occupation(op["env"])
    return op


@app.get("/api/operations/{op_id}/donnees/{nom}")
def donnees(op_id: str, nom: str, u: dict = Depends(connecte)):
    _op_visible(op_id, u)
    if not re.fullmatch(r"[A-Za-z0-9_]{1,40}", nom):
        raise HTTPException(400, "Nom invalide.")
    return operations.charger(op_id, nom, None)


@app.get("/api/operations/{op_id}/fichiers/{nom}")
def fichier(op_id: str, nom: str, request: Request, u: dict = Depends(connecte)):
    op = _op_visible(op_id, u)
    if not re.fullmatch(r"[A-Za-z0-9_.\-]{1,120}", nom) or not nom.endswith((".xlsx", ".csv", ".txt")):
        raise HTTPException(400, "Nom invalide.")
    chemin = operations.chemin_fichier(op_id, nom)
    if not os.path.isfile(chemin):
        raise HTTPException(404, "Fichier introuvable.")
    journal.ecrire(u["login"], op["module"], "Téléchargement", f"{nom} · {op['titre']}", u["ip"], op["env"], op_id)
    return FileResponse(chemin, filename=nom)


class Motif(BaseModel):
    motif: str = ""


@app.post("/api/operations/{op_id}/annuler")
def annuler(op_id: str, d: Motif, u: dict = Depends(connecte)):
    op = _op_visible(op_id, u)
    droit = {"effets": "effets.executer", "rejets": "rejets.executer", "impots": "impots.executer", "facturation": "facturation.preparer"}
    if op["module"] in droit and droit[op["module"]] not in u["permissions"] and op["cree_par"] != u["login"]:
        raise HTTPException(403, "Votre rôle ne permet pas cette action.")
    return operations.annuler(op_id, u, d.motif)


# --------------------------------------------------------------------------- effets
class PrepEffets(BaseModel):
    echeance: str


class LancerEffets(BaseModel):
    exclus: list[int] = []
    ecraser: bool = False


class ListeEmails(BaseModel):
    destinataires: list[str]


@app.get("/api/effets/destinataires")
def effets_destinataires(u: dict = Depends(exiger("effets.voir"))):
    return {"destinataires": effets.destinataires()}


@app.put("/api/effets/destinataires")
def effets_definir_destinataires(d: ListeEmails, u: dict = Depends(exiger("effets.executer"))):
    return {"destinataires": effets.definir_destinataires(d.destinataires, u)}


@app.post("/api/effets/preparer")
def effets_preparer(d: PrepEffets, u: dict = Depends(exiger("effets.executer"))):
    try:
        return effets.preparer(u["env"], _date(d.echeance), u)
    except ValueError:
        raise
    except Exception as e:  # noqa: BLE001
        raise HTTPException(502, f"Extraction impossible : {e}")


@app.post("/api/effets/{op_id}/lancer")
def effets_lancer(op_id: str, d: LancerEffets, u: dict = Depends(exiger("effets.executer"))):
    _op_visible(op_id, u)
    return effets.lancer(op_id, d.exclus, d.ecraser, u)


# --------------------------------------------------------------------------- rejets
class FichierB64(BaseModel):
    nom: str
    contenu: str
    banque: str | None = None


class PrepRejets(BaseModel):
    echeance: str | None = None          # facultatif : lue dans chaque fichier
    fichiers: list[FichierB64]


class Ecraser(BaseModel):
    ecraser: bool = False


@app.get("/api/rejets/banques")
def rejets_banques(u: dict = Depends(exiger("rejets.voir"))):
    return [{"code": k, **v} for k, v in rejets.profils().items()]


@app.post("/api/rejets/preparer")
def rejets_preparer(d: PrepRejets, u: dict = Depends(exiger("rejets.executer"))):
    return rejets.preparer(u["env"], _date(d.echeance) if d.echeance else None, [(f.nom, _b64(f.contenu), f.banque) for f in d.fichiers], u)


@app.post("/api/rejets/{op_id}/lancer")
def rejets_lancer(op_id: str, d: Ecraser, u: dict = Depends(exiger("rejets.executer"))):
    _op_visible(op_id, u)
    return rejets.lancer(op_id, d.ecraser, u)


# --------------------------------------------------------------------------- impôts
class FichierSimple(BaseModel):
    nom: str
    contenu: str


@app.get("/api/impots/modele.xlsx")
def impots_modele(u: dict = Depends(exiger("impots.voir"))):
    return Response(impots.modele(), media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    headers={"Content-Disposition": 'attachment; filename="Modele_impots.xlsx"'})


@app.post("/api/impots/preparer")
def impots_preparer(d: FichierSimple, u: dict = Depends(exiger("impots.executer"))):
    return impots.preparer(u["env"], d.nom, _b64(d.contenu), u)


@app.post("/api/impots/{op_id}/lancer")
def impots_lancer(op_id: str, u: dict = Depends(exiger("impots.executer"))):
    _op_visible(op_id, u)
    return impots.lancer(op_id, u)


# --------------------------------------------------------------------------- facturation
class PrepFacturation(BaseModel):
    date_facturation: str


class ValFacturation(BaseModel):
    exclus: list[int] = []


@app.get("/api/facturation/meta")
def facturation_meta(u: dict = Depends(exiger("facturation.voir"))):
    return {"operateurs": facturation.OPERATEURS, "double_validation": bool(CFG["facturation"].get("double_validation", True)),
            "filtres": facturation.filtres()}


@app.put("/api/facturation/filtres")
def facturation_filtres(liste: list[dict], u: dict = Depends(exiger("facturation.regler"))):
    return facturation.enregistrer_filtres(liste, u)


@app.post("/api/facturation/preparer")
def facturation_preparer(d: PrepFacturation, u: dict = Depends(exiger("facturation.preparer"))):
    try:
        return facturation.preparer(u["env"], _date(d.date_facturation), u)
    except ValueError:
        raise
    except Exception as e:  # noqa: BLE001
        raise HTTPException(502, f"Extraction impossible : {e}")


@app.post("/api/facturation/{op_id}/valider")
def facturation_valider(op_id: str, d: ValFacturation, u: dict = Depends(exiger("facturation.valider"))):
    _op_visible(op_id, u)
    return facturation.valider_et_lancer(op_id, d.exclus, u)


@app.post("/api/facturation/{op_id}/restaurer")
def facturation_restaurer(op_id: str, u: dict = Depends(exiger("facturation.valider"))):
    _op_visible(op_id, u)
    return {"restaurees": facturation.restaurer_differees(op_id, u)}


# --------------------------------------------------------------------------- outils Cassiopae
class NouveauCompte(BaseModel):
    nouveau: str
    modele: str
    nom: str
    prenom: str


class Agence(BaseModel):
    actid: int
    profil: int = 0


class PrepPortefeuilles(BaseModel):
    nom: str
    contenu: str
    date_effet: str | None = None


class Correspondance(BaseModel):
    nom: str
    uticode: str | None = None


@app.get("/api/outils/comptes")
def outils_comptes(q: str = "", u: dict = Depends(exiger("outils.comptes"))):
    return outils.chercher_comptes(u["env"], q)


@app.post("/api/outils/comptes")
def outils_creer(d: NouveauCompte, u: dict = Depends(exiger("outils.comptes"))):
    return outils.creer_compte(u["env"], d.nouveau, d.modele, d.nom, d.prenom, u)


@app.post("/api/outils/comptes/{code}/desactiver")
def outils_desactiver(code: str, u: dict = Depends(exiger("outils.comptes"))):
    return outils.desactiver_compte(u["env"], code, u)


@app.post("/api/outils/comptes/{code}/reactiver")
def outils_reactiver(code: str, u: dict = Depends(exiger("outils.comptes"))):
    return outils.desactiver_compte(u["env"], code, u, reactiver=True)


@app.post("/api/outils/comptes/{code}/mot-de-passe")
def outils_mdp(code: str, u: dict = Depends(exiger("outils.comptes"))):
    return outils.reinitialiser_mot_de_passe(u["env"], code, u)


@app.get("/api/outils/agences")
def outils_agences(u: dict = Depends(exiger("outils.comptes"))):
    return outils.agences(u["env"])


@app.get("/api/outils/comptes/{code}/agences")
def outils_agences_compte(code: str, u: dict = Depends(exiger("outils.comptes"))):
    return outils.agences_compte(u["env"], code)


@app.post("/api/outils/comptes/{code}/agences")
def outils_affecter(code: str, d: Agence, u: dict = Depends(exiger("outils.comptes"))):
    return outils.affecter_agence(u["env"], code, d.actid, d.profil, u)


@app.post("/api/outils/caches")
def outils_caches(u: dict = Depends(exiger("outils.caches"))):
    return outils.vider_caches(u["env"], u)


@app.post("/api/outils/portefeuilles/preparer")
def portefeuilles_preparer(d: PrepPortefeuilles, u: dict = Depends(exiger("outils.portefeuilles"))):
    return outils.preparer_portefeuilles(u["env"], d.nom, _b64(d.contenu), _date(d.date_effet) if d.date_effet else dt.date.today(), u)


@app.get("/api/outils/portefeuilles/{op_id}/responsables")
def portefeuilles_responsables(op_id: str, u: dict = Depends(exiger("outils.portefeuilles"))):
    op = _op_visible(op_id, u)
    return outils.candidats(op["env"], op_id)


@app.post("/api/outils/portefeuilles/{op_id}/correspondance")
def portefeuilles_corriger(op_id: str, d: Correspondance, u: dict = Depends(exiger("outils.portefeuilles"))):
    _op_visible(op_id, u)
    return outils.corriger(op_id, d.nom, d.uticode, u)


@app.post("/api/outils/portefeuilles/{op_id}/lancer")
def portefeuilles_lancer(op_id: str, u: dict = Depends(exiger("outils.portefeuilles"))):
    _op_visible(op_id, u)
    return outils.lancer_portefeuilles(op_id, u)


# --------------------------------------------------------------------------- tâches planifiées
@app.get("/api/taches")
def taches(u: dict = Depends(exiger("taches.voir"))):
    return planificateur.lister()


@app.patch("/api/taches/{code}")
def tache_modifier(code: str, valeurs: dict, u: dict = Depends(exiger("taches.gerer"))):
    if valeurs.get("env") == "production" and "env.production" not in u["permissions"]:
        raise HTTPException(403, "Vous n'avez pas accès à la production.")
    return planificateur.modifier(code, valeurs, u)


@app.post("/api/taches/{code}/lancer")
def tache_lancer(code: str, u: dict = Depends(exiger("taches.gerer"))):
    return {"operation": planificateur.executer(code, u, u["env"])}


# --------------------------------------------------------------------------- administration
class NouvelUtilisateur(BaseModel):
    identifiant: str
    role: str
    nom: str | None = None


class ModifUtilisateur(BaseModel):
    role: str | None = None
    actif: bool | None = None


class Role(BaseModel):
    code: str
    libelle: str
    description: str = ""
    permissions: list[str]


@app.get("/api/admin/utilisateurs")
def admin_utilisateurs(u: dict = Depends(exiger("admin.utilisateurs"))):
    return securite.lister()


@app.post("/api/admin/utilisateurs")
def admin_ajouter(d: NouvelUtilisateur, u: dict = Depends(exiger("admin.utilisateurs"))):
    return securite.ajouter(d.identifiant, d.role, d.nom, u)


@app.patch("/api/admin/utilisateurs/{login}")
def admin_modifier(login: str, d: ModifUtilisateur, u: dict = Depends(exiger("admin.utilisateurs"))):
    return securite.modifier(login, d.role, d.actif, u)


@app.get("/api/admin/annuaire")
def admin_annuaire(q: str = "", u: dict = Depends(exiger("admin.utilisateurs"))):
    return securite.chercher_annuaire(q)


@app.get("/api/admin/droits")
def admin_droits(u: dict = Depends(exiger("admin.utilisateurs"))):
    return [{"code": c, "module": m, "libelle": l} for c, m, l in securite.DROITS]


@app.get("/api/admin/roles")
def admin_roles(u: dict = Depends(exiger("admin.utilisateurs"))):
    return securite.roles()


@app.put("/api/admin/roles")
def admin_role(d: Role, u: dict = Depends(exiger("admin.utilisateurs"))):
    return securite.enregistrer_role(d.code, d.libelle, d.description, d.permissions, u)


@app.delete("/api/admin/roles/{code}")
def admin_role_supprimer(code: str, u: dict = Depends(exiger("admin.utilisateurs"))):
    securite.supprimer_role(code, u)
    return {"ok": True}


@app.get("/api/admin/journal")
def admin_journal(login: str = "", categorie: str = "", depuis: str = "", env: str = "", limite: int = 2000,
                  u: dict = Depends(exiger("admin.journal"))):
    return journal.lire(login, categorie, depuis, env, limite)


@app.get("/api/admin/parametres")
def admin_parametres(u: dict = Depends(exiger("admin.parametres"))):
    """Réglages sans aucun mot de passe. Ils se modifient dans config.toml (puis redémarrage)."""
    def env_resume(e):
        o, s, c = e["oracle"], e["serveur_batch"], e["cassiopae"]
        return [("Base Oracle", o["dsn"] or "—"), ("Compte de lecture/écriture", o["utilisateur"]), ("Schéma front", o["utilisateur_front"]),
                ("Lancement des batchs", {"distant": "à distance (WinRM)", "local": "sur ce serveur"}.get(s["execution"], s["execution"])),
                ("Serveur batch", s["hote"] or "—"), ("Compte Windows", s["utilisateur"] or "—"), ("Dossier des programmes", s["bin"]),
                ("Dossier des effets", s["dossier_effets"]), ("Dossier des rejets", s["dossier_rejets"]),
                ("Dossier facturation", s["dossier_facturation"]), ("Compte batch Cassiopae", c["compte_batch"]),
                ("Mot de passe du schéma", "renseigné" if c["mot_de_passe_schema"] else "MANQUANT")]
    a, m = CFG["annuaire"], CFG["messagerie"]
    return {
        "Application": [("Nom", CFG["app"]["nom"]), ("Mode", "Démonstration (aucune écriture réelle)" if DEMO else "Réel"),
                        ("Fichier de configuration", CFG["chemin"]), ("Adresse", CFG["app"].get("url") or "—")],
        **{f"Environnement · {e['libelle']}": env_resume(e) for e in CFG["environnements"].values()},
        "Annuaire Windows (LDAP)": [("Activé", "oui" if a.get("actif") else "non"), ("Serveur", a.get("serveur") or "—"),
                                    ("Domaine", a.get("domaine") or "—"), ("Base de recherche", a.get("base") or "—")],
        "Messagerie": [("Activée", "oui" if m.get("actif") else "non"), ("Serveur", f"{m.get('serveur') or '—'}:{m.get('port', 25)}"),
                       ("Expéditeur", m.get("expediteur") or "—")],
        "Sécurité": [("Durée d'une session", f"{CFG['securite'].get('duree_session_heures', 8)} h"),
                     ("Blocage", f"{securite.MAX_ECHECS} essais en {securite.FENETRE_MIN} min"),
                     ("Double validation facturation", "oui" if CFG["facturation"].get("double_validation", True) else "non")],
    }


# --------------------------------------------------------------------------- tâches enregistrées et démarrage
planificateur.enregistrer("effets_auto", "effets", "Intégration des effets",
                          "Le jour de l'échéance : extraction, contrôles, garde-fous, intégration, vérification et rapport.",
                          effets.auto, [5, 15, 25], "07:00", "production", {"si_anomalie": "arreter", "ecart_max_pct": 30})
planificateur.enregistrer("calcul_ir", "facturation", "Calcul des IR",
                          "Dernier jour du mois : batch de calcul des IR, puis comptage des factures à facturer.",
                          facturation.calcul, ["fin"], "20:00", "production")
if not os.environ.get("COCKPIT_SANS_PLANIFICATEUR"):
    planificateur.demarrer()

# --------------------------------------------------------------------------- interface (application React compilée)
WEB = os.environ.get("COCKPIT_WEB") or os.path.join(RACINE, "web")
if os.path.isdir(os.path.join(WEB, "assets")):
    app.mount("/assets", StaticFiles(directory=os.path.join(WEB, "assets")), name="assets")


@app.get("/{chemin:path}", include_in_schema=False)
def interface(chemin: str):
    if chemin.startswith("api/"):
        raise HTTPException(404, "Adresse inconnue.")
    f = os.path.join(WEB, chemin)
    if chemin and os.path.isfile(f) and os.path.realpath(f).startswith(os.path.realpath(WEB)):
        return FileResponse(f)
    index = os.path.join(WEB, "index.html")
    if not os.path.isfile(index):
        return JSONResponse({"detail": "Interface non compilée (cd frontend && npm run build)."}, status_code=503)
    return FileResponse(index, headers={"Cache-Control": "no-cache"})


