"""Chaque module de bout en bout en démo : préparer -> valider -> exécuter -> vérifier -> rapport."""
import base64
import datetime as dt
import io

from conftest import attendre, client, donnee

import app.main as m
from app import operations, planificateur
from app.modules.facturation import service as facturation
from app.modules.outils import service as outils
from app.modules.rejets import service as rejets


def b64(octets: bytes) -> str:
    return base64.b64encode(octets).decode()


# --------------------------------------------------------------------------- effets
def test_effets_parcours_complet(backoffice):
    op = backoffice.post("/api/effets/preparer", json={"echeance": "2026-10-05"}).json()
    assert op["statut"] == "attente_validation" and op["resume"]["nb"] == 716
    assert round(op["resume"]["total"], 2) == 235263511.25
    lignes = backoffice.get(f"/api/operations/{op['id']}/donnees/lignes").json()
    assert len(lignes) == 716
    r = backoffice.post(f"/api/effets/{op['id']}/lancer", json={"exclus": [lignes[0]["_id"]]})
    assert r.status_code == 200, r.text
    fin = attendre(backoffice, op["id"])
    assert fin["statut"] == "termine", fin
    assert fin["resume"]["nb_integres"] == 715 and fin["resume"]["tbaid"] and fin["resume"]["verdict"] == "conforme"
    assert "********" in fin["resume"]["commande"]
    assert any(f.endswith(".xlsx") for f in fin["fichiers"])
    x = backoffice.get(f"/api/operations/{op['id']}/fichiers/{[f for f in fin['fichiers'] if f.endswith('.xlsx')][0]}")
    assert x.status_code == 200 and x.content[:2] == b"PK"
    # relancer une opération terminée est refusé
    assert backoffice.post(f"/api/effets/{op['id']}/lancer", json={"exclus": []}).status_code == 400


def test_effets_fichier_identique_au_mode_operatoire(backoffice):
    op = backoffice.post("/api/effets/preparer", json={"echeance": "2026-10-05"}).json()
    backoffice.post(f"/api/effets/{op['id']}/lancer", json={"exclus": [], "ecraser": True})
    fin = attendre(backoffice, op["id"])
    nom = fin["resume"]["fichier"]
    with open(operations.chemin_fichier(op["id"], nom), "rb") as f, open(donnee("reference_FICHIER_EFFET_05-10-2026.csv"), "rb") as g:
        assert f.read().replace(b"\r\n", b"\n").strip() == g.read().replace(b"\r\n", b"\n").strip()


def test_effets_tache_planifiee_et_garde_fous(admin):
    t = admin.patch("/api/taches/effets_auto", json={"env": "recette", "actif": True, "jours": [5, 15, 25, "fin"], "heure": "07:00"}).json()
    assert t["actif"] and t["prochaine"]
    assert admin.patch("/api/taches/effets_auto", json={"heure": "25:99"}).status_code == 400
    op_id = admin.post("/api/taches/effets_auto/lancer").json()["operation"]
    op1 = attendre(admin, op_id)
    assert op1["origine"] == "planifie" and op1["statut"] in ("termine", "termine_alerte")
    # 2e passage pour la même échéance : arrêt de sécurité, rien n'est écrit
    op2 = attendre(admin, admin.post("/api/taches/effets_auto/lancer").json()["operation"])
    assert op2["statut"] == "attente_validation" and "déjà intégrée" in op2["resume"]["message"]
    assert any(n["titre"].startswith(op2["titre"]) for n in admin.get("/api/notifications").json())


def test_une_seule_operation_a_la_fois_par_environnement(backoffice):
    a = backoffice.post("/api/effets/preparer", json={"echeance": "2026-10-15"}).json()
    b = backoffice.post("/api/effets/preparer", json={"echeance": "2026-10-25"}).json()
    import os
    os.environ["COCKPIT_DEMO_VITESSE"] = "0.05"
    try:
        assert backoffice.post(f"/api/effets/{a['id']}/lancer", json={"exclus": [], "ecraser": True}).status_code == 200
        r = backoffice.post(f"/api/effets/{b['id']}/lancer", json={"exclus": [], "ecraser": True})
        assert r.status_code == 409 and "en cours" in r.json()["detail"]
    finally:
        attendre(backoffice, a["id"])
        os.environ["COCKPIT_DEMO_VITESSE"] = "0"


