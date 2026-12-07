#!/usr/bin/env node
/**
 * QA 61 — (07/12)
 *
 * A. Argent bloqué « Encaissé — en vérification » : un colis confié à JAX puis
 *    repris par Runex (fiche JAX annulée, ou envoi refusé), livré par un
 *    livreur Runex et validé en caisse, attendait à tort le reversement de
 *    JAX : il n'entrait jamais dans un bordereau (ex. 192 DT d'un expéditeur).
 *    Attendu : « Prochain paiement », dans « À régler » de l'exploitation,
 *    payable. Un colis livré PAR JAX attend toujours le reversement JAX.
 *
 * B. Notes du livreur visibles par l'expéditeur : motif + note sur les
 *    tentatives, « Message du livreur » sur la fiche, une ligne dans la liste.
 *
 *   QA_API_URL=… QA_WEB_URL=… PUPPETEER_CORE=… CHROME=… [QA_SHOTS=…] node qa/qa-argent-repris-et-notes-livreur-61.mjs
 */
import { execFileSync } from 'node:child_process';

const API = (process.env.QA_API_URL ?? 'http://localhost:4000/api/v1').replace(/\/+$/, '');
const W = (process.env.QA_WEB_URL ?? 'http://localhost:3000').replace(/\/+$/, '');
const DB = process.env.QA_DB_URL ?? 'postgresql://prod_owner:ownerpw@localhost:5432/runex_qa';
const SHOTS = process.env.QA_SHOTS ?? '';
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
const sql = (q) => execFileSync('psql', [DB, '-qAtc', q], { encoding: 'utf8' }).trim();
const login = async (e, p) => (await api(null, 'POST', '/auth/login', { identifier: e, password: p })).data?.accessToken;
const r3 = (x) => Math.round(Number(x) * 1000) / 1000;
const admin = await login('admin@logixpress.tn', 'Admin123!');
const exp = await login('expediteur@bluestar.tn', 'Exp123!');
const hamza = await login('livreur.hamza@logixpress.tn', 'Liv123!');
const adminId = (await api(admin, 'GET', '/auth/me')).data.id;
const shipperId = (await api(exp, 'GET', '/auth/me')).data.shipperId;
const hub = (await api(admin, 'GET', '/inter-depots/form-options')).data.deposits.find((d) => d.isMainHub);
const rs = (await api(hamza, 'GET', '/runsheets/driver/active')).data;
const sfx = Date.now().toString().slice(-4);
let n = 0;
const enTournee = async (prix, nom) => {
  n++;
  const c = (await api(exp, 'POST', '/colis', { customerName: nom ?? `Q61 ${sfx}-${n}`, customerPhone: `9861${sfx}`.slice(0, 7) + (n % 10), governorate: 'Tunis', delegation: 'Gammarth', address: `Rue ${n}`, goodsPrice: prix })).data;
  return c;
};
const livrerRunex = async (c, jaxEtat) => {
  if (jaxEtat) sql(`INSERT INTO "SousTraitance" (id,"packageId",partenaire,etat,"depositId","codeExterne","updatedAt") VALUES (gen_random_uuid(),'${c.id}','JAX','${jaxEtat}','${hub.id}','QA61-${c.id.slice(0, 8)}',now())`);
  await api(admin, 'POST', '/depot/reception', { code: c.barcode, depositId: hub.id });
  await api(admin, 'POST', `/runsheets/${rs.id}/add-package`, { packageIdentifier: c.trackingNumber });
  await api(hamza, 'POST', `/colis/${c.id}/start`, {});
  return api(hamza, 'POST', `/colis/${c.id}/deliver`, { collectedAmount: Number(c.totalPrice) });
};
const valider = (c) => sql(`UPDATE "Payment" SET status='VALIDE', "validatedAt"=now(), "validatedByUserId"='${adminId}' WHERE "packageId"='${c.id}'`);
const etape = async (c) => ((await api(exp, 'GET', `/payments/mon-argent?search=${c.trackingNumber}`)).data?.colis ?? [])[0]?.etape;
const candidat = async () => ((await api(admin, 'GET', `/payments/vouchers/candidats?shipperId=${shipperId}`)).data ?? []).find((x) => x.shipperId === shipperId);

