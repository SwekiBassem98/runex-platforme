-- Contrôler et supprimer sur le même instantané. Le BEGIN du script de purge
-- ne crée pas de transaction imbriquée et son COMMIT clôt cette transaction.
-- L’instantané n’inclut pas les étapes de sauvegarde et de téléversement :
-- une fenêtre sans écritures sur les cibles reste obligatoire.
\set ON_ERROR_STOP on
BEGIN ISOLATION LEVEL REPEATABLE READ;
\ir perimetre-purge-expediteurs-r10-r7.sql

SELECT :'confirmer' = '1'
   AND :'compteurs'::jsonb = :'compteurs_approuves'::jsonb
   AND (:'compteurs'::jsonb ->> 'expediteurs')::int = 2
   AND (:'compteurs'::jsonb ->> 'comptes_non_portail')::int = 0 AS perimetre_valide
\gset

\if :perimetre_valide
  \ir purge-expediteurs-r10-r7.sql
\else
  DO $$ BEGIN RAISE EXCEPTION 'Le périmètre de purge ne correspond pas à l’aperçu approuvé.'; END $$;
\endif