# --------------------------------------------------------------------------- rejets
def test_conversion_identique_a_la_moulinette():
    with open(donnee("BQD.txt"), "rb") as f:
        c = rejets.convertir("BQD", f.read(), dt.date(2026, 10, 15))
    with open(donnee("FichierRejetBQD.txt"), "rb") as f:
        attendu = f.read().decode("cp1252")
    assert c["fichier"] == attendu
    assert c["nb"] == 9 and c["nb_erreurs"] == 0 and c["nb_alertes"] == 0


def test_detection_banque():
    assert rejets.detecter("BQD.txt") == "BQD"
    assert rejets.detecter("Rejet BQB 05-10.txt") == "BQB"
    assert rejets.detecter("BANQUE M.txt") == "BQM"
    assert rejets.detecter("inconnu.txt") is None


def test_lecture_du_log_ko():
    a = rejets.analyser_log("TRACE   Traitement OK 318444-150655-1-15-150655\n"
                            "TRACE   Traitement KO 728610-604000-1-18-604000 : Batch ImpPaymentFile: Montants différents\n"
                            "TRACE   Rejet Reglement : 7465466\n")
    assert a["nb_ok"] == 1 and a["nb_ko"] == 1
    assert a["ko"][0] == {"identifiant": "728610-604000-1-18-604000", "client": "728610", "contrat": "604000", "motif": "Montants différents"}


def test_rejets_parcours_complet(backoffice):
    with open(donnee("BQD.txt"), "rb") as f:
        fr = f.read()
    bnp = b'1500.00;"6300001";"25/10/2026";"15/10/2026";1;99;143109;1;16;35;"007"\r\nabc;"x"\r\n'
    r = backoffice.post("/api/rejets/preparer", json={"echeance": "2026-10-15", "fichiers": [
        {"nom": "BQD.txt", "contenu": b64(fr)}, {"nom": "rejets.txt", "contenu": b64(bnp), "banque": "BQA"}]})
    assert r.status_code == 200, r.text
    op = r.json()
    b = {x["code"]: x for x in op["resume"]["banques"]}
    assert b["BQD"]["nb_retenues"] == 9 and b["BQA"]["nb"] == 2 and b["BQA"]["nb_erreurs"] == 1
    assert backoffice.post(f"/api/rejets/{op['id']}/lancer", json={}).status_code == 200
    fin = attendre(backoffice, op["id"])
    assert fin["statut"] in ("termine", "termine_alerte")
    assert fin["resume"]["nb_ok"] + fin["resume"]["nb_ko"] == 10
    ko = backoffice.get(f"/api/operations/{op['id']}/donnees/ko").json()
    assert len(ko) == fin["resume"]["nb_ko"] and all(k["banque"] and k["motif"] for k in ko)


def test_rejets_banque_non_reconnue(backoffice):
    r = backoffice.post("/api/rejets/preparer", json={"echeance": "2026-10-15", "fichiers": [{"nom": "x.txt", "contenu": b64(b"1;2")}]})
    assert r.status_code == 400 and "non reconnue" in r.json()["detail"]


# --------------------------------------------------------------------------- impôts
def _excel(lignes):
    from openpyxl import Workbook
    wb = Workbook()
    ws = wb.active
    ws.append(["Code Contrat", "Référence Impot", "Date Impot", "Réf. Enregistrement impôt", "Date Enregistrement impôt"])
    for l in lignes:
        ws.append(l + ["=CONCATENATE(...)", "=CONCATENATE(...)"])
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def test_impots_parcours_complet(backoffice):
    x = _excel([[146587, "F019.N14/10041678261", dt.datetime(2026, 9, 17)],
                [145300, "F019.N14/1", dt.datetime(2026, 9, 17)],
                [146587, "F019.N14/2", dt.datetime(2026, 9, 17)],      # doublon
                [37 * 4000, "F019", dt.datetime(2026, 9, 17)],          # introuvable (démo)
                [11 * 13000, "F020", dt.datetime(2026, 9, 17)],         # déjà renseigné (démo)
                [146213, "", dt.datetime(2026, 9, 17)]])                # invalide
    op = backoffice.post("/api/impots/preparer", json={"nom": "Impot_script.xlsx", "contenu": b64(x)}).json()
    r = op["resume"]
    assert (r["a_integrer"], r["doublon"], r["introuvable"], r["deja_renseigne"], r["invalide"]) == (2, 1, 1, 1, 1)
    backoffice.post(f"/api/impots/{op['id']}/lancer")
    fin = attendre(backoffice, op["id"])
    assert fin["statut"] == "termine" and fin["resume"]["nb_ref_ecrites"] == 2


