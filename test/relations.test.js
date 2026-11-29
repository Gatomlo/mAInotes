// Colonnes Relation, Formule, Cumul et totaux : calcul partagé (public/js/formula.js) et enregistrement côté serveur.
const test = require('node:test');
const assert = require('node:assert');
const F = require('../public/js/formula.js');

const calc = (src, vars = {}) => F.run(F.parse(src), (n) => vars[n]);

test('formules : opérations, priorités, fonctions', () => {
  assert.strictEqual(calc('{Prix} * {Quantité}', { Prix: 12.5, 'Quantité': 4 }), 50);
  assert.strictEqual(calc('1 + 2 * 3'), 7);
  assert.strictEqual(calc('(1 + 2) * 3'), 9);
  assert.strictEqual(calc('-{A} + 10', { A: 4 }), 6);
  assert.strictEqual(calc('3,5 * 2'), 7);
  assert.strictEqual(calc('somme(1; 2; 3)'), 6);
  assert.strictEqual(calc('Moyenne(2; 4)'), 3);
  assert.strictEqual(calc('arrondi(10 / 3; 2)'), 3.33);
  assert.strictEqual(calc('max({A}; {B}; 5)', { A: 9, B: 1 }), 9);
  assert.strictEqual(calc('si({A} > 10; 1; 2)', { A: 11 }), 1);
  assert.strictEqual(calc('{Vide} + 1', {}), 1, 'colonne vide = 0');
  assert.strictEqual(calc('1 / 0'), null, 'division par zéro : pas de résultat');
  assert.strictEqual(calc('0.1 + 0.2'), 0.3, 'pas de bruit de virgule flottante');
});

test('formules : erreurs de syntaxe signalées', () => {
  for (const bad of ['', '1 +', '(1', 'toto(1)', '{A', '2 $ 3', 'si(1; 2)', '1 2']) assert.throws(() => F.parse(bad), bad);
  assert.deepStrictEqual(F.refs(F.parse('{A} + somme({B}; 2)')), ['A', 'B']);
});

test('cumuls : somme, moyenne, min, max, nombre', () => {
  assert.strictEqual(F.aggregate('sum', [1, 2.5]), 3.5);
  assert.strictEqual(F.aggregate('avg', [2, 4]), 3);
  assert.strictEqual(F.aggregate('min', [2, 4]), 2);
  assert.strictEqual(F.aggregate('max', [2, 4]), 4);
  assert.strictEqual(F.aggregate('count', [2, 4]), 2);
  assert.strictEqual(F.aggregate('sum', []), 0);
  assert.strictEqual(F.aggregate('avg', []), null);
});
