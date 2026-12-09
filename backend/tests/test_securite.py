"""Connexion, droits, environnements, administration des utilisateurs et des rôles, journal."""
from conftest import client


def test_sans_connexion():
    c = client()
    assert c.get("/api/config").status_code == 200
    for url in ("/api/tableau-de-bord", "/api/operations", "/api/admin/utilisateurs", "/api/taches"):
        assert c.get(url).status_code == 401


def test_mot_de_passe_vide_ou_faux():
    c = client()
    assert c.post("/api/session", json={"identifiant": "admin", "mot_de_passe": ""}).status_code == 401
    r = c.post("/api/session", json={"identifiant": "admin", "mot_de_passe": "x"})
    assert r.status_code == 401 and "incorrect" in r.json()["detail"]


def test_blocage_apres_5_essais():
    c = client()
    for _ in range(5):
        c.post("/api/session", json={"identifiant": "lecture", "mot_de_passe": "faux"})
    r = c.post("/api/session", json={"identifiant": "lecture", "mot_de_passe": "demo"})
    assert r.status_code == 401 and "Trop de tentatives" in r.json()["detail"]


def test_identifiant_avec_domaine_et_inconnu():
    c = client()
    assert c.post("/api/session", json={"identifiant": "ENTREPRISE\\BackOffice", "mot_de_passe": "demo"}).json()["login"] == "backoffice"
    r = client().post("/api/session", json={"identifiant": "personne", "mot_de_passe": "demo"})
    assert r.status_code == 401 and "administrateur" in r.json()["detail"]


def test_droits_par_role(backoffice):
    assert backoffice.get("/api/operations?module=effets").status_code == 200
    assert backoffice.get("/api/facturation/meta").status_code == 403
    assert backoffice.get("/api/admin/journal").status_code == 403
    assert backoffice.post("/api/outils/caches").status_code == 403


def test_production_reservee():
    c = client("admin")
    c.post("/api/admin/utilisateurs", json={"identifiant": "test.recouvrement", "role": "consultation"})
    lecteur = client("test.recouvrement")
    assert lecteur.get("/api/tableau-de-bord").status_code == 200                       # recette
    lecteur.headers["X-Environnement"] = "production"
    assert lecteur.get("/api/tableau-de-bord").status_code == 403
    assert client("backoffice", env="production").get("/api/tableau-de-bord").status_code == 200


def test_utilisateurs_et_annuaire(admin):
    assert admin.get("/api/admin/annuaire", params={"q": "test compta"}).json()[0]["login"] == "test.compta"
    r = admin.post("/api/admin/utilisateurs", json={"identifiant": "test.compta", "role": "comptabilite"})
    assert r.status_code == 200 and r.json()["nom"] == "Test Comptabilité" and r.json()["service"] == "Comptabilité"
    assert admin.post("/api/admin/utilisateurs", json={"identifiant": "test.compta", "role": "comptabilite"}).status_code == 400
    assert admin.post("/api/admin/utilisateurs", json={"identifiant": "x)(cn=*", "role": "comptabilite"}).status_code == 400
    assert admin.patch("/api/admin/utilisateurs/admin", json={"actif": False}).status_code == 400   # pas soi-même
    ld = client("test.compta")
    assert ld.get("/api/session").status_code == 200
    admin.patch("/api/admin/utilisateurs/test.compta", json={"actif": False})
    assert ld.get("/api/session").status_code == 401                                         # déconnectée aussitôt


def test_roles_personnalises(admin):
    droits = [d["code"] for d in admin.get("/api/admin/droits").json()]
    assert "facturation.valider" in droits and "env.production" in droits
    r = admin.put("/api/admin/roles", json={"code": "recouvrement", "libelle": "Recouvrement", "permissions": ["rejets.voir", "rejets.executer"]})
    assert r.status_code == 200 and r.json()["permissions"] == ["rejets.voir", "rejets.executer"]
    assert admin.put("/api/admin/roles", json={"code": "x", "libelle": "X", "permissions": ["n.importe"]}).status_code == 400
    assert admin.delete("/api/admin/roles/admin").status_code == 400                         # rôle fourni
    assert admin.delete("/api/admin/roles/recouvrement").status_code == 200
    # retirer la gestion des utilisateurs au rôle admin laisserait le cockpit sans administrateur
    perms = [p for p in droits if p != "admin.utilisateurs"]
    assert admin.put("/api/admin/roles", json={"code": "admin", "libelle": "Administrateur", "permissions": perms}).status_code == 400


def test_journal_des_connexions(admin):
    j = admin.get("/api/admin/journal", params={"categorie": "connexion"}).json()
    assert any(x["action"] == "Connexion refusée" for x in j)
    assert any(x["action"] == "Connexion" and x["login"] == "admin" for x in j)


def test_parametres_sans_mot_de_passe(admin):
    texte = str(admin.get("/api/admin/parametres").json())
    assert "Environnement · Production" in texte and "mot_de_passe" not in texte
