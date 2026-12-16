# CLAUDE.md — RUNEX (runex-platforme)

Guide pour tout agent qui travaille sur ce dépôt. Lis-le en entier avant de toucher au code.

## 1. Le produit

RUNEX est une plateforme de logistique et de livraison en Tunisie, en français (UI en français, arabe pour l'expéditeur).
Acteurs :
- **Admin / agence** (`apps/web`, route `(app)`) : colis, runsheets, dépôts, livreurs, expéditeurs, paiements, sous-traitance JAX, audit.
- **Expéditeur** (`apps/web`, route `expediteur/(portail)`) : suit ses colis, son argent (« Mon argent »), ses retours.
- **Livreur** : application mobile Expo, **dépôt séparé** : `SwekiBassem98/runex-driver-app`. Contrat : `driverId = Driver.id`.

Flux colis : dépôt de l'expéditeur → RECU_DEPOT → runsheet → livraison (LIVRE / REPORTE / ECHEC) ou retour (RETOUR_DEPOT, RETOURNE_EXPEDITEUR). Les colis confiés à JAX (sous-traitance) ont leur propre état (`EtatSousTraitance`).
Argent : un colis livré et encaissé entre dans un **bordereau de paiement** (`PaymentVoucher` : EN_ATTENTE, CONFIRME, PAYE, ANNULE). Un **encaissement** (`Payment`) est une ligne d'argent par colis.

## 2. Structure du dépôt

```
apps/api      Express + Prisma (Postgres). Modules dans src/modules/<domaine>/
apps/web      Next.js (App Router). Features dans src/features/ et src/features/expediteur/
packages/types  Types et constantes partagés (@logixpress/types), ex. MOTIFS_REPORT / MOTIFS_RETOUR
packages/config tsconfig et config partagée
prisma/       schema.prisma + migrations/ (appliquées en prod par GitHub Actions)
scripts/      scripts SQL/shell de maintenance et de QA
qa/           tests de non-régression (node qa/qa-*.mjs)
docs/         documentation métier et déploiement (lire DEPLOIEMENT-PRODUCTION.md avant tout sujet d'infra)
.github/workflows/  migrate-production.yml, reset-donnees-test.yml
```

Stack : Node 22, TypeScript, Prisma 6.19, PostgreSQL 17 (Neon en production), Socket.IO, Vercel (web), Koyeb (API, Docker).

## 3. Production

- **Base** : Neon, région Frankfurt. Deux URL :
  - **directe** (hôte sans `-pooler`, rôle `neondb_owner`) : migrations et opérations exceptionnelles uniquement. Secret GitHub : `PRODUCTION_DIRECT_DATABASE_URL`.
  - **poolée** (hôte avec `-pooler`, rôle `runex_app` à droits réduits) : utilisée par l'API.
- **Aucune opération sur la production depuis ce bac à sable.** Pas de connexion à la base de prod, pas de commande `psql` ou `prisma` contre elle. Les opérations de prod passent par GitHub Actions, déclenchées à la main.
- **Migrations** : `migrate-production.yml` applique `prisma migrate deploy` à chaque fusion sur `main` qui touche `prisma/`.
- **Journal d'audit (`AuditLog`)** : immuable par déclencheur (`audit_log_immutable`, migration 20261003120000). Ne jamais le modifier ni le supprimer. Un agent ne doit pas contourner ce verrou.

## 4. Environnement local

- Pas de moteur Prisma téléchargeable dans ce bac à sable (403). Si `prisma generate` échoue, voir `docs/` ou demander ; ne pas désactiver de vérification TLS.
- Ne **jamais lire** les fichiers `.env` ni afficher de secret. Les variables sont dans `.env.example` (modèle sans valeurs).
- Ne jamais committer un secret (clé Firebase, jeton JAX, URL de base, mot de passe).
- PostgreSQL local : instance `main` sur le port 5432, base de QA `runex_qa`. Pour tester un script destructif, **toujours** le lancer sur une copie jetable (`createdb -T runex_qa <nom_test>`), puis la supprimer.

## 5. Règles de travail (obligatoires)

- **Ne jamais commiter directement sur `main`.** Créer une branche depuis `origin/main`, ouvrir une PR.
- **Pas de Git destructif** : pas de `reset --hard`, `push --force`, `clean -fd` sans demande explicite.
- PR : la création se fait par l'API REST (`gh api repos/SwekiBassem98/runex-platforme/pulls -f base=main -f head=<branche> -f title=... -F body=@fichier`). GraphQL et l'API Actions sont bloqués dans ce bac à sable.
- Trailers obligatoires dans chaque commit :
  ```
  Co-Authored-By: <modèle courant> <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/<session>
  ```
  Et la description de PR se termine par `🤖 Generated with [Claude Code](https://claude.com/claude-code)`, une ligne vide, puis le lien de session.
- Avant de terminer un tour : committer et pousser.
- Les fichiers temporaires de QA (`qa/.tmp-*`) sont exclus via `.git/info/exclude`. Ne pas les committer.
- Messages utilisateur et messages d'erreur destinés aux agents/expéditeurs : **en français**, avec accents.

## 6. Vérifications avant une PR

```
npm run typecheck                 # tous les workspaces
npm run prisma:validate           # si prisma/ a changé
node qa/<test pertinent>.mjs      # tests de non-régression liés au domaine touché
```
Les tests `qa/` demandent une API locale (port 4000) et une base de QA. Lire l'en-tête du test avant de le lancer.

## 7. Règles métier sensibles

- Ne jamais supprimer un expéditeur, un colis ou un paiement depuis l'application : le service `account-deletion` refuse volontairement quand un historique existe, et propose la désactivation.
- Une suppression définitive de données de production ne se fait que par un workflow GitHub Actions protégé, avec sauvegarde `pg_dump` préalable et confirmation écrite (voir `reset-donnees-test.yml` et `purge-expediteurs-r10-r7.sql`).
- Le numéro fiscal (matricule) et les montants de bordereaux apparaissent sur des documents : toute modification doit garder les totaux cohérents entre admin et portail expéditeur.
