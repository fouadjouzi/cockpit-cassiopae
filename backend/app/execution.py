"""Exécution des batchs Cassiopae sur le serveur batch, sans rien y installer.

- « distant » : PowerShell distant (WinRM, port 5985) depuis le serveur du cockpit ;
- « local »   : le cockpit tourne sur le serveur batch lui-même ;
- démo        : traitement simulé (aucune écriture).

Le batch est lancé par Win32_Process.Create (il survit à la fermeture de la connexion WinRM),
puis son log est relu toutes les 3 secondes jusqu'à la fin du processus.
"""
from __future__ import annotations

import glob
import json
import ntpath
import os
import random
import subprocess
import tempfile
import time
from typing import Callable

from .config import CFG, DEMO
from .config import env as config_env


def _q(s: str) -> str:
    """Littéral PowerShell entre apostrophes (les apostrophes sont doublées)."""
    return "'" + str(s).replace("'", "''") + "'"


def commande(nom: str, env: str, **valeurs) -> tuple[str, str]:
    """(ligne réelle, ligne affichée) à partir du modèle de config.toml [commandes]. Le mot de passe est masqué à l'affichage."""
    e = config_env(env)
    modele = CFG["commandes"].get(nom) or ""
    if not modele and DEMO:
        return f"{nom} (simulation)", f"{nom} (simulation)"
    if not modele:
        raise RuntimeError(f"Commande « {nom} » non renseignée dans config.toml [commandes].")
    commun = {"bin": e["serveur_batch"]["bin"], "cache": e["serveur_batch"]["cache"],
              "compte": e["cassiopae"]["compte_batch"], "schema": e["cassiopae"]["schema"], "base": e["cassiopae"]["base"]}
    reelle = modele.format(**commun, **valeurs, mdp=e["cassiopae"]["mot_de_passe_schema"])
    affichee = modele.format(**commun, **valeurs, mdp="********")
    return reelle, affichee


# --------------------------------------------------------------------------- connexion WinRM
class ClientWinRM:
    def __init__(self, env: str):
        from pypsrp.client import Client

        s = config_env(env)["serveur_batch"]
        if not s.get("hote"):
            raise RuntimeError(f"Serveur batch non configuré pour l'environnement « {env} ».")
        ssl = bool(s.get("ssl"))
        self.c = Client(s["hote"], username=s["utilisateur"], password=s["mot_de_passe"], ssl=ssl,
                        port=int(s.get("port") or (5986 if ssl else 5985)), auth=s.get("auth", "negotiate"),
                        cert_validation=bool(s.get("verifier_certificat", True)), connection_timeout=30)

    def ps(self, script: str) -> str:
        sortie, flux, erreurs = self.c.execute_ps(script)
        if erreurs:
            raise RuntimeError("; ".join(str(e) for e in flux.error) or "erreur PowerShell sur le serveur batch")
        return sortie

    def ecrire(self, octets: bytes, chemin: str) -> None:
        with tempfile.NamedTemporaryFile(delete=False) as f:
            f.write(octets)
        try:
            self.c.copy(f.name, chemin)
        finally:
            os.unlink(f.name)


def tester(env: str) -> str:
    if DEMO:
        return "simulation"
    s = config_env(env)["serveur_batch"]
    if s.get("execution") == "local":
        return "local"
    return ClientWinRM(env).ps("hostname").strip()


# --------------------------------------------------------------------------- lancement générique
def executer(env: str, nom: str, valeurs: dict, fichiers: dict[str, bytes], log: str | None,
             suivi: Callable[[str], None] | None = None, existe_deja: list[str] | None = None,
             ecraser: bool = False, max_s: int = 3 * 3600, demo: Callable[[Callable[[str], None]], str] | None = None) -> dict:
    """Dépose les fichiers, lance le batch « nom » et suit son log. Bloquant (à appeler dans un traitement de fond).

    existe_deja : chemins dont la présence interdit le lancement (garde-fou « déjà intégré ») sauf si ecraser.
    Renvoie {log, commande, duree_s}.
    """
    suivi = suivi or (lambda _t: None)
    reelle, affichee = commande(nom, env, **valeurs)
    debut = time.time()
    if DEMO:
        texte = demo(suivi) if demo else _demo_generique(suivi)
        return {"log": texte, "commande": affichee, "duree_s": round(time.time() - debut, 1)}
    mode = config_env(env)["serveur_batch"].get("execution", "distant")
    texte = (_local if mode == "local" else _distant)(env, reelle, fichiers, log, suivi, existe_deja or [], ecraser, max_s)
    return {"log": texte, "commande": affichee, "duree_s": round(time.time() - debut, 1)}


def _accents(t: str) -> str:
    """Corrige un log UTF-8 lu comme ANSI (« dÃ©lai » → « délai »)."""
    if "Ã" not in t:
        return t
    try:
        return t.encode("cp1252").decode("utf-8")
    except UnicodeError:
        return t


