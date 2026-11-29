/* Formules des propriétés de carnet : calcul simple sur les autres colonnes.
   Même fichier pour le navigateur (calcul à l'affichage, hors connexion) et pour le serveur (contrôle à l'enregistrement).
   Syntaxe : {Nom de colonne}, nombres (3.5 ou 3,5), + - * / % ( ), comparaisons (> < >= <= = <>),
   fonctions séparées par « ; » : somme, moyenne, min, max, arrondi(x; décimales), abs, si(condition; alors; sinon). */
(function (root) {
  'use strict';
  var FUNCS = { somme: 1, moyenne: 1, min: 1, max: 1, arrondi: 1, abs: 1, si: 1 };

  function tokenize(src) {
    var t = [], i = 0, s = String(src || '');
    while (i < s.length) {
      var c = s[i];
      if (/\s/.test(c)) { i++; continue; }
      if (c === '{') {
        var j = s.indexOf('}', i);
        if (j < 0) throw new Error('Accolade « } » manquante.');
        var name = s.slice(i + 1, j).trim();
        if (!name) throw new Error('Nom de colonne vide entre accolades.');
        t.push({ k: 'ref', v: name }); i = j + 1; continue;
      }
      var m = /^\d+(?:[.,]\d+)?|^[.,]\d+/.exec(s.slice(i));
      if (m) { t.push({ k: 'num', v: parseFloat(m[0].replace(',', '.')) }); i += m[0].length; continue; }
      m = /^[A-Za-zÀ-ÿ_]+/.exec(s.slice(i));
      if (m) {
        var f = m[0].toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
        if (!FUNCS[f]) throw new Error('Fonction inconnue : ' + m[0] + '.');
        t.push({ k: 'fn', v: f }); i += m[0].length; continue;
      }
      m = /^(>=|<=|<>|!=|[-+*/%()><=;])/.exec(s.slice(i));
      if (m) { t.push({ k: 'op', v: m[0] === '!=' ? '<>' : m[0] }); i += m[0].length; continue; }
      throw new Error('Caractère non reconnu : « ' + c + ' ».');
    }
    return t;
  }

  // Analyse en arbre. Priorités : comparaison < + - < * / % < signe < parenthèses.
  function parse(src) {
    var t = tokenize(src), p = 0;
    if (!t.length) throw new Error('Formule vide.');
    var peek = function () { return t[p]; };
    var isOp = function (v) { return t[p] && t[p].k === 'op' && t[p].v === v; };
    var expect = function (v) { if (!isOp(v)) throw new Error('« ' + v + ' » attendu.'); p++; };
    function cmp() {
      var l = add();
      while (t[p] && t[p].k === 'op' && /^(>=|<=|<>|>|<|=)$/.test(t[p].v)) { var o = t[p++].v; l = { t: 'bin', o: o, l: l, r: add() }; }
      return l;
    }
    function add() {
      var l = mul();
      while (isOp('+') || isOp('-')) { var o = t[p++].v; l = { t: 'bin', o: o, l: l, r: mul() }; }
      return l;
    }
    function mul() {
      var l = unary();
      while (isOp('*') || isOp('/') || isOp('%')) { var o = t[p++].v; l = { t: 'bin', o: o, l: l, r: unary() }; }
      return l;
    }
    function unary() {
      if (isOp('-')) { p++; return { t: 'neg', x: unary() }; }
      if (isOp('+')) { p++; return unary(); }
      return atom();
    }
    function atom() {
      var k = peek();
      if (!k) throw new Error('Formule incomplète.');
      if (k.k === 'num') { p++; return { t: 'num', v: k.v }; }
      if (k.k === 'ref') { p++; return { t: 'ref', v: k.v }; }
      if (k.k === 'fn') {
        p++; expect('(');
        var args = [];
        if (!isOp(')')) { args.push(cmp()); while (isOp(';')) { p++; args.push(cmp()); } }
        expect(')');
        var n = args.length;
        if (k.v === 'si' && n !== 3) throw new Error('si() attend 3 valeurs : condition; alors; sinon.');
        if (k.v === 'arrondi' && (n < 1 || n > 2)) throw new Error('arrondi() attend 1 ou 2 valeurs.');
        if (k.v === 'abs' && n !== 1) throw new Error('abs() attend 1 valeur.');
        if (!n) throw new Error(k.v + '() attend au moins une valeur.');
        return { t: 'fn', f: k.v, a: args };
      }
      if (isOp('(')) { p++; var e = cmp(); expect(')'); return e; }
      throw new Error('Élément inattendu : « ' + k.v + ' ».');
    }
    var tree = cmp();
    if (p < t.length) throw new Error('Élément inattendu : « ' + t[p].v + ' ».');
    return tree;
  }

  function refs(tree, out) {
    out = out || [];
    if (tree.t === 'ref') out.push(tree.v);
    else if (tree.t === 'bin') { refs(tree.l, out); refs(tree.r, out); }
    else if (tree.t === 'neg') refs(tree.x, out);
    else if (tree.t === 'fn') tree.a.forEach(function (a) { refs(a, out); });
    return out;
  }

  // value(nom) renvoie un nombre (colonne vide : 0). Résultat : un nombre, ou null si le calcul est impossible (division par zéro…).
  function run(tree, value) {
    function ev(n) {
      switch (n.t) {
        case 'num': return n.v;
        case 'ref': { var v = value(n.v); return typeof v === 'number' && isFinite(v) ? v : 0; }
        case 'neg': { var x = ev(n.x); return x === null ? null : -x; }
        case 'bin': {
          var a = ev(n.l), b = ev(n.r);
          if (a === null || b === null) return null;
          switch (n.o) {
            case '+': return a + b;
            case '-': return a - b;
            case '*': return a * b;
            case '/': return b === 0 ? null : a / b;
            case '%': return b === 0 ? null : a % b;
            case '>': return a > b ? 1 : 0;
            case '<': return a < b ? 1 : 0;
            case '>=': return a >= b ? 1 : 0;
            case '<=': return a <= b ? 1 : 0;
            case '=': return a === b ? 1 : 0;
            case '<>': return a !== b ? 1 : 0;
          }
          return null;
        }
        case 'fn': {
          if (n.f === 'si') { var c = ev(n.a[0]); return c === null ? null : ev(n.a[c ? 1 : 2]); }
          var xs = n.a.map(ev);
          if (xs.some(function (y) { return y === null; })) return null;
          if (n.f === 'somme') return xs.reduce(function (s, y) { return s + y; }, 0);
          if (n.f === 'moyenne') return xs.reduce(function (s, y) { return s + y; }, 0) / xs.length;
          if (n.f === 'min') return Math.min.apply(null, xs);
          if (n.f === 'max') return Math.max.apply(null, xs);
          if (n.f === 'abs') return Math.abs(xs[0]);
          if (n.f === 'arrondi') { var d = Math.max(0, Math.min(6, Math.round(xs[1] || 0))), k = Math.pow(10, d); return Math.round(xs[0] * k) / k; }
        }
      }
      return null;
    }
    var r = ev(tree);
    return r === null || !isFinite(r) ? null : Math.round(r * 1e9) / 1e9;
  }

  // Cumul d'une liste de valeurs (totaux de colonne, cumul via relation).
  function aggregate(fn, nums) {
    if (fn === 'count') return nums.length;
    if (!nums.length) return fn === 'sum' ? 0 : null;
    var sum = nums.reduce(function (s, y) { return s + y; }, 0);
    var r = fn === 'avg' ? sum / nums.length : fn === 'min' ? Math.min.apply(null, nums) : fn === 'max' ? Math.max.apply(null, nums) : sum;
    return Math.round(r * 1e9) / 1e9;
  }

  var api = { parse: parse, refs: refs, run: run, aggregate: aggregate, AGG: ['sum', 'avg', 'min', 'max', 'count'] };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Formula = api;
})(typeof self !== 'undefined' ? self : this);
