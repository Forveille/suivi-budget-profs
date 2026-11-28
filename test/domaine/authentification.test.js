import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  hacherMotDePasse, verifierMotDePasse, verifierForceMotDePasse,
  identifiantPropose, normaliserIdentifiant, evaluerBlocage, apresEchec,
  ECHECS_AVANT_BLOCAGE, DUREE_BLOCAGE_MINUTES, LONGUEUR_MINIMALE_MOT_DE_PASSE,
} from '../../src/domaine/authentification.js';

const MOT_DE_PASSE = 'un-mot-de-passe-solide';

function erreurDe(fonction) {
  try { fonction(); } catch (erreur) { return erreur; }
  assert.fail('une erreur était attendue');
}

test('les constantes ont les valeurs du cahier des charges', () => {
  assert.equal(ECHECS_AVANT_BLOCAGE, 5);
  assert.equal(DUREE_BLOCAGE_MINUTES, 15);
  assert.equal(LONGUEUR_MINIMALE_MOT_DE_PASSE, 12);
});

test('un mot de passe haché se vérifie, un autre non', async () => {
  const { motDePasseHache, sel } = await hacherMotDePasse(MOT_DE_PASSE);
  assert.equal(await verifierMotDePasse(MOT_DE_PASSE, motDePasseHache, sel), true);
  assert.equal(await verifierMotDePasse('un-autre-mot-de-passe', motDePasseHache, sel), false);
});

test('le sel fait 16 octets et le hachage 64 octets, en hexadécimal', async () => {
  const { motDePasseHache, sel } = await hacherMotDePasse(MOT_DE_PASSE);
  assert.match(sel, /^[0-9a-f]{32}$/);
  assert.match(motDePasseHache, /^[0-9a-f]{128}$/);
});

test('deux comptes au même mot de passe ont des sels et des hachages différents', async () => {
  const a = await hacherMotDePasse(MOT_DE_PASSE);
  const b = await hacherMotDePasse(MOT_DE_PASSE);
  assert.notEqual(a.sel, b.sel);
  assert.notEqual(a.motDePasseHache, b.motDePasseHache);
});

test('verifierMotDePasse rend false sans lever sur un hachage corrompu', async () => {
  const { motDePasseHache, sel } = await hacherMotDePasse(MOT_DE_PASSE);
  assert.equal(await verifierMotDePasse(MOT_DE_PASSE, 'pas-de-l-hexadecimal', sel), false);
  assert.equal(await verifierMotDePasse(MOT_DE_PASSE, motDePasseHache.slice(0, 20), sel), false);
  assert.equal(await verifierMotDePasse(MOT_DE_PASSE, '', sel), false);
  assert.equal(await verifierMotDePasse(MOT_DE_PASSE, motDePasseHache, 'zz'), false);
  assert.equal(await verifierMotDePasse(MOT_DE_PASSE, motDePasseHache, ''), false);
  assert.equal(await verifierMotDePasse(MOT_DE_PASSE, motDePasseHache, motDePasseHache), false);
});

test('verifierMotDePasse rend false sans lever sur une entrée qui n’est pas une chaîne', async () => {
  const { motDePasseHache, sel } = await hacherMotDePasse(MOT_DE_PASSE);
  assert.equal(await verifierMotDePasse(undefined, motDePasseHache, sel), false);
  assert.equal(await verifierMotDePasse(MOT_DE_PASSE, null, sel), false);
  assert.equal(await verifierMotDePasse(MOT_DE_PASSE, motDePasseHache, undefined), false);
  assert.equal(await verifierMotDePasse(12345, motDePasseHache, sel), false);
});

test('le hachage ne contient jamais le mot de passe en clair', async () => {
  const { motDePasseHache, sel } = await hacherMotDePasse(MOT_DE_PASSE);
  const clairEnHex = Buffer.from(MOT_DE_PASSE, 'utf8').toString('hex');
  for (const valeur of [motDePasseHache, sel]) {
    assert.ok(!valeur.includes(MOT_DE_PASSE));
    assert.ok(!valeur.includes(clairEnHex));
  }
});

test('hacherMotDePasse refuse une entrée qui n’est pas une chaîne', async () => {
  await assert.rejects(() => hacherMotDePasse(undefined), { statut: 400 });
});

test('verifierForceMotDePasse refuse sous douze caractères', () => {
  const erreur = erreurDe(() => verifierForceMotDePasse('onze-carac'.padEnd(11, 'x')));
  assert.equal(erreur.statut, 400);
  assert.doesNotMatch(erreur.message, /onze-carac/);
  assert.equal(erreurDe(() => verifierForceMotDePasse('')).statut, 400);
});

test('verifierForceMotDePasse accepte douze caractères, sans autre règle de composition', () => {
  assert.doesNotThrow(() => verifierForceMotDePasse('aaaaaaaaaaaa'));
  assert.doesNotThrow(() => verifierForceMotDePasse('111111111111'));
});

