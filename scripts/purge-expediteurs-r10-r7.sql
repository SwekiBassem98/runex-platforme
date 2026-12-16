-- Suppression définitive de deux expéditeurs et de tout ce qui leur appartient.
--
-- Cibles : R10 « Herbavitaly » (herbavitaly123@gmail.com) et
--          R7  « kherz el bakkar » (ghabaraadam@gmail.com).
--
-- Efface : colis (et leur historique, livraisons, notes, timeline, sous-traitance),
-- ramassages, bordereaux de paiement, encaissements, bons de retour, lignes de
-- runsheet et de transfert liées à ces colis, la configuration de l'expéditeur,
-- ses comptes de connexion (sessions, jetons, rôles) et l'expéditeur lui-même.
--
-- N'efface PAS : le journal d'audit (AuditLog). Il est immuable par conception
-- (déclencheur audit_log_immutable) ; les lignes qui concernent ces comptes y
-- restent, avec leurs identifiants. Les clients destinataires (Customer) sont
-- partagés et ne sont pas supprimés.
--
-- Mode d'emploi (SAUVEGARDE D'ABORD : pg_dump de la base) :
--   1. Aperçu sans rien écrire (annulation automatique) :
--        psql "$DATABASE_URL" -f scripts/purge-expediteurs-r10-r7.sql
--   2. Exécution réelle, en une seule transaction :
--        psql "$DATABASE_URL" -v confirmer=1 -f scripts/purge-expediteurs-r10-r7.sql
-- Toute erreur annule l'ensemble : rien n'est supprimé à moitié.

\set ON_ERROR_STOP on
BEGIN;

CREATE TEMP TABLE cible_expediteur ON COMMIT DROP AS
SELECT s.id
FROM "Shipper" s
WHERE (s.code = 'R10' AND s.email = 'herbavitaly123@gmail.com')
   OR (s.code = 'R7'  AND s.email = 'ghabaraadam@gmail.com');

DO $$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM cible_expediteur;
  IF n <> 2 THEN
    RAISE EXCEPTION 'Arrêt : % expéditeur(s) trouvé(s) au lieu de 2 (codes et e-mails à vérifier).', n;
  END IF;
END $$;

CREATE TEMP TABLE cible_colis ON COMMIT DROP AS
SELECT p.id FROM "Package" p WHERE p."shipperId" IN (SELECT id FROM cible_expediteur);

CREATE TEMP TABLE cible_comptes ON COMMIT DROP AS
SELECT su."userId" AS id
FROM "ShipperUser" su
WHERE su."shipperId" IN (SELECT id FROM cible_expediteur)
  AND NOT EXISTS (SELECT 1 FROM "Driver" d WHERE d."userId" = su."userId")
  AND NOT EXISTS (
    SELECT 1 FROM "ShipperUser" autre
    WHERE autre."userId" = su."userId" AND autre."shipperId" NOT IN (SELECT id FROM cible_expediteur)
  );

-- Aperçu des volumes avant suppression
DO $$
BEGIN
  RAISE NOTICE 'Colis : %',        (SELECT count(*) FROM cible_colis);
  RAISE NOTICE 'Encaissements : %', (SELECT count(*) FROM "Payment" WHERE "shipperId" IN (SELECT id FROM cible_expediteur));
  RAISE NOTICE 'Bordereaux : %',   (SELECT count(*) FROM "PaymentVoucher" WHERE "shipperId" IN (SELECT id FROM cible_expediteur));
  RAISE NOTICE 'Ramassages : %',   (SELECT count(*) FROM "PickupAppointment" WHERE "shipperId" IN (SELECT id FROM cible_expediteur));
  RAISE NOTICE 'Bons de retour : %', (SELECT count(*) FROM "ReturnSlip" WHERE "shipperId" IN (SELECT id FROM cible_expediteur));
  RAISE NOTICE 'Comptes de connexion : %', (SELECT count(*) FROM cible_comptes);
END $$;

-- 1. Lignes qui pointent vers les colis (liaisons Restrict)
DELETE FROM "RunsheetItem"   WHERE "packageId" IN (SELECT id FROM cible_colis);
DELETE FROM "InterDepotItem" WHERE "packageId" IN (SELECT id FROM cible_colis);

-- 2. Encaissements (avant les colis : Payment.packageId est en Restrict)
DELETE FROM "Payment" WHERE "shipperId" IN (SELECT id FROM cible_expediteur);

-- 3. Colis : les tables filles (timeline, tentatives, sous-traitance, notes…) suivent en cascade
DELETE FROM "Package" WHERE id IN (SELECT id FROM cible_colis);

-- 4. Documents et ramassages de l'expéditeur
DELETE FROM "PaymentVoucher"    WHERE "shipperId" IN (SELECT id FROM cible_expediteur);
DELETE FROM "PickupAppointment" WHERE "shipperId" IN (SELECT id FROM cible_expediteur);
DELETE FROM "ReturnSlip"        WHERE "shipperId" IN (SELECT id FROM cible_expediteur);

-- 5. Expéditeur (sa configuration suit en cascade), puis comptes de connexion
DELETE FROM "ShipperUser" WHERE "shipperId" IN (SELECT id FROM cible_expediteur);
DELETE FROM "Shipper"     WHERE id IN (SELECT id FROM cible_expediteur);
DELETE FROM "User"        WHERE id IN (SELECT id FROM cible_comptes);

-- Contrôle final : plus rien ne doit pointer vers ces expéditeurs
DO $$
DECLARE restes integer;
BEGIN
  SELECT (SELECT count(*) FROM "Package" WHERE "shipperId" IN (SELECT id FROM cible_expediteur))
       + (SELECT count(*) FROM "Payment" WHERE "shipperId" IN (SELECT id FROM cible_expediteur))
       + (SELECT count(*) FROM "PaymentVoucher" WHERE "shipperId" IN (SELECT id FROM cible_expediteur))
       + (SELECT count(*) FROM "Shipper" WHERE id IN (SELECT id FROM cible_expediteur))
  INTO restes;
  IF restes <> 0 THEN
    RAISE EXCEPTION 'Arrêt : % ligne(s) restent liées aux expéditeurs ciblés.', restes;
  END IF;
END $$;

\if :{?confirmer}
  \echo 'Exécution : COMMIT'
  COMMIT;
\else
  \echo 'Aperçu uniquement : ROLLBACK (rien n''a été supprimé). Relancer avec -v confirmer=1 pour exécuter.'
  ROLLBACK;
\endif
