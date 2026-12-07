#!/usr/bin/env node
/**
 * QA 62 — (08/12)
 *
 * A. Remarques du livreur JAX (route JAX « colisProbleme ») : elles deviennent
 *    la note du livreur du colis, lue par l'exploitation et par l'expéditeur
 *    (« Message du livreur », listes), avec une entrée « Note du livreur » de
 *    la chronologie — jamais le nom du partenaire côté expéditeur. Les
 *    remarques déjà reçues avant le correctif sont reprises (migration).
 * B. Motifs RUNEX de report et de retour : motif + note libre du livreur,
 *    tels quels chez l'exploitation et l'expéditeur.
 *
 * Prérequis : faux serveur JAX (qa/mock-jax-server.mjs) et API avec
 * JAX_API_URL=… JAX_API_TOKEN=test-jax JAX_SYNC_MINUTES=0.
 *
 *   QA_API_URL=… QA_WEB_URL=… PUPPETEER_CORE=… CHROME=… [QA_SHOTS=…] node qa/qa-notes-livreur-jax-et-motifs-62.mjs
 */
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const API = (process.env.QA_API_URL ?? 'http://localhost:4000/api/v1').replace(/\/+$/, '');
const W = (process.env.QA_WEB_URL ?? 'http://localhost:3000').replace(/\/+$/, '');
const JAX = (process.env.QA_JAX_URL ?? 'http://localhost:4010').replace(/\/+$/, '');
const DB = process.env.QA_DB_URL ?? 'postgresql://prod_owner:ownerpw@localhost:5432/runex_qa';
const SHOTS = process.env.QA_SHOTS ?? '';
const MIGRATION = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../prisma/migrations/20261208000000_notes_livreur_jax/migration.sql');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0;
const failures = [];
const ok = (c, l, d = '') => {
  if (c) { pass++; console.log(`  ✔ ${l}`); } else { failures.push(l); console.log(`  ✘ ${l}${d ? ` — ${d}` : ''}`); }
};
async function api(token, method, p, body) {
  const h = { Accept: 'application/json' };
  if (token) h.Authorization = `Bearer ${token}`;
  if (body !== undefined) h['Content-Type'] = 'application/json';
  const r = await fetch(`${API}${p}`, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  let j = null; try { j = await r.json(); } catch { /* vide */ }
  return { status: r.status, data: j?.data, message: j?.message };
}
const jax = async (p, body) => (await fetch(`${JAX}${p}`, { method: body ? 'POST' : 'GET', body: body ? JSON.stringify(body) : undefined })).json();
const sql = (q) => execFileSync('psql', [DB, '-qAtc', q], { encoding: 'utf8' }).trim();
const login = async (e, p) => (await api(null, 'POST', '/auth/login', { identifier: e, password: p })).data?.accessToken;
const admin = await login('admin@logixpress.tn', 'Admin123!');
const exp = await login('expediteur@bluestar.tn', 'Exp123!');
const hamza = await login('livreur.hamza@logixpress.tn', 'Liv123!');
const hub = (await api(admin, 'GET', '/inter-depots/form-options')).data.deposits.find((d) => d.isMainHub);
const sfx = Date.now().toString().slice(-4);
let n = 0;
await api(admin, 'POST', '/sous-traitance/jax/referentiels');
const confier = async () => {
  n++;
  const c = (await api(exp, 'POST', '/colis', { customerName: `Q62 ${sfx}-${n}`, customerPhone: `9862${sfx}`.slice(0, 7) + (n % 10), governorate: 'Sousse', delegation: 'Akouda', address: `Rue ${n}`, goodsPrice: 45 })).data;
  await api(admin, 'POST', '/depot/reception', { code: c.barcode, depositId: hub.id });
  c.ean = (await jax('/__control/etat')).colis.find((x) => x.recu?.referenceExterne === c.trackingNumber)?.ean;
  return c;
};
const relire = (c) => api(admin, 'POST', '/sous-traitance/jax/sync', { packageIds: [c.id] });
const notesTimeline = (c) => sql(`SELECT count(*) FROM "PackageTimeline" WHERE "packageId"='${c.id}' AND title='Note du livreur'`);

// ------------------------------------------------------------------ A
console.log('\nA1. Le livreur JAX signale un problème');
const c = await confier();
ok(!!c.ean, 'colis confié au partenaire');
await jax('/__control/statut', { ean: c.ean, statutId: 4 });
const R1 = 'Client ne répond pas, rappeler demain matin';
await jax('/__control/probleme', { ean: c.ean, texte: R1 });
await relire(c);
const adm = (await api(admin, 'GET', `/colis/${c.id}`)).data;
ok(adm.driverNote === R1, 'exploitation : note du livreur sur la fiche du colis', adm.driverNote);
const ex = (await api(exp, 'GET', `/colis/${c.id}`)).data;
ok(ex.driverNote === R1, 'expéditeur : note du livreur', ex.driverNote);
const ev = (ex.trackingTimeline ?? []).find((e) => e.label === 'Note du livreur');
ok(ev?.notes === R1 && !/JAX/i.test(JSON.stringify(ev)), 'chronologie : « Note du livreur », sans nom du partenaire', JSON.stringify(ev));
await relire(c);
ok(notesTimeline(c) === '1', 'relecture sans nouvelle remarque : pas de doublon');

console.log('\nA2. Nouvelle remarque');
await jax('/__control/probleme', { ean: c.ean, texte: 'JAX : Adresse introuvable, client à rappeler' });
await relire(c);
const ex2 = (await api(exp, 'GET', `/colis/${c.id}`)).data;
ok(ex2.driverNote === 'Adresse introuvable, client à rappeler', 'seule la nouvelle remarque, sans « JAX »', ex2.driverNote);
ok(notesTimeline(c) === '2', 'deuxième entrée « Note du livreur »');

console.log('\nA3. Remarques reçues avant le correctif (migration)');
const ancien = await confier();
sql(`UPDATE "SousTraitance" SET problemes='Client absent, voisin informé' WHERE "packageId"='${ancien.id}'`);
sql(`UPDATE "Package" SET "driverNotes"=NULL WHERE id='${ancien.id}'`);
execFileSync('psql', [DB, '-q', '-v', 'ON_ERROR_STOP=1', '-f', MIGRATION]);
ok((await api(exp, 'GET', `/colis/${ancien.id}`)).data.driverNote === 'Client absent, voisin informé', 'reprise : note du livreur renseignée');
ok(notesTimeline(ancien) === '1', 'reprise : entrée « Note du livreur »');
execFileSync('psql', [DB, '-q', '-v', 'ON_ERROR_STOP=1', '-f', MIGRATION]);
ok(notesTimeline(ancien) === '1', 'migration rejouée : pas de doublon');

// ------------------------------------------------------------------ B
console.log('\nB. Motifs RUNEX + note du livreur');
const rs = (await api(hamza, 'GET', '/runsheets/driver/active')).data;
const enTournee = async () => {
  n++;
  const x = (await api(exp, 'POST', '/colis', { customerName: `Q62 Motif ${n}`, customerPhone: `9863${sfx}`.slice(0, 7) + (n % 10), governorate: 'Tunis', delegation: 'La Marsa', address: `Rue ${n}`, goodsPrice: 30 })).data;
  await api(admin, 'POST', '/depot/reception', { code: x.barcode, depositId: hub.id });
  await api(admin, 'POST', `/runsheets/${rs.id}/add-package`, { packageIdentifier: x.trackingNumber });
  await api(hamza, 'POST', `/colis/${x.id}/start`, {});
  return x;
};
const r1 = await enTournee();
await api(hamza, 'POST', `/colis/${r1.id}/postpone`, { reason: 'Pas de réponse', driverNote: 'Appelé 3 fois' });
ok((await api(exp, 'GET', `/colis/${r1.id}`)).data.driverNote === 'Pas de réponse — Appelé 3 fois', 'report « Pas de réponse » + note');
const r2 = await enTournee();
await api(hamza, 'POST', `/colis/${r2.id}/return`, { reason: 'Client a bloqué le numéro du livreur', driverNote: 'Numéro bloqué depuis ce matin' });
const d2 = (await api(exp, 'GET', `/colis/${r2.id}`)).data;
ok(d2.driverNote === 'Client a bloqué le numéro du livreur — Numéro bloqué depuis ce matin', 'retour « Client a bloqué le numéro du livreur » + note', d2.driverNote);
ok(d2.deliveryAttempts?.[0]?.notes === d2.driverNote, 'tentative de retour : motif et note');

console.log('\nC. Écrans');
const puppeteer = (await import(process.env.PUPPETEER_CORE)).default;
const br = await puppeteer.launch({ executablePath: process.env.CHROME, headless: 'new', args: ['--no-sandbox'] });
const errs = [];
const p = await br.newPage();
await p.setViewport({ width: 1366, height: 900 });
p.on('pageerror', (e) => errs.push(e.message));
await p.goto(W + '/expediteur/login', { waitUntil: 'networkidle2' });
await p.type('input[type=email]', 'expediteur@bluestar.tn'); await p.type('input[type=password]', 'Exp123!');
await Promise.all([p.waitForNavigation({ waitUntil: 'networkidle2' }), p.keyboard.press('Enter')]);
await p.goto(`${W}/expediteur/colis/${c.id}`, { waitUntil: 'networkidle2' });
await p.waitForSelector('[data-testid=message-livreur-note]', { timeout: 10000 }).catch(() => null);
const msg = await p.$eval('[data-testid=message-livreur-note]', (e) => e.textContent).catch(() => null);
ok(msg === 'Adresse introuvable, client à rappeler', 'portail : « Message du livreur » = dernière remarque', msg);
const page = await p.evaluate(() => document.body.innerText);
ok(!/\bJAX\b/i.test(page), 'portail : aucune mention du partenaire sur la fiche');
ok(/Note du livreur[\s\S]{0,120}Client ne répond pas/.test(page), 'portail : chronologie avec les remarques');
if (SHOTS) await p.screenshot({ path: `${SHOTS}/62-fiche-jax.png`, fullPage: true });
const ctx = await br.createBrowserContext();
const pa = await ctx.newPage(); await pa.setViewport({ width: 1440, height: 950 });
pa.on('pageerror', (e) => errs.push(e.message));
await pa.goto(W + '/connexion', { waitUntil: 'networkidle2' });
await pa.type('input[type=email]', 'admin@logixpress.tn'); await pa.type('input[type=password]', 'Admin123!');
await Promise.all([pa.waitForNavigation({ waitUntil: 'networkidle2' }), pa.keyboard.press('Enter')]);
await pa.goto(`${W}/colis?q=${r1.trackingNumber}`, { waitUntil: 'networkidle2' });
await sleep(1500);
ok(errs.length === 0, 'aucune erreur JavaScript', errs.join(' | '));
await br.close();

console.log(`\n${pass} réussis, ${failures.length} échoués`);
if (failures.length) { for (const f of failures) console.log(`  - ${f}`); process.exit(1); }
