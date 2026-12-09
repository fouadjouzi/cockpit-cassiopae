-- Requêtes de contrôle après batch (étape 8 du mode opératoire). Paramètre : :tbaid
-- Chaque bloc commence par une ligne « -- @nom ». Ne pas mettre de « ; » final.

-- @batch
SELECT * FROM tbatch WHERE tbaid = :tbaid

-- @integres
SELECT * FROM reglement WHERE tbaid = :tbaid ORDER BY 1 DESC

-- @lettrage
SELECT * FROM reglement
WHERE  regreference IN (SELECT rimlettrage FROM regimputation
                        WHERE regid IN (SELECT regid FROM reglement WHERE tbaid = :tbaid))
ORDER BY 1 DESC

-- @rapprochement
SELECT ribid, COUNT(*) AS nb_lignes, SUM(regmt) AS total_regmt
FROM   reglement WHERE tbaid = :tbaid GROUP BY ribid ORDER BY ribid DESC

-- @anomalies
SELECT tbaordre, tadordre, tadtable, taddatastring, taddatanumber, taddatadate
FROM   tbaanodata
WHERE  tbaid = :tbaid AND tadtable IN ('SQLERROR', 'FUNC', 'TECH')
ORDER BY tbaordre, tadordre

-- @extraction
-- Extraction métier envoyée par e-mail après l'intégration (fichier Excel joint)
SELECT
    CASE r.RIBID
        WHEN 49737 THEN 'BQB'
        WHEN 49731 THEN 'BQC'
        WHEN 49732 THEN 'BQN'
        WHEN 52940 THEN 'BQA'
        WHEN 49738 THEN 'BQP'
        WHEN 57649 THEN 'BQL'
        WHEN 61249 THEN 'BQM'
        WHEN 49735 THEN 'BQD'
        WHEN 62683 THEN 'BQK'
        ELSE 'AUTRE'
    END                  AS Nom_Banque,
    r.REGREFERENCE       AS Document_Nb,
    r.REGMT              AS Payment_Amount,
    r.REGDTVALEUR        AS Accounting_Date,
    r.REGDTSAISIE        AS Process_Date,
    r.REGDTREGLT         AS Due_Date
FROM REGLEMENT r
WHERE r.TBAID = :tbaid
ORDER BY r.REGDTSAISIE
