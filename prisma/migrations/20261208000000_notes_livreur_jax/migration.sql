-- 08/12 : les remarques du livreur JAX (route « colisProbleme ») déjà reçues
-- deviennent la note du livreur des colis qui n'en ont pas encore — visible
-- par l'exploitation et l'expéditeur — avec une entrée « Note du livreur »
-- dans la chronologie (sans mention du partenaire).
INSERT INTO "PackageTimeline" (id, "packageId", status, title, description, "operatorName", "createdAt")
SELECT gen_random_uuid(), p.id, p.status, 'Note du livreur',
       left(btrim(regexp_replace(st.problemes, '\mJAX\M\s*:?\s*', '', 'gi')), 500),
       'Livreur', COALESCE(st."statutExterneLe", st."derniereSyncLe", now())
FROM "SousTraitance" st
JOIN "Package" p ON p.id = st."packageId"
WHERE st.problemes IS NOT NULL AND btrim(st.problemes) <> ''
  AND (p."driverNotes" IS NULL OR btrim(p."driverNotes") = '')
  AND NOT EXISTS (SELECT 1 FROM "PackageTimeline" t WHERE t."packageId" = p.id AND t.title = 'Note du livreur');

UPDATE "Package" p
SET "driverNotes" = left(btrim(regexp_replace(st.problemes, '\mJAX\M\s*:?\s*', '', 'gi')), 500)
FROM "SousTraitance" st
WHERE st."packageId" = p.id
  AND st.problemes IS NOT NULL AND btrim(st.problemes) <> ''
  AND (p."driverNotes" IS NULL OR btrim(p."driverNotes") = '');
