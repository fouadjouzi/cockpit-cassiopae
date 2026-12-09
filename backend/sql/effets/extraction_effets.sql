-- =====================================================================================
--  EXTRACTION DES EFFETS À INTÉGRER POUR UNE ÉCHÉANCE
--  Reprise de la requête BO « État des effets dont la date d'échéance est supérieure au … »
--
--  Différence avec l'export BO : au lieu de « toutes les échéances après une date »,
--  on filtre sur UNE échéance précise, fournie par le cockpit :  :date_echeance (DATE)
--
--  Les tables sont dans le schéma EFFET (pas BATCH_USER) : préfixe EFFET. obligatoire.
--  Le compte de connexion (BATCH_USER) doit avoir le droit SELECT sur ces tables.
--
--  Les alias en MAJUSCULES sont le « contrat » attendu par app/transform.py.
-- =====================================================================================
SELECT  c.CODE_CLIENT              AS CODE_CLIENT,
        c.CODE_CONTRAT             AS CODE_CONTRAT,
        e.DTE_ECHEANCE             AS DATE_ECHEANCE,
        e.MONTANT                  AS MONTANT,
        b.NOM_BANQUE               AS BANQUE,
        TO_CHAR(e.NEWREFERENCE)    AS NEWREFERENCE,
        TO_CHAR(e.REFERENCE)       AS REFERENCE
FROM       EFFET.EFFET        e
LEFT JOIN  EFFET.BANQUE       b ON b.CODE_BANQUE = e.CODE_BANQUE
LEFT JOIN  EFFET.CHAINE_EFFET c ON c.NUM_CHAINE  = e.NUM_CHAINE
                         AND c.NUM_PALIER  = e.NUM_PALIER
WHERE e.CODE_STATUT = 5
  AND TRUNC(e.DTE_ECHEANCE) = :date_echeance
ORDER BY b.NOM_BANQUE, c.CODE_CLIENT, c.CODE_CONTRAT