def test_impots_colonnes_absentes(backoffice):
    from openpyxl import Workbook
    wb = Workbook()
    wb.active.append(["A", "B"])
    buf = io.BytesIO()
    wb.save(buf)
    r = backoffice.post("/api/impots/preparer", json={"nom": "x.xlsx", "contenu": b64(buf.getvalue())})
    assert r.status_code == 400 and "Colonnes" in r.json()["detail"]


def test_impots_modele(backoffice):
    r = backoffice.get("/api/impots/modele.xlsx")
    assert r.status_code == 200 and r.content[:2] == b"PK"


# --------------------------------------------------------------------------- facturation
def test_filtres_metier():
    f = {"colonne": "DOSETAT", "operateur": "dans", "valeur": "RES, CLO"}
    assert facturation._applique(f, {"DOSETAT": "res"}) and not facturation._applique(f, {"DOSETAT": "EC"})
    assert facturation._applique({"colonne": "DOSPOOL", "operateur": "non_vide", "valeur": ""}, {"DOSPOOL": "P01"})
    assert facturation._applique({"colonne": "MT", "operateur": "sup", "valeur": "100,5"}, {"MT": 200})


def test_facturation_double_validation(admin, compta):
    filtres = [{"libelle": "Exclure les résiliés", "colonne": "DOSETAT", "operateur": "egal", "valeur": "RES", "actif": True}]
    assert admin.put("/api/facturation/filtres", json=filtres).status_code == 200
    op = admin.post("/api/facturation/preparer", json={"date_facturation": "2026-10-31"}).json()
    r = op["resume"]
    assert r["nb"] == 286 and 0 < r["nb_exclues_filtres"] < 286 and r["filtres"] == ["Exclure les résiliés"]
    # la personne qui a préparé ne peut pas valider
    refus = admin.post(f"/api/facturation/{op['id']}/valider", json={"exclus": []})
    assert refus.status_code == 400 and "Double validation" in refus.json()["detail"]
    assert compta.post(f"/api/facturation/{op['id']}/valider", json={"exclus": [0, 1]}).status_code == 200
    fin = attendre(compta, op["id"])
    assert fin["statut"] == "termine" and fin["resume"]["nb_factures"] == fin["resume"]["nb_retenues"] > 0
    assert compta.post(f"/api/facturation/{op['id']}/restaurer").json()["restaurees"] > 0
    assert compta.post(f"/api/facturation/{op['id']}/restaurer").status_code == 400          # une seule fois


def test_calcul_ir_planifie(admin):
    op = attendre(admin, admin.post("/api/taches/calcul_ir/lancer").json()["operation"])
    assert op["statut"] == "termine" and op["resume"]["nb"] == 286


# --------------------------------------------------------------------------- outils Cassiopae
def test_comptes_cassiopae(admin):
    assert admin.get("/api/outils/comptes", params={"q": "lina"}).json()[0]["UTICODE"] == "LINAB"
    op = admin.post("/api/outils/comptes", json={"nouveau": "TESTU", "modele": "LINAB", "nom": "Test", "prenom": "Utilisateur"}).json()
    assert op["statut"] == "termine"
    assert admin.post("/api/outils/comptes", json={"nouveau": "TESTU", "modele": "LINAB", "nom": "a", "prenom": "b"}).status_code == 400
    r = admin.post("/api/outils/comptes/TESTU/mot-de-passe").json()
    assert r["operation"]["statut"] == "termine" and r["mot_de_passe"] == "TESTU"          # usage LeaseCo : mot de passe provisoire = UTICODE
    assert admin.post("/api/outils/comptes/TESTU/desactiver").json()["statut"] == "termine"
    assert admin.post("/api/outils/comptes/TESTU/mot-de-passe").json()["operation"]["statut"] == "echec"   # inactif
    assert admin.post("/api/outils/comptes/TESTU/reactiver").json()["statut"] == "termine"


def test_agences(admin):
    assert len(admin.get("/api/outils/agences").json()) == 5
    assert admin.post("/api/outils/comptes/RAYANM/agences", json={"actid": 11, "profil": 1}).json()["statut"] == "termine"
    a = admin.get("/api/outils/comptes/RAYANM/agences").json()
    assert {x["ACTID"] for x in a} == {14, 11}
    assert admin.post("/api/outils/comptes/RAYANM/agences", json={"actid": 11, "profil": 1}).status_code == 400


