-- Aperçu en lecture seule pour la purge de R10 et R7. Ne modifie aucune ligne.
-- Appeler avec psql -X -Atq -v ON_ERROR_STOP=1 pour obtenir un objet JSON.
BEGIN TRANSACTION READ ONLY;

WITH expediteurs AS (
  SELECT id FROM "Shipper"
  WHERE (code = 'R10' AND email = 'herbavitaly123@gmail.com')
     OR (code = 'R7' AND email = 'ghabaraadam@gmail.com')
), comptes AS (
  -- Même périmètre que le SQL de suppression ; protéger aussi les comptes
  -- ayant un rôle non réservé au portail expéditeur avant toute exécution.
  SELECT su."userId" AS id
  FROM "ShipperUser" su
  WHERE su."shipperId" IN (SELECT id FROM expediteurs)
    AND NOT EXISTS (SELECT 1 FROM "Driver" d WHERE d."userId" = su."userId")
    AND NOT EXISTS (
      SELECT 1 FROM "ShipperUser" autre
      WHERE autre."userId" = su."userId" AND autre."shipperId" NOT IN (SELECT id FROM expediteurs)
    )
)
SELECT jsonb_build_object(
  'expediteurs', (SELECT count(*) FROM expediteurs),
  'colis', (SELECT count(*) FROM "Package" WHERE "shipperId" IN (SELECT id FROM expediteurs)),
  'encaissements', (SELECT count(*) FROM "Payment" WHERE "shipperId" IN (SELECT id FROM expediteurs)),
  'bordereaux', (SELECT count(*) FROM "PaymentVoucher" WHERE "shipperId" IN (SELECT id FROM expediteurs)),
  'ramassages', (SELECT count(*) FROM "PickupAppointment" WHERE "shipperId" IN (SELECT id FROM expediteurs)),
  'bons_de_retour', (SELECT count(*) FROM "ReturnSlip" WHERE "shipperId" IN (SELECT id FROM expediteurs)),
  'comptes', (SELECT count(*) FROM comptes),
  'comptes_non_portail', (SELECT count(DISTINCT c.id) FROM comptes c
    JOIN "UserRoleAssignment" ura ON ura."userId" = c.id JOIN "Role" r ON r.id = ura."roleId"
    WHERE r.name NOT IN ('EXPEDITEUR_ADMIN', 'EXPEDITEUR_USER')),
  'identite', (SELECT md5(current_database() || ':' || coalesce(string_agg(id::text, ',' ORDER BY id), '')) FROM expediteurs)
);

ROLLBACK;