// ------------------------------------------------------------------ A
console.log('\nA1. Colis repris par Runex (fiche JAX annulée / envoi refusé), livrés par Runex');
const repris = await enTournee(78);
const refuse = await enTournee(60);
ok((await livrerRunex(repris, 'ANNULE')).status === 200, 'repris (JAX annulé) : livré par le livreur Runex');
ok((await livrerRunex(refuse, 'ECHEC_ENVOI')).status === 200, 'envoi JAX refusé : livré par le livreur Runex');
ok((await etape(repris)) === 'VERIFICATION', 'caisse pas encore validée : « Encaissé — en vérification » (normal)');
const avant = await candidat();
valider(repris); valider(refuse);
ok((await etape(repris)) === 'PROCHAIN' && (await etape(refuse)) === 'PROCHAIN', 'caisse validée : « Prochain paiement » (n’attend plus JAX)', `${await etape(repris)} / ${await etape(refuse)}`);
const apres = await candidat();
ok(apres.livres === (avant?.livres ?? 0) + 2, 'exploitation : les 2 colis dans « À régler »', `${avant?.livres} → ${apres?.livres}`);

console.log('\nA2. Livré PAR JAX : attend toujours le reversement JAX');
const parJax = await enTournee(55);
sql(`INSERT INTO "SousTraitance" (id,"packageId",partenaire,etat,"depositId","codeExterne","updatedAt") VALUES (gen_random_uuid(),'${parJax.id}','JAX','LIVRE','${hub.id}','QA61-J${sfx}',now())`);
sql(`UPDATE "Package" SET status='LIVRE', "collectedAmount"="totalPrice", "deliveredAt"=now() WHERE id='${parJax.id}'`);
ok((await etape(parJax)) === 'VERIFICATION', 'JAX a livré, pas encore reversé : en vérification');
ok((await candidat()).livres === apres.livres, 'pas dans « À régler » avant le reversement JAX');
sql(`UPDATE "SousTraitance" SET "codRecuLe"=now() WHERE "packageId"='${parJax.id}'`);
ok((await etape(parJax)) === 'PROCHAIN', 'reversé par JAX : « Prochain paiement »');

console.log('\nA3. Bordereau puis paiement : l’argent arrive');
const du0 = (await api(exp, 'GET', '/payments/mon-argent')).data.aRecevoir;
const v = (await api(admin, 'POST', '/payments/vouchers', { shipperId })).data;
ok(!!v?.voucherNumber, 'bordereau créé', JSON.stringify(v)?.slice(0, 120));
const code = (await api(exp, 'GET', '/payments/vouchers')).data.find((x) => x.voucherNumber === v.voucherNumber)?.withdrawalCode;
const pay = await api(admin, 'POST', `/payments/vouchers/${v.voucherNumber}/validate`, { secretCode: code, paymentMethod: 'ESPECE' });
ok(pay.status < 300, 'bordereau payé', `${pay.status} ${pay.message}`);
ok((await etape(repris)) === 'PAYE' && (await etape(refuse)) === 'PAYE', 'colis repris : « Payé »');
const du1 = (await api(exp, 'GET', '/payments/mon-argent')).data.aRecevoir;
ok(r3(du1) === r3(du0 - Number(v.netPayable)), '« RUNEX vous doit » diminue du montant payé', `${du0} → ${du1} (net ${v.netPayable})`);

