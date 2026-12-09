# Cockpit Cassiopae : les opérations de l'ERP dans une seule application

Application web qui regroupe des opérations faites jusque-là à la main dans l'ERP de leasing Cassiopae. Ces opérations passaient par des scripts SQL collés, des fichiers Excel à formules, une moulinette Access et des batchs lancés sur le serveur. L'application couvre l'intégration des effets, les rejets bancaires, les références d'impôts, la facturation et les outils de la DSI. Elle est en production et tous ses modules sont en service.

> Code publié avec l'accord de l'employeur, en version anonymisée : les noms de la société, des serveurs, des banques, des agences et des personnes ont été remplacés. La démonstration tourne sur des données fictives.

## Aperçu

Captures de la démonstration (données fictives).

**Tableau de bord** : opérations du mois, ce qui attend une validation, prochaines tâches planifiées.

![Tableau de bord](docs/captures/tableau_de_bord.png)

**Effets, avant validation** : extraction, contrôles, corrections automatiques et répartition par banque. Rien n'est écrit dans Cassiopae avant le clic sur « Valider et intégrer ».

![Préparation d'une intégration d'effets](docs/captures/effets_preparation.png)

**Effets, après intégration** : comparaison entre ce qui a été envoyé et ce que Cassiopae a réellement créé (règlements, écart, lettrage, anomalies).

![Résultat d'une intégration d'effets](docs/captures/effets_resultat.png)

**Rejets bancaires** : un fichier par banque, converti au format du batch, avec le détail avant / après de chaque ligne.

![Conversion des rejets bancaires](docs/captures/rejets.png)

**Impôts** : chaque ligne du fichier est contrôlée dans Cassiopae avant écriture : à compléter, déjà renseignée, doublon, introuvable ou invalide.

![Contrôle d'un fichier d'impôts](docs/captures/impots.png)

**Supervision et administration** : tâches planifiées avec leurs garde-fous, utilisateurs, rôles et journal.

![Supervision](docs/captures/supervision.png)

![Administration](docs/captures/administration.png)

## Le point de départ

Chaque opération avait son mode opératoire. Pour les effets, il fallait extraire les données, appliquer les règles à la main, déposer un fichier sur le serveur, lancer le batch, puis vérifier le résultat dans l'ERP. Pour les rejets, on convertissait les fichiers de chaque banque avec une moulinette Access. Pour les impôts, on générait des INSERT dans un fichier Excel puis on les collait dans un outil SQL.

Ces étapes manuelles laissaient passer des erreurs et ne laissaient aucune trace.

## Mon rôle

J'ai mené le projet de bout en bout : conception, développement, mise en production et suivi. L'équipe infrastructure m'a aidé pour la partie serveurs et accès.

## Les modules

- **Effets** : extraction Oracle, règles du mode opératoire, contrôles, génération du fichier et lancement du batch à distance. L'application vérifie ensuite dans l'ERP (règlements, lettrage, anomalies) et produit un rapport Excel. L'opération peut se lancer à la main ou être planifiée.
- **Rejets bancaires** : conversion du fichier de chaque banque au format du batch. Un profil par banque gère les différences de format, comme des colonnes inversées.
- **Impôts** : import d'un fichier Excel avec contrôle préalable (dossier introuvable, valeur déjà présente). Tout est écrit en une seule transaction, et une valeur existante n'est jamais écrasée.
- **Facturation** : préparation, puis validation par une autre personne que celle qui a préparé, avant le lancement du batch.
- **Outils DSI** : comptes utilisateurs, agences, caches, affectation des portefeuilles.

Pour tous les modules :
- chaque action est une opération suivie étape par étape et journalisée : qui, quand, sur quel environnement, avec quel résultat ;
- la connexion se fait avec le compte Windows, avec des droits par rôle ;
- la production n'est accessible qu'aux rôles autorisés ;
- les requêtes utilisent des variables liées et les mots de passe ne sont jamais affichés ni journalisés ;
- les tâches planifiées s'arrêtent sans rien écrire en cas d'anomalie et préviennent par e-mail.

## Lancer la démonstration

Python 3.11 ou plus.

```
pip install -r backend/requirements.txt
```

Windows : double-clic sur `demarrer_cockpit.bat`, puis ouvrir http://localhost:8080.
Autre système :

```
cd backend
python -m uvicorn app.main:app --port 8080
```

Sans fichier `config.toml`, l'application démarre en mode démonstration : Oracle, batchs et annuaire sont simulés, rien n'est écrit. Comptes : `admin`, `backoffice`, `compta`, `lecture`, mot de passe `demo`. Les données de démonstration sont fictives : le fichier d'effets (`backend/demo/effets_demo.csv`), le fichier d'impôts à importer (`backend/demo/impots_demo.xlsx`) et les fichiers bancaires de rejets (`backend/tests/donnees/`).

Tests (en mode démonstration) :

```
pip install pytest httpx
cd backend
python -m pytest tests
```

L'interface compilée est déjà dans `backend/web`. Pour la modifier :

```
cd frontend
npm install
npm run build      # régénère backend/web
```

## Organisation du code

| Dossier / fichier | Rôle |
| --- | --- |
| `backend/app/main.py` | serveur FastAPI et routes |
| `backend/app/securite.py` | connexion, rôles, sessions |
| `backend/app/operations.py`, `execution.py` | suivi des opérations étape par étape, exécution des batchs |
| `backend/app/planificateur.py` | tâches planifiées |
| `backend/app/modules/` | un dossier par métier : effets, rejets, impôts, facturation, outils |
| `backend/sql/` | requêtes Oracle, modifiables sans toucher au code |
| `frontend/src/` | interface React (une page par module) |
| `config.example.toml` | modèle de configuration (recette et production) |

## Outils

Python, FastAPI, Oracle (SQL, PL/SQL), React, TypeScript, Tailwind, SQLite, WinRM, Active Directory (LDAP), SMTP, pytest.

## Ce que j'en retiens

Avant d'automatiser une opération, je l'ai d'abord refaite à la main en suivant le mode opératoire. Plusieurs règles n'étaient vraies que pour une banque ou un cas particulier. Le code n'a été fiable qu'une fois ces exceptions comprises.
