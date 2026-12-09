"""Active Directory LeaseCo (LDAP). Repris du kit LeaseCo validé (leaseco_ldap.py) :
- ldaps://serveur : connexion chiffrée par certificat (SIMPLE) ;
- ldap://serveur  : authentification Windows NTLM (le mot de passe ne circule jamais en clair, pycryptodome requis).
L'annuaire dit seulement si le mot de passe est bon : l'accès au cockpit est accordé dans l'écran Administration.
"""
from __future__ import annotations

import logging
import ssl

from .config import CFG

journal = logging.getLogger("annuaire")


class AnnuaireInjoignable(RuntimeError):
    """L'annuaire ne répond pas : afficher « réessayez plus tard », jamais « mot de passe incorrect »."""


def configure() -> bool:
    a = CFG["annuaire"]
    return bool(a.get("actif") and a.get("serveur") and a.get("domaine"))


def normaliser(identifiant: str) -> str:
    """« ENTREPRISE\\K.Benali », « k.benali@entreprise.local », « K.Benali » -> « k.benali »."""
    texte = (identifiant or "").strip().lower().rsplit("\\", 1)[-1]
    return texte.split("@", 1)[0]


def _base() -> str:
    a = CFG["annuaire"]
    return a.get("base") or ",".join(f"DC={m}" for m in a["domaine"].split(".") if m)


def _ouvrir(identifiant: str, mot_de_passe: str):
    from ldap3 import NONE, NTLM, SIMPLE, Connection, Server, Tls
    from ldap3.core.exceptions import LDAPException

    a = CFG["annuaire"]
    ldaps = a["serveur"].lower().startswith("ldaps://")
    if ldaps:
        tls = Tls(validate=ssl.CERT_REQUIRED, ca_certs_file=a.get("certificat_ca") or None)
        serveur = Server(a["serveur"], use_ssl=True, tls=tls, get_info=NONE, connect_timeout=5)
        utilisateur, methode = f"{identifiant}@{a['domaine']}", SIMPLE
    else:
        serveur = Server(a["serveur"], use_ssl=False, get_info=NONE, connect_timeout=5)
        netbios = a.get("domaine_netbios") or a["domaine"].split(".")[0].upper()
        utilisateur, methode = f"{netbios}\\{identifiant}", NTLM
    cnx = Connection(serveur, user=utilisateur, password=mot_de_passe, authentication=methode,
                     receive_timeout=30, raise_exceptions=False)
    try:
        accepte = cnx.bind()
    except LDAPException as e:
        raise AnnuaireInjoignable(str(e)) from e
    except (ValueError, ImportError) as e:      # MD4 indisponible : pycryptodome manquant
        raise AnnuaireInjoignable(f"NTLM impossible (installez pycryptodome) : {e}") from e
    if not accepte and (cnx.result or {}).get("result") == 8:
        raise AnnuaireInjoignable("le contrôleur exige une connexion signée (strongerAuthRequired)")
    return cnx, bool(accepte)


def _fermer(cnx) -> None:
    try:
        cnx.unbind()
    except Exception:  # noqa: BLE001
        pass


def _valeur(entree, attribut: str) -> str:
    v = entree.get("attributes", {}).get(attribut)
    if isinstance(v, list):
        v = v[0] if v else ""
    return str(v or "").strip()


def verifier(identifiant: str, mot_de_passe: str) -> dict | None:
    """Profil {nom, email, service} si l'AD accepte ce mot de passe, sinon None."""
    identifiant = normaliser(identifiant)
    if not identifiant or not mot_de_passe:          # mot de passe vide : un bind anonyme « réussirait »
        return None
    cnx, ok = _ouvrir(identifiant, mot_de_passe)
    try:
        if not ok:
            return None
        from ldap3.utils.conv import escape_filter_chars
        profil = {}
        try:
            cnx.search(_base(), f"(sAMAccountName={escape_filter_chars(identifiant)})",
                       attributes=["displayName", "mail", "department"])
            if cnx.response:
                e = next((x for x in cnx.response if x.get("type") == "searchResEntry"), None)
                if e:
                    profil = {"nom": _valeur(e, "displayName") or None, "email": _valeur(e, "mail") or None,
                              "service": _valeur(e, "department") or None}
        except Exception:  # noqa: BLE001  (lecture du profil facultative)
            journal.warning("Profil AD illisible pour %s", identifiant)
        return profil
    finally:
        _fermer(cnx)


def lister_profils(identifiant: str, mot_de_passe: str) -> list[dict]:
    """Comptes PERSONNES ACTIFS de l'AD (lecture avec les droits de la personne connectée)."""
    identifiant = normaliser(identifiant)
    cnx, ok = _ouvrir(identifiant, mot_de_passe)
    try:
        if not ok:
            return []
        rep = cnx.extend.standard.paged_search(
            _base(), "(&(objectCategory=person)(objectClass=user))",
            attributes=["sAMAccountName", "displayName", "department", "mail", "userAccountControl"],
            paged_size=500, generator=True)
        profils, vus = [], set()
        for e in rep:
            if e.get("type") != "searchResEntry":
                continue
            compte = _valeur(e, "sAMAccountName").lower()
            try:
                desactive = int(_valeur(e, "userAccountControl") or 0) & 2
            except ValueError:
                desactive = 0
            if not compte or compte.endswith("$") or desactive or compte in vus:
                continue
            vus.add(compte)
            profils.append({"login": compte, "nom": _valeur(e, "displayName") or compte,
                            "service": _valeur(e, "department"), "email": _valeur(e, "mail")})
        return profils
    finally:
        _fermer(cnx)