// ------------------------------------------------------------------ B
console.log('\nB1. Report avec motif et note du livreur');
const rep = await enTournee(40, `Q61 Note ${sfx}`);
await api(admin, 'POST', '/depot/reception', { code: rep.barcode, depositId: hub.id });
await api(admin, 'POST', `/runsheets/${rs.id}/add-package`, { packageIdentifier: rep.trackingNumber });
await api(hamza, 'POST', `/colis/${rep.id}/start`, {});
const NOTE = 'La cliente demande de repasser après 17h';
const p1 = await api(hamza, 'POST', `/colis/${rep.id}/postpone`, { reason: 'Client absent', driverNote: NOTE });
ok(p1.status === 200, 'livreur : colis reporté avec une note', `${p1.status} ${p1.message}`);
const fiche = (await api(exp, 'GET', `/colis/${rep.id}`)).data;
ok(fiche.driverNote === `Client absent — ${NOTE}`, 'expéditeur (API) : motif + note du livreur sur le colis', fiche.driverNote);
ok(fiche.deliveryAttempts?.[0]?.notes === `Client absent — ${NOTE}`, 'tentative : motif ET note (la note ne remplace plus le motif)', fiche.deliveryAttempts?.[0]?.notes);
const rep2 = await enTournee(35);
await api(admin, 'POST', '/depot/reception', { code: rep2.barcode, depositId: hub.id });
await api(admin, 'POST', `/runsheets/${rs.id}/add-package`, { packageIdentifier: rep2.trackingNumber });
await api(hamza, 'POST', `/colis/${rep2.id}/start`, {});
await api(hamza, 'POST', `/colis/${rep2.id}/postpone`, { reason: 'Téléphone fermé' });
ok((await api(exp, 'GET', `/colis/${rep2.id}`)).data.driverNote === 'Téléphone fermé', 'sans note : le motif seul');

console.log('\nB2. Portail expéditeur');
const puppeteer = (await import(process.env.PUPPETEER_CORE)).default;
const br = await puppeteer.launch({ executablePath: process.env.CHROME, headless: 'new', args: ['--no-sandbox'] });
const errs = [];
const p = await br.newPage();
await p.setViewport({ width: 1366, height: 900 });
p.on('pageerror', (e) => errs.push(e.message));
await p.goto(W + '/expediteur/login', { waitUntil: 'networkidle2' });
await p.type('input[type=email]', 'expediteur@bluestar.tn'); await p.type('input[type=password]', 'Exp123!');
await Promise.all([p.waitForNavigation({ waitUntil: 'networkidle2' }), p.keyboard.press('Enter')]);
await p.goto(`${W}/expediteur/colis/${rep.id}`, { waitUntil: 'networkidle2' });
await p.waitForSelector('[data-testid=message-livreur]', { timeout: 10000 }).catch(() => null);
const msg = await p.$eval('[data-testid=message-livreur-note]', (e) => e.textContent).catch(() => null);
ok(msg?.includes(NOTE) && msg.includes('Client absent'), 'fiche : « Message du livreur » avec motif et note', msg);
const res = await p.$eval('[data-testid=message-livreur-resultat]', (e) => e.textContent).catch(() => null);
ok(res === 'Reporté', 'fiche : résultat « Reporté » (plus « Passage effectué »)', res);
const tent = await p.$eval('[data-testid=tentative-note]', (e) => e.textContent).catch(() => null);
ok(tent?.includes(NOTE), 'tentatives : note du livreur lisible', tent);
if (SHOTS) await p.screenshot({ path: `${SHOTS}/61-fiche.png` });
await p.goto(`${W}/expediteur/colis?q=${rep.trackingNumber}`, { waitUntil: 'networkidle2' });
await sleep(1500);
const ligne = await p.$$eval('[data-testid=note-livreur-ligne]', (els) => els.map((e) => e.textContent));
ok(ligne.some((x) => x.includes(NOTE)), 'liste des colis : « Livreur : … » sous le statut', JSON.stringify(ligne));
if (SHOTS) await p.screenshot({ path: `${SHOTS}/61-liste.png` });
await p.setViewport({ width: 390, height: 844, isMobile: true });
await p.goto(`${W}/expediteur/colis/${rep.id}`, { waitUntil: 'networkidle2' });
await sleep(1200);
if (SHOTS) await p.screenshot({ path: `${SHOTS}/61-fiche-mobile.png` });
ok(errs.length === 0, 'aucune erreur JavaScript', errs.join(' | '));
await br.close();

console.log(`\n${pass} réussis, ${failures.length} échoués`);
if (failures.length) { for (const f of failures) console.log(`  - ${f}`); process.exit(1); }