test('verifierForceMotDePasse refuse une entrée qui n’est pas une chaîne', () => {
  for (const valeur of [undefined, null, 123456789012, ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l']]) {
    assert.equal(erreurDe(() => verifierForceMotDePasse(valeur)).statut, 400);
  }
});

test('identifiantPropose développe œ et æ, qui ne se décomposent pas', () => {
  assert.equal(identifiantPropose('Claire', 'Cœur'), 'claire.coeur');
  assert.equal(identifiantPropose('Œdipe', 'Lætitia'), 'oedipe.laetitia');
  assert.equal(identifiantPropose('Æon', 'ŒIL'), 'aeon.oeil');
});

test('identifiantPropose translittère et met en minuscules', () => {
  assert.equal(identifiantPropose('Claire', 'Martin'), 'claire.martin');
  assert.equal(identifiantPropose('Ahmed', 'Benali Éric'), 'ahmed.benali-eric');
});

test('identifiantPropose retire les caractères de bord non alphanumériques', () => {
  assert.equal(identifiantPropose('  Zoé ', "D'Artagnan-"), 'zoe.d-artagnan');
});

test('normaliserIdentifiant est insensible à la casse et aux espaces de bord', () => {
  assert.equal(normaliserIdentifiant('  Claire.Martin '), 'claire.martin');
  assert.equal(normaliserIdentifiant('CLAIRE.MARTIN'), normaliserIdentifiant('claire.martin'));
});

test('apresEchec incrémente sans bloquer sous le seuil', () => {
  const maintenant = new Date('2026-01-01T10:00:00Z');
  assert.deepEqual(apresEchec({ echecsConsecutifs: 0 }, maintenant), { echecsConsecutifs: 1, bloqueJusqua: null });
  assert.deepEqual(apresEchec({ echecsConsecutifs: 3 }, maintenant), { echecsConsecutifs: 4, bloqueJusqua: null });
});

test('apresEchec bloque quinze minutes au cinquième échec consécutif', () => {
  const maintenant = new Date('2026-01-01T10:00:00Z');
  const etat = apresEchec({ echecsConsecutifs: 4 }, maintenant);
  assert.equal(etat.echecsConsecutifs, 0, 'le compteur repart de zéro avec la période de blocage');
  assert.deepEqual(etat.bloqueJusqua, new Date('2026-01-01T10:15:00Z'));
  assert.equal(maintenant.toISOString(), '2026-01-01T10:00:00.000Z');
});

test('apresEchec : le blocage réarme le compteur, donc le sixième échec après expiration ne reblocque pas', () => {
  const t0 = new Date('2026-01-01T10:00:00Z');
  const bloque = apresEchec({ echecsConsecutifs: 4 }, t0);
  assert.equal(bloque.echecsConsecutifs, 0, 'le blocage remet le compteur à zéro');
  assert.ok(bloque.bloqueJusqua);
  // Le compte est débloqué quinze minutes plus tard ; la faute de frappe suivante (la sixième) ne le bloque pas.
  const apres = new Date(t0.getTime() + 16 * 60 * 1000);
  assert.equal(evaluerBlocage({ echecsConsecutifs: bloque.echecsConsecutifs, bloqueJusqua: bloque.bloqueJusqua }, apres).bloque, false);
  assert.deepEqual(apresEchec({ echecsConsecutifs: bloque.echecsConsecutifs }, apres), { echecsConsecutifs: 1, bloqueJusqua: null });
});

test('evaluerBlocage rend bloque true tant que le délai n’est pas passé', () => {
  const bloqueJusqua = new Date('2026-01-01T10:15:00Z');
  const resultat = evaluerBlocage({ echecsConsecutifs: 5, bloqueJusqua }, new Date('2026-01-01T10:14:59Z'));
  assert.deepEqual(resultat, { bloque: true, bloqueJusqua });
});

test('evaluerBlocage rend bloque false une fois le délai passé, ou à l’instant exact', () => {
  const bloqueJusqua = new Date('2026-01-01T10:15:00Z');
  const sansBlocage = { bloque: false, bloqueJusqua: null };
  assert.deepEqual(evaluerBlocage({ echecsConsecutifs: 5, bloqueJusqua }, new Date('2026-01-01T10:15:00Z')), sansBlocage);
  assert.deepEqual(evaluerBlocage({ echecsConsecutifs: 5, bloqueJusqua }, new Date('2026-01-01T10:15:01Z')), sansBlocage);
});

test('evaluerBlocage rend bloque false quand bloqueJusqua est absent', () => {
  const maintenant = new Date('2026-01-01T10:00:00Z');
  const sansBlocage = { bloque: false, bloqueJusqua: null };
  assert.deepEqual(evaluerBlocage({ echecsConsecutifs: 2, bloqueJusqua: null }, maintenant), sansBlocage);
  assert.deepEqual(evaluerBlocage({ echecsConsecutifs: 2 }, maintenant), sansBlocage);
});
