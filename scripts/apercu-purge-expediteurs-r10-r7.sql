-- Aperçu en lecture seule pour la purge de R10 et R7. Ne modifie aucune ligne.
-- Appeler avec psql -X -Atq -v ON_ERROR_STOP=1 pour obtenir un objet JSON.
BEGIN TRANSACTION READ ONLY;
\ir perimetre-purge-expediteurs-r10-r7.sql
SELECT :'compteurs';
ROLLBACK;