def test_caches(admin):
    op = attendre(admin, admin.post("/api/outils/caches").json()["id"])
    assert op["statut"] == "termine"


def test_correspondance_des_responsables():
    u = outils._utilisateurs_actifs("recette")
    assert outils.correspondre("SAIDI Nadia", u)[0] == "NADIAS"
    assert outils.correspondre("Nadia SAIDI", u)[0] == "NADIAS"
    assert outils.correspondre("Mehdi HAMDI", u)[0] == "MEHDIH"          # homonymes départagés par le prénom
    assert outils.correspondre("HAMDI", u)[0] is None                       # ambigu
    assert outils.correspondre("Inconnu Total", u)[0] is None


def test_portefeuilles(admin):
    from openpyxl import Workbook
    wb = Workbook()
    ws = wb.active
    ws.append(["Client", "Contrat", "Agence", "Responsable portefeuille"])
    for row in [["A", 142447, "Alger", "MERAD Karim"], ["B", 142513, "Oran", "Nadia SAIDI"], ["C", 142515, "Alger", "HAMDI"],
                ["D", 29 * 5000, "Alger", "MERAD Karim"], ["E", 142600, "Alger", "Tarek LOUNIS"]]:
        ws.append(row)
    buf = io.BytesIO()
    wb.save(buf)
    op = admin.post("/api/outils/portefeuilles/preparer", json={"nom": "portefeuilles.xlsx", "contenu": b64(buf.getvalue())}).json()
    r = op["resume"]
    assert r["introuvable"] == 1 and r["sans_utilisateur"] == 1 and r["non_habilite"] == 1
    resp = {x["nom"]: x for x in admin.get(f"/api/outils/portefeuilles/{op['id']}/responsables").json()}
    assert {c["UTICODE"] for c in resp["HAMDI"]["candidats"]} == {"SAMIRH", "MEHDIH"}
    op = admin.post(f"/api/outils/portefeuilles/{op['id']}/correspondance", json={"nom": "HAMDI", "uticode": "SAMIRH"}).json()
    assert op["resume"]["sans_utilisateur"] == 0
    admin.post(f"/api/outils/portefeuilles/{op['id']}/lancer")
    fin = attendre(admin, op["id"])
    assert fin["statut"] == "termine" and fin["resume"]["n_maj"] + fin["resume"]["n_cre"] == fin["resume"]["a_faire"]


# --------------------------------------------------------------------------- commun
def test_tableau_de_bord_et_sante(admin):
    t = admin.get("/api/tableau-de-bord").json()
    assert set(t) >= {"kpis", "a_valider", "recentes", "prochaines", "tendance", "activite"} and len(t["activite"]) == 14
    s = admin.get("/api/sante").json()
    assert s["demo"] and s["environnements"]["recette"]["oracle"]["ok"] is None          # démo : jamais vert
    assert "detail" not in client("backoffice").get("/api/sante").json()["annuaire"]        # détail technique réservé


def test_annulation(backoffice):
    op = backoffice.post("/api/effets/preparer", json={"echeance": "2026-11-05"}).json()
    assert backoffice.post(f"/api/operations/{op['id']}/annuler", json={"motif": "test"}).json()["statut"] == "annule"
    assert backoffice.post(f"/api/effets/{op['id']}/lancer", json={"exclus": []}).status_code == 400


def test_planning_fin_de_mois():
    t = {"actif": True, "jours": ["fin"], "heure": "20:00", "derniere_execution": None}
    p = planificateur.prochaine(t, dt.datetime(2026, 2, 3, 10, 0))
    assert p == "2026-02-28T20:00"


def test_interface_servie():
    r = client().get("/une/page/quelconque")
    assert r.status_code in (200, 503)
    assert m.app is not None


def test_rejets_abc_colonnes_inversees():
    """BQB : « ; » final ignoré, colonnes 3 (échéance) et 4 (date de rejet) remises dans l'ordre des autres banques."""
    import datetime as dt
    from app.modules.rejets import service as rej
    with open(donnee("BQB_25-10-2026.txt"), "rb") as f:
        r = rej.convertir("BQB", f.read(), dt.date(2026, 10, 25))
    assert r["nb"] == 32 and r["nb_erreurs"] == 0 and r["nb_alertes"] == 0
    assert r["lignes"][0]["apres"] == "59430792;1013315;28/10/2026;25/10/2026;1;133015;101554;0;99;119;007"
    assert r["lignes"][24]["client"] == "000151"


