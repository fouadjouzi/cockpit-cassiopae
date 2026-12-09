"""Base locale du cockpit (SQLite) : utilisateurs, rôles, sessions, journal, opérations, tâches, notifications."""
from __future__ import annotations

import datetime as dt
import json
import os
import sqlite3
import threading

from .config import DONNEES

CHEMIN = os.path.join(DONNEES, "cockpit.db")
_verrou = threading.Lock()

SCHEMA = """
CREATE TABLE IF NOT EXISTS roles (
    code TEXT PRIMARY KEY, libelle TEXT NOT NULL, description TEXT, permissions TEXT NOT NULL, systeme INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS utilisateurs (
    login TEXT PRIMARY KEY, nom TEXT, email TEXT, service TEXT, role TEXT NOT NULL, actif INTEGER NOT NULL DEFAULT 1,
    cree_le TEXT, cree_par TEXT, derniere_connexion TEXT, preferences TEXT);
CREATE TABLE IF NOT EXISTS sessions (
    empreinte TEXT PRIMARY KEY, login TEXT NOT NULL, cree_le TEXT, expire_le TEXT, ip TEXT);
CREATE TABLE IF NOT EXISTS journal (
    id INTEGER PRIMARY KEY AUTOINCREMENT, quand TEXT, login TEXT, categorie TEXT, action TEXT, detail TEXT,
    ip TEXT, env TEXT, operation TEXT);
CREATE INDEX IF NOT EXISTS journal_quand ON journal(quand);
CREATE TABLE IF NOT EXISTS annuaire (
    login TEXT PRIMARY KEY, nom TEXT, email TEXT, service TEXT, maj_le TEXT);
CREATE TABLE IF NOT EXISTS operations (
    id TEXT PRIMARY KEY, module TEXT, type TEXT, titre TEXT, env TEXT, statut TEXT, origine TEXT,
    cree_par TEXT, cree_le TEXT, maj_le TEXT, valide_par TEXT, valide_le TEXT, lance_par TEXT, lance_le TEXT,
    fini_le TEXT, parametres TEXT, resume TEXT, etapes TEXT, erreur TEXT, log TEXT);
CREATE INDEX IF NOT EXISTS operations_module ON operations(module, env, cree_le);
CREATE TABLE IF NOT EXISTS taches (
    code TEXT PRIMARY KEY, module TEXT, libelle TEXT, description TEXT, env TEXT, actif INTEGER DEFAULT 0,
    jours TEXT, heure TEXT, destinataires TEXT, options TEXT, derniere_execution TEXT, derniere_operation TEXT,
    dernier_statut TEXT, maj_par TEXT, maj_le TEXT);
CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT, quand TEXT, niveau TEXT, titre TEXT, message TEXT, lien TEXT,
    permission TEXT, lu_par TEXT DEFAULT '[]');
CREATE TABLE IF NOT EXISTS reglages (cle TEXT PRIMARY KEY, valeur TEXT, maj_par TEXT, maj_le TEXT);
"""


def connexion() -> sqlite3.Connection:
    c = sqlite3.connect(CHEMIN, timeout=30)
    c.row_factory = sqlite3.Row
    c.execute("PRAGMA journal_mode=WAL")
    return c


def initialiser() -> None:
    with _verrou, connexion() as c:
        c.executescript(SCHEMA)


def maintenant() -> str:
    return dt.datetime.now().isoformat(timespec="seconds")


def lignes(sql: str, params=()) -> list[dict]:
    with connexion() as c:
        return [dict(r) for r in c.execute(sql, params)]


def ligne(sql: str, params=()) -> dict | None:
    with connexion() as c:
        r = c.execute(sql, params).fetchone()
    return dict(r) if r else None


def executer(sql: str, params=()) -> int:
    with _verrou, connexion() as c:
        return c.execute(sql, params).rowcount


def reglage(cle: str, defaut=None):
    r = ligne("SELECT valeur FROM reglages WHERE cle=?", (cle,))
    return json.loads(r["valeur"]) if r else defaut


def definir_reglage(cle: str, valeur, par: str = "") -> None:
    executer("INSERT INTO reglages VALUES (?,?,?,?) ON CONFLICT(cle) DO UPDATE SET valeur=excluded.valeur, "
             "maj_par=excluded.maj_par, maj_le=excluded.maj_le", (cle, json.dumps(valeur, ensure_ascii=False), par, maintenant()))


initialiser()