def _distant(env, ligne, fichiers, log, suivi, existe_deja, ecraser, max_s) -> str:
    c = ClientWinRM(env)
    for chemin in existe_deja:
        if not ecraser and c.ps(f"Test-Path -LiteralPath {_q(chemin)}").strip().lower() == "true":
            raise FileExistsError(f"{chemin} existe déjà sur le serveur batch : ce traitement a peut-être déjà été fait.")
    for chemin, octets in fichiers.items():
        c.ps(f"New-Item -ItemType Directory -Force -Path {_q(ntpath.dirname(chemin))} | Out-Null")
        c.ecrire(octets, chemin)
    if log:
        c.ps(f"New-Item -ItemType Directory -Force -Path {_q(ntpath.dirname(log))} | Out-Null")
    exe = ligne.split(" ")[0].strip('"')
    info = json.loads(c.ps(
        "$ErrorActionPreference='Stop'\n"
        f"$r = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments "
        f"@{{CommandLine={_q(ligne)}; CurrentDirectory={_q(ntpath.dirname(exe) or 'C:\\')}}}\n"
        "if ($r.ReturnValue -ne 0) { throw \"Lancement impossible (Win32_Process code $($r.ReturnValue))\" }\n"
        "@{pid=$r.ProcessId; debut=(Get-Date).Ticks} | ConvertTo-Json -Compress"))
    dossier, motif = (ntpath.dirname(log), ntpath.basename(log)) if log else ("C:\\", "__aucun_log__")
    texte, pannes, t0 = "", 0, time.time()
    while time.time() - t0 < max_s:
        time.sleep(3)
        try:
            r = json.loads(c.ps(
                f"$debut = [DateTime]::new({int(info['debut'])})\n"
                f"$vivant = [bool](Get-Process -Id {int(info['pid'])} -ErrorAction SilentlyContinue)\n"
                f"$f = Get-ChildItem -Path {_q(dossier)} -Filter {_q(motif)} -ErrorAction SilentlyContinue | "
                "Where-Object { $_.LastWriteTime -ge $debut.AddSeconds(-2) } | Sort-Object LastWriteTime -Descending | Select-Object -First 1\n"
                "$log = ''; if ($f) { $c = Get-Content -LiteralPath $f.FullName -Raw -Encoding Default; if ($c) { $log = $c.ToString() } }\n"
                "if ($log.Length -gt 600000) { $log = $log.Substring($log.Length - 600000) }\n"
                "@{vivant=$vivant; log=$log} | ConvertTo-Json -Compress"))
            pannes = 0
        except Exception as e:  # noqa: BLE001
            pannes += 1
            if pannes >= 5:
                raise RuntimeError(f"Liaison perdue avec le serveur batch : {e}")
            continue
        log_lu = r.get("log")
        if isinstance(log_lu, dict):        # PowerShell peut sérialiser une chaîne avec ses propriétés (value, PSPath…)
            log_lu = log_lu.get("value") or ""
        if log_lu:
            texte = _accents(str(log_lu))
            suivi(texte)
        if not r.get("vivant"):
            if not texte and log:
                raise RuntimeError("Le batch s'est arrêté sans écrire de log : vérifiez le chemin du programme et les droits du compte.")
            return texte or "Traitement terminé."
    raise RuntimeError("Le batch dépasse la durée maximale : arrêt du suivi (il peut encore tourner sur le serveur).")


def _local(env, ligne, fichiers, log, suivi, existe_deja, ecraser, max_s) -> str:
    for chemin in existe_deja:
        if not ecraser and os.path.exists(chemin):
            raise FileExistsError(f"{chemin} existe déjà : ce traitement a peut-être déjà été fait.")
    for chemin, octets in fichiers.items():
        os.makedirs(os.path.dirname(chemin), exist_ok=True)
        with open(chemin, "wb") as f:
            f.write(octets)
    if log:
        os.makedirs(os.path.dirname(log), exist_ok=True)
    debut = time.time()
    p = subprocess.Popen(ligne, cwd=os.path.dirname(ligne.split(" ")[0].strip('"')) or None,
                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    texte = ""
    while time.time() - debut < max_s:
        time.sleep(3)
        cands = [f for f in glob.glob(log) if os.path.getmtime(f) >= debut - 2] if log else []
        if cands:
            with open(max(cands, key=os.path.getmtime), encoding="cp1252", errors="replace") as f:
                texte = f.read()[-600000:]
            suivi(texte)
        if p.poll() is not None:
            if not texte and log:
                raise RuntimeError("Le batch s'est arrêté sans écrire de log.")
            return texte or "Traitement terminé."
    raise RuntimeError("Le batch dépasse la durée maximale.")


# --------------------------------------------------------------------------- démo
def horodatage() -> str:
    t = time.time()
    return time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(t)) + f".{int((t % 1) * 1e6):06d}"


def simuler(lignes: list[tuple[float, str]], suivi: Callable[[str], None]) -> str:
    """Écrit les lignes de log une à une (pause, texte), comme le ferait le vrai batch."""
    texte = ""
    for pause, l in lignes:
        time.sleep(pause * float(os.environ.get("COCKPIT_DEMO_VITESSE", "1")))
        texte += f"{{000000}} {horodatage()} {l}\n"
        suivi(texte)
    return texte


def _demo_generique(suivi) -> str:
    return simuler([(0.4, "CBatch       TRACE   Procedure launcher 4.5.3-4.6.rev-84724"),
                    (0.6, "Thot::Db     TRACE   Connection Success"),
                    (1.0, "CBatch       TRACE   OK ReturnCode 0"),
                    (0.2, f"BatchName    TRACE   Duree totale du traitement :0 h 0 m {random.randint(2, 9)}s")], suivi)
