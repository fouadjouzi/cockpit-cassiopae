"""Notifications : dans l'application (cloche) et par e-mail (Microsoft 365 LeaseCo, kit leaseco_smtp)."""
from __future__ import annotations

import json
import logging
import mimetypes
import smtplib
import ssl
import threading
from email.message import EmailMessage
from email.utils import formataddr, make_msgid
from pathlib import Path

from . import db
from .config import CFG

log = logging.getLogger("notifications")
NIVEAUX = ("info", "succes", "alerte", "erreur")


def notifier(niveau: str, titre: str, message: str = "", lien: str = "", permission: str = "") -> None:
    """Notification visible par toutes les personnes qui ont ce droit (ou par tous si vide)."""
    db.executer("INSERT INTO notifications (quand, niveau, titre, message, lien, permission) VALUES (?,?,?,?,?,?)",
                (db.maintenant(), niveau if niveau in NIVEAUX else "info", titre, message, lien, permission))


def pour(u: dict, limite: int = 30) -> list[dict]:
    res = []
    for n in db.lignes("SELECT * FROM notifications ORDER BY id DESC LIMIT 200"):
        if n["permission"] and n["permission"] not in u["permissions"]:
            continue
        n["lu"] = u["login"] in json.loads(n["lu_par"] or "[]")
        del n["lu_par"]
        res.append(n)
        if len(res) >= limite:
            break
    return res


def marquer_lu(u: dict, ids: list[int] | None = None) -> None:
    with db.connexion() as c:
        q = "SELECT id, lu_par FROM notifications" + (f" WHERE id IN ({','.join('?' * len(ids))})" if ids else "")
        for r in c.execute(q, ids or []).fetchall():
            lus = set(json.loads(r["lu_par"] or "[]")) | {u["login"]}
            c.execute("UPDATE notifications SET lu_par=? WHERE id=?", (json.dumps(sorted(lus)), r["id"]))


# --------------------------------------------------------------------------- e-mail
def messagerie_configuree() -> bool:
    m = CFG["messagerie"]
    return bool(m.get("actif") and m.get("serveur") and m.get("expediteur"))


def _envoyer(a: list[str], sujet: str, texte: str, html: str | None, pieces: list[str]) -> None:
    m = CFG["messagerie"]
    msg = EmailMessage()
    msg["From"] = formataddr((m.get("nom_expediteur") or CFG["app"]["nom"], m["expediteur"]))
    msg["To"] = ", ".join(a)
    msg["Subject"] = sujet
    msg["Message-ID"] = make_msgid(domain=m["expediteur"].split("@")[-1])
    msg.set_content(texte)
    if html:
        msg.add_alternative(html, subtype="html")
    for p in map(Path, pieces):
        typ = (mimetypes.guess_type(p.name)[0] or "application/octet-stream").split("/", 1)
        if p.suffix == ".xlsx":
            typ = ["application", "vnd.openxmlformats-officedocument.spreadsheetml.sheet"]
        msg.add_attachment(p.read_bytes(), maintype=typ[0], subtype=typ[1], filename=p.name)
    with smtplib.SMTP(m["serveur"], int(m.get("port", 25)), timeout=60) as s:
        if m.get("starttls"):
            s.starttls(context=ssl.create_default_context())
        if m.get("utilisateur"):
            s.login(m["utilisateur"], m.get("mot_de_passe", ""))
        s.send_message(msg)


def email(a: list[str], sujet: str, texte: str, html: str | None = None, pieces: list[str] = (), attendre: bool = False) -> bool:
    """Envoi en arrière-plan (n'interrompt jamais un traitement). Renvoie False si la messagerie n'est pas configurée."""
    a = [x.strip() for x in a if x and "@" in x]
    if not a or not messagerie_configuree():
        if a:
            log.info("E-mail non envoyé (messagerie non configurée) : %s → %s", sujet, a)
        return False

    def go():
        try:
            _envoyer(a, sujet, texte, html, list(pieces))
        except Exception as e:  # noqa: BLE001
            log.exception("Envoi d'e-mail impossible")
            notifier("erreur", "E-mail non envoyé", f"{sujet} : {e}", permission="admin.parametres")
    if attendre:
        go()
    else:
        threading.Thread(target=go, daemon=True).start()
    return True


def html_rapport(titre: str, statut: str, lignes: list[tuple[str, str]], lien: str = "", bandeau: str = "", intro: str = "") -> str:
    """Petit e-mail HTML sobre aux couleurs LeaseCo. bandeau : avertissement en tête (ex. test en recette)."""
    import html as _h
    entete = (f'<div style="background:#fff4d6;border:1px solid #f0c24b;color:#7a5200;border-radius:8px;padding:10px 14px;'
              f'margin-bottom:16px;font-size:13.5px;font-weight:600">{_h.escape(bandeau)}</div>') if bandeau else ""
    texte = f'<p style="font-size:14px;margin:0 0 14px">{_h.escape(intro)}</p>' if intro else ""
    couleur = {"succes": "#157347", "alerte": "#a15c00", "erreur": "#b42318"}.get(statut, "#015486")
    rows = "".join(f'<tr><td style="padding:6px 16px 6px 0;color:#5d6d80">{k}</td><td style="padding:6px 0;font-weight:600">{v}</td></tr>'
                   for k, v in lignes)
    bouton = (f'<p style="margin-top:20px"><a href="{lien}" style="background:#015486;color:#fff;padding:10px 18px;border-radius:8px;'
              f'text-decoration:none;font-weight:600">Ouvrir dans le cockpit</a></p>') if lien else ""
    return (f'<div style="font-family:Segoe UI,Arial,sans-serif;color:#0f1c2b;max-width:560px">{entete}'
            f'<div style="border-left:4px solid {couleur};padding:4px 0 4px 14px;margin-bottom:16px">'
            f'<div style="font-size:18px;font-weight:600">{titre}</div></div>'
            f'{texte}<table style="border-collapse:collapse;font-size:14px">{rows}</table>{bouton}'
            f'<p style="color:#8a98a8;font-size:12px;margin-top:24px">{CFG["app"]["nom"]} · LeaseCo</p></div>')
