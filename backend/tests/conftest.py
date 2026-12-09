"""Tests en mode démo : base locale temporaire, simulation instantanée, planificateur arrêté."""
import os
import sys
import tempfile
import time

ICI = os.path.dirname(os.path.abspath(__file__))
os.environ["COCKPIT_DONNEES"] = tempfile.mkdtemp(prefix="cockpit_tests_")
os.environ["COCKPIT_SANS_PLANIFICATEUR"] = "1"
os.environ["COCKPIT_DEMO_VITESSE"] = "0"
os.environ["COCKPIT_CONFIG"] = os.path.join(os.path.dirname(os.path.dirname(ICI)), "config.example.toml")
sys.path.insert(0, os.path.dirname(ICI))

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

import app.main as m  # noqa: E402


def client(login=None, env="recette"):
    c = TestClient(m.app)
    c.headers["X-Environnement"] = env
    if login:
        r = c.post("/api/session", json={"identifiant": login, "mot_de_passe": "demo"})
        assert r.status_code == 200, r.text
    return c


@pytest.fixture()
def admin():
    return client("admin")


@pytest.fixture()
def backoffice():
    return client("backoffice")


@pytest.fixture()
def compta():
    return client("compta")


def attendre(c, op_id, delai=20):
    fin = time.time() + delai
    while time.time() < fin:
        op = c.get(f"/api/operations/{op_id}").json()
        if op["statut"] not in ("en_cours", "valide", "preparation"):
            return op
        time.sleep(0.05)
    raise AssertionError("trop long")


def donnee(nom):
    return os.path.join(ICI, "donnees", nom)