def test_rejets_echeance_lue_dans_le_fichier(backoffice):
    """L'échéance n'est plus saisie : col. 4 en standard, col. 3 chez BQB (remise en ordre)."""
    from app.modules.rejets import service as rej
    lire = lambda n: open(donnee(n), "rb").read()
    assert rej.echeance_fichier("BQM", lire("BQM.txt")) == dt.date(2026, 11, 15)
    assert rej.echeance_fichier("BQB", lire("BQB_25-10-2026.txt")) == dt.date(2026, 10, 25)
    op = backoffice.post("/api/rejets/preparer", json={"fichiers": [
        {"nom": "BQM.txt", "contenu": base64.b64encode(lire("BQM.txt")).decode()},
        {"nom": "Fichier_Rejet_SOCIETE_LEASING_25-10-2026.txt", "banque": "BQB", "contenu": base64.b64encode(lire("BQB_25-10-2026.txt")).decode()}]}).json()
    assert op["statut"] == "attente_validation" and op["titre"] == "Rejets du 25/10/2026 et 15/11/2026"
    assert {b["code"]: b["echeance"] for b in op["resume"]["banques"]} == {"BQM": "2026-11-15", "BQB": "2026-10-25"}
    assert op["resume"]["nb_erreurs"] == 0 and op["resume"]["nb_alertes"] == 0


def test_rejets_format_bqb_reconnu(backoffice):
    from app.modules.rejets import service as rej
    lire = lambda n: open(donnee(n), "rb").read()
    assert rej.format_bqb(lire("BQB_25-10-2026.txt")) is True
    assert rej.format_bqb(lire("BQM.txt")) is False and rej.format_bqb(lire("BQD.txt")) is False
    b64 = lambda n: base64.b64encode(lire(n)).decode()
    # nom de fichier sans « BQB » : reconnu au contenu
    op = backoffice.post("/api/rejets/preparer", json={"fichiers": [{"nom": "Fichier_Rejet_SOCIETE_LEASING.txt", "contenu": b64("BQB_25-10-2026.txt")}]}).json()
    assert op["resume"]["banques"][0]["code"] == "BQB"
    # banque choisie incohérente avec le format : refusé
    r = backoffice.post("/api/rejets/preparer", json={"fichiers": [{"nom": "x.txt", "banque": "BQD", "contenu": b64("BQB_25-10-2026.txt")}]})
    assert r.status_code == 400 and "format des fichiers BQB" in r.json()["detail"]
    r = backoffice.post("/api/rejets/preparer", json={"fichiers": [{"nom": "x.txt", "banque": "BQB", "contenu": b64("BQM.txt")}]})
    assert r.status_code == 400


def test_effets_extraction_envoyee_par_email(backoffice, monkeypatch):
    from app import notifications
    envois = []
    monkeypatch.setattr(notifications, "email", lambda a, sujet, texte, html=None, pieces=(), attendre=False: envois.append((a, sujet, texte, html, list(pieces))) or True)
    assert backoffice.put("/api/effets/destinataires", json={"destinataires": ["pas-une-adresse"]}).status_code == 400
    assert backoffice.put("/api/effets/destinataires", json={"destinataires": ["Compta@entreprise.dz", "bo@entreprise.dz"]}).json()["destinataires"] == ["bo@entreprise.dz", "compta@entreprise.dz"]
    op = backoffice.post("/api/effets/preparer", json={"echeance": "2026-10-15"}).json()
    backoffice.post(f"/api/effets/{op['id']}/lancer", json={"exclus": [], "ecraser": True})
    fin = attendre(backoffice, op["id"])
    assert fin["statut"] in ("termine", "termine_alerte")
    assert any(f.startswith("Extraction_effets_15-10-2026") for f in fin["fichiers"])
    a, sujet, texte, html, pieces = next(e for e in reversed(envois) if fin["titre"] in e[1])   # ignore les envois d'autres tests
    assert a == ["bo@entreprise.dz", "compta@entreprise.dz"]
    assert sujet.startswith("[TEST · Recette]") and "TEST" in texte and "aucune donnée de production" in html
    assert "effets en convention" in texte and len(pieces) == 1 and "Extraction_effets_15-10-2026" in pieces[0]
    backoffice.put("/api/effets/destinataires", json={"destinataires": []})
