"""Lecture de config.toml : application, annuaire, messagerie, sécurité et environnements (recette / production)."""
from __future__ import annotations

import copy
import os
import tomllib

RACINE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))          # …/backend
PROJET = os.path.dirname(RACINE)                                               # …/cockpit-cassiopae

# Commandes des batchs Cassiopae. {mdp} n'est jamais affiché ni journalisé (remplacé par ********).
COMMANDES_DEFAUT = {
    "effets": '{bin}\\batchrunproc.exe -coEFFET -z4 -d1_{csv} -cl1{log1} -cl{log} -cl2{log2} '
              '-ffCSV -u{compte} --db{base} --ow{schema}/{mdp} --us{compte} --V4',
    "rejets": '{bin}\\BatchImpPaymentFile.exe -s2; -e -r -f"{fichier}" -cl"{log}" -u{compte} --us{compte} '
              '--ow{schema}/{mdp} --db{base} --v4',
    "facturation": '{bin}\\batchfacturation.exe -e{date} -f{date} -jsPROD -n -p000000 -d999999 -c{tmp} -cl{log} '
                   '-x0 -y0 -z -s2 -r2 -tI -u{compte} --us{compte} --ow{schema}/{mdp} --db{base} --v4',
    "calcul_ir": "",          # commande du batch de calcul des IR (fin de mois), définie dans config.toml
    "caches": 'cmd.exe /c "echo 3| "{cache}""',
}

ENV_DEFAUT = {
    "libelle": "",
    "oracle": {"dsn": "", "utilisateur": "BATCH_USER", "mot_de_passe": "", "utilisateur_front": "FRONT_USER",
               "mot_de_passe_front": "",
               "utilisateur_effets": "", "mot_de_passe_effets": ""},
    "serveur_batch": {"execution": "distant", "hote": "", "utilisateur": "", "mot_de_passe": "",
                      "auth": "negotiate", "port": 5985, "ssl": False,
                      "bin": r"D:\Cassiopae\Tomcat\LeaseCo\apps\common\bin",
                      "dossier_effets": r"C:\Effets", "dossier_rejets": r"D:\BATCH_LEASECO\EFFET",
                      "dossier_facturation": r"D:\BATCH_LEASECO\OUTPUT\batch_IR",
                      "cache": r"D:\Cassiopae\Tomcat\LeaseCo\CleanCache\CleanCache.bat"},
    "cassiopae": {"compte_batch": "BATCHCPT", "schema": "BATCH_USER", "mot_de_passe_schema": "", "base": "SRV_ERP"},
}


def _fusion(base: dict, ajout: dict) -> dict:
    r = copy.deepcopy(base)
    for k, v in (ajout or {}).items():
        r[k] = _fusion(r[k], v) if isinstance(v, dict) and isinstance(r.get(k), dict) else v
    return r


def charger(chemin: str | None = None) -> dict:
    chemin = chemin or os.environ.get("COCKPIT_CONFIG") or os.path.join(PROJET, "config.toml")
    if not os.path.exists(chemin):
        chemin = os.path.join(PROJET, "config.example.toml")
    with open(chemin, "rb") as f:
        cfg = tomllib.load(f)
    cfg.setdefault("app", {})
    cfg["app"].setdefault("nom", "Cockpit Cassiopae")
    cfg["app"].setdefault("mode", "demo")
    cfg["app"].setdefault("dossier_donnees", "data")
    cfg.setdefault("annuaire", {"actif": False})
    cfg.setdefault("messagerie", {"actif": False})
    cfg.setdefault("securite", {})
    cfg["commandes"] = {**COMMANDES_DEFAUT, **cfg.get("commandes", {})}
    envs = cfg.get("environnements") or {"recette": {"libelle": "Recette"}, "production": {"libelle": "Production"}}
    cfg["environnements"] = {k: _fusion(ENV_DEFAUT, v) for k, v in envs.items()}
    for k, e in cfg["environnements"].items():
        e["code"] = k
        e["libelle"] = e.get("libelle") or k.capitalize()
    cfg.setdefault("outils", {})
    cfg["outils"].setdefault("mot_de_passe_provisoire", "uticode")   # "uticode" (= identifiant) ou "aleatoire"
    cfg.setdefault("impots", {})
    cfg["impots"].setdefault("cchsid_reference", "TFDCCHSID2868")
    cfg["impots"].setdefault("cchsid_date", "TFDCCHSID2867")
    cfg.setdefault("rejets", {})
    cfg.setdefault("facturation", {})
    cfg["facturation"].setdefault("acteur_gestion", 2)
    cfg["facturation"].setdefault("double_validation", True)
    cfg["chemin"] = chemin
    return cfg


CFG = charger()
DEMO = CFG["app"]["mode"] == "demo"
DONNEES = os.environ.get("COCKPIT_DONNEES") or os.path.join(PROJET, CFG["app"]["dossier_donnees"])
os.makedirs(DONNEES, exist_ok=True)


def env(code: str) -> dict:
    if code not in CFG["environnements"]:
        raise KeyError(code)
    return CFG["environnements"][code]
