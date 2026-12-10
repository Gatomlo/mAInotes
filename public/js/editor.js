/* Éditeur « tel qu'on le voit » : on écrit directement dans le texte mis en forme, sans syntaxe visible.
   Le format enregistré ne change pas (le texte actuel des notes) : le champ <textarea> d'origine reste caché et
   se met à jour à chaque frappe, donc l'enregistrement, l'IA, la recherche, les liens et le hors connexion sont inchangés.
   Convertisseurs : mdToEditHtml (texte → page éditable) et wMd (page éditable → texte). */
'use strict';

/* ---------- Texte → page éditable ---------- */
function wInline(t) {
  var keep = [];
  var hold = function (h) { keep.push(h); return '\u0001' + (keep.length - 1) + '\u0001'; };
  t = String(t || '');
  t = t.replace(/\[\[([^\[\]\n]{1,200})\]\]/g, function (m, x) { return hold('<span class="mention" contenteditable="false" data-t="' + esc(x) + '">' + esc(x) + '</span>'); });
  t = t.replace(/\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)/g, function (m, x, u) { return hold('<a href="' + esc(u) + '">' + esc(x) + '</a>'); });
  t = t.replace(/`([^`\n]+)`/g, function (m, x) { return hold('<code>' + esc(x) + '</code>'); });
  t = esc(t).replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>').replace(/~~([^~\n]+)~~/g, '<s>$1</s>')
    .replace(/(^|[\s(])\*([^*\s][^*\n]*?)\*(?=$|[\s.,;:!?)])/g, '$1<em>$2</em>');
  return t.replace(/\u0001(\d+)\u0001/g, function (m, i) { return keep[+i]; });
}
// Cellule de tableau : texte brut (les calculs « =… » gardent leur formule dans data-f).
function wCellHtml(tag, raw) {
  var f = raw.charAt(0) === '=';
  return '<' + tag + (f ? ' data-f="' + esc(raw) + '"' : '') + '>' + (f ? '' : wInline(raw)) + '</' + tag + '>';
}
function wTableHtml(rows, name) {
  var grid = rows.map(tableCells), head = false;
  if (grid.length > 1 && grid[1].every(function (c) { return /^:?-{2,}:?$/.test(c); })) { head = true; grid.splice(1, 1); }
  return '<table class="wtable"><caption>' + esc(name || '') + '</caption>' + grid.map(function (cells, r) {
    return '<tr>' + cells.map(function (c) { return wCellHtml(head && r === 0 ? 'th' : 'td', c); }).join('') + '</tr>';
  }).join('') + '</table>';
}
function mdToEditHtml(text) {
  var lines = String(text || '').split('\n'), out = '', list = '', tname = '', cols = false;
  var closeList = function () { if (list) { out += '</' + list + '>'; list = ''; } };
  var openList = function (k) { if (list !== k) { closeList(); out += '<' + k + '>'; list = k; } };
  for (var i = 0; i < lines.length; i++) {
    var line = lines[i], m;
    if (COL_OPEN.test(line.trim())) { closeList(); if (cols) out += '</div></div>'; out += '<div class="wcols"><div class="wcol">'; cols = true; continue; }
    if (COL_SEP.test(line.trim())) { closeList(); if (cols) out += '</div><div class="wcol">'; continue; }
    if (COL_END.test(line.trim())) { closeList(); if (cols) out += '</div></div>'; cols = false; continue; }
    if ((m = TODO_MARK.exec(line.trim()))) { var tdo = noteTodo(curId, m[1]); if (tdo) { closeList(); out += wTaskHtml(m[1], tdo.text, tdo.done); } continue; }
    if (TABLE_NAME.test(line) && TABLE_ROW.test(lines[i + 1] || '')) { tname = TABLE_NAME.exec(line)[1].trim(); continue; }
    if (TABLE_ROW.test(line)) {
      var rows = [];
      while (i < lines.length && TABLE_ROW.test(lines[i])) rows.push(lines[i++]);
      i--;
      closeList(); out += wTableHtml(rows, tname); tname = '';
    } else if ((m = /^(#{1,3}) (.*)$/.exec(line))) { closeList(); out += '<h' + m[1].length + '>' + wInline(m[2]) + '</h' + m[1].length + '>'; }
    else if ((m = /^[-*] (.*)$/.exec(line))) { openList('ul'); out += '<li>' + wInline(m[1]) + '</li>'; }
    else if ((m = /^\d+\. (.*)$/.exec(line))) { openList('ol'); out += '<li>' + wInline(m[1]) + '</li>'; }
    else if ((m = /^> ?(.*)$/.exec(line))) { closeList(); out += '<blockquote>' + wInline(m[1]) + '</blockquote>'; }
    else if (/^---$/.test(line)) { closeList(); out += '<hr>'; }
    else if (!line.trim()) { closeList(); out += '<p><br></p>'; }
    else { closeList(); out += '<p>' + wInline(line) + '</p>'; }
  }
  closeList();
  if (cols) out += '</div></div>';
  return out || '<p><br></p>';
}

/* ---------- Page éditable → texte ---------- */
function wInlineMd(node) {
  var s = '';
  node.childNodes.forEach(function (c) {
    if (c.nodeType === 3) { s += c.nodeValue.replace(/ /g, ' ').replace(/​/g, ''); return; }
    if (c.nodeType !== 1) return;
    var tag = c.tagName, inner;
    if (tag === 'BR') { s += '\n'; return; }
    if (tag === 'SPAN' && c.classList.contains('mention')) { s += '[[' + (c.dataset.t || c.textContent) + ']]'; return; }
    inner = wInlineMd(c);
    var st = c.style || {};
    var bold = tag === 'STRONG' || tag === 'B' || (+st.fontWeight >= 600 || st.fontWeight === 'bold');
    var ital = tag === 'EM' || tag === 'I' || st.fontStyle === 'italic';
    var strike = tag === 'S' || tag === 'STRIKE' || tag === 'DEL' || /line-through/.test(st.textDecoration || st.textDecorationLine || '');
    if (tag === 'CODE') { if (inner.trim()) s += '`' + inner.replace(/`/g, '') + '`'; else s += inner; return; }
    if (tag === 'A' && c.getAttribute('href')) { s += '[' + (inner || c.getAttribute('href')) + '](' + c.getAttribute('href') + ')'; return; }
    // Les espaces restent à l'extérieur des marques (« ** gras** » ne serait pas reconnu).
    var wrap = function (mk) { var lead = /^\s*/.exec(inner)[0], trail = /\s*$/.exec(inner)[0], core = inner.trim(); inner = core ? lead + mk + core + mk + trail : inner; };
    if (bold) wrap('**');
    if (ital) wrap('*');
    if (strike) wrap('~~');
    s += inner;
  });
  return s;
}
function wTableName(tb) { var c = tb.caption; return c ? c.textContent.replace(/[\s\u200b]+/g, ' ').trim() : ''; }
function wCellMd(td) { return wCellSrc(td).replace(/\|/g, '∣'); }
function wBlockMd(node, lines) {
  if (node.nodeType === 3) { var t = node.nodeValue.replace(/ /g, ' '); if (t.trim()) lines.push(t.trim()); return; }
  if (node.nodeType !== 1) return;
  var tag = node.tagName, m;
  if ((m = /^H([1-3])$/.exec(tag))) { lines.push('#'.repeat(+m[1]) + ' ' + wInlineMd(node).replace(/\n/g, ' ').trim()); return; }
  if (tag === 'HR') { lines.push('---'); return; }
  if (tag === 'BLOCKQUOTE') { wInlineMd(node).split('\n').forEach(function (l) { lines.push('> ' + l.trim()); }); return; }
  if (tag === 'UL' || tag === 'OL') {
    var k = 0;
    node.childNodes.forEach(function (li) {
      if (li.tagName !== 'LI') return;
      k++;
      var own = document.createElement('div');
      li.childNodes.forEach(function (c) { if (!(c.nodeType === 1 && /^(UL|OL)$/.test(c.tagName))) own.appendChild(c.cloneNode(true)); });
      lines.push((tag === 'UL' ? '- ' : k + '. ') + wInlineMd(own).replace(/\n/g, ' ').trim());
      li.childNodes.forEach(function (c) { if (c.nodeType === 1 && /^(UL|OL)$/.test(c.tagName)) wBlockMd(c, lines); });
    });
    return;
  }
  if (tag === 'DIV' && node.classList.contains('wtask')) {
    var wtx = node.querySelector('.wttx');
    if (node.dataset.new !== '1' || (wtx && wtx.textContent.trim())) lines.push('{{tâche:' + node.dataset.tid + '}}');
    return;
  }
  if (tag === 'DIV' && node.classList.contains('wcols')) {
    lines.push('{{colonnes}}');
    Array.prototype.forEach.call(node.children, function (col, i) {
      if (i) lines.push('{{|}}');
      col.childNodes.forEach(function (c) { wBlockMd(c, lines); });
    });
    lines.push('{{/colonnes}}');
    return;
  }
  if (tag === 'TABLE') {
    var rows = Array.prototype.slice.call(node.rows), head = rows.length && rows[0].cells.length && rows[0].cells[0].tagName === 'TH';
    var nm = wTableName(node);
    if (nm) lines.push('▦ ' + nm);
    rows.forEach(function (r, i) {
      var cells = Array.prototype.slice.call(r.cells).map(wCellMd);
      lines.push('| ' + cells.join(' | ') + ' |');
      if (head && i === 0) lines.push('|' + cells.map(function () { return ' --- |'; }).join(''));
    });
    return;
  }
  if (tag === 'DIV' || tag === 'P' || tag === 'SECTION') {
    var hasBlock = Array.prototype.some.call(node.children, function (c) { return /^(H[1-3]|UL|OL|TABLE|HR|BLOCKQUOTE|DIV|P)$/.test(c.tagName); });
    if (hasBlock) { node.childNodes.forEach(function (c) { wBlockMd(c, lines); }); return; }
    var txt = wInlineMd(node);
    if (txt.slice(-1) === '\n') txt = txt.slice(0, -1); // le <br> de fin d'un paragraphe vide n'est pas une ligne en plus
    txt.split('\n').forEach(function (l) { lines.push(l.replace(/\s+$/, '')); });
    return;
  }
  lines.push(wInlineMd(node).trim());
}
function wMd(root) {
  var lines = [];
  root.childNodes.forEach(function (n) { wBlockMd(n, lines); });
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  return lines.join('\n');
}

/* ---------- Tableaux : calculs et rangées ---------- */
// Une formule reste une formule même si la cellule est en gras, italique… (« **=A2+B2** » vaut « =A2+B2 »).
function wUnmark(r) { var m = /^(?:\*\*|\*|~~|`)+\s*(=[^]*?)\s*(?:\*\*|\*|~~|`)+$/.exec(r); return m ? m[1] : r; }
// Texte source d'une cellule. Une cellule calculée garde sa formule (data-f) et le résultat affiché (data-d) : si le texte
// affiché n'est plus ce résultat, la personne a écrit par-dessus et c'est le texte à l'écran qui compte.
function wCellSrc(td) {
  var kept = td.dataset.f && (td.dataset.d === undefined || td.textContent === td.dataset.d);
  return wUnmark((kept ? td.dataset.f : wInlineMd(td)).replace(/\s*\n\s*/g, ' ').trim());
}
function wRaw(td) { return wCellSrc(td); }
// Recalcule les cellules « =… » (sauf celle qu'on est en train de modifier).
function wInfo(root) {
  return Array.prototype.map.call(root.querySelectorAll('table'), function (tb) {
    var rows = Array.prototype.slice.call(tb.rows);
    var head = !!(rows.length && rows[0].cells.length && rows[0].cells[0].tagName === 'TH');
    return { rows: rows, head: head, name: wTableName(tb), grid: rows.map(function (r) { return Array.prototype.slice.call(r.cells).map(wRaw); }) };
  });
}
// Aperçu en direct d'une formule en cours d'écriture : résultat, et valeur lue dans chaque cellule citée.
function wPreview(root, cell) {
  var info = wInfo(root), env = tableEnv(info), tb = cell.closest('table');
  var ti = Array.prototype.indexOf.call(root.querySelectorAll('table'), tb), r = Array.prototype.indexOf.call(tb.rows, cell.parentNode), c = cell.cellIndex;
  var raw = info[ti].grid[r][c];
  if (raw.charAt(0) !== '=' || raw.length < 2) return '';
  var res = env(ti, c, r), parts = [], re = /(?:T(\d+)|\[([^\]\n]+)\])?\.?\b([A-Z])(\d+)\b/g, m;
  var seen = {};
  while ((m = re.exec(raw.slice(1)))) {
    var t = ti;
    if (m[1]) t = +m[1] - 1;
    else if (m[2]) { t = -1; info.forEach(function (x, k) { if (t < 0 && x.name && x.name.toLowerCase() === m[2].trim().toLowerCase()) t = k; }); }
    var label = (m[2] ? '[' + m[2] + '].' : m[1] ? 'T' + m[1] + '.' : '') + m[3] + m[4];
    if (seen[label]) continue; seen[label] = 1;
    if (t < 0 || !info[t]) { parts.push(label + ' : tableau introuvable'); continue; }
    var v = env.value(t, m[3].charCodeAt(0) - 65, +m[4] - 1);
    parts.push(label + ' = ' + (v === null ? 'pas un nombre' : fmtTableNum(v)));
  }
  return 'Résultat : ' + (res === null ? '' : res) + (parts.length ? ' (' + parts.join(' ; ') + ')' : '');
}
function wCalc(root) {
  var info = wInfo(root);
  var env = tableEnv(info);
  info.forEach(function (it, ti) {
    var cap = root.querySelectorAll('table')[ti].caption;
    if (cap && !it.name && cap.firstChild && document.activeElement !== cap) cap.innerHTML = '';
    var rows = it.rows, grid = it.grid, calc = tableEval(grid, it.head, env, ti);
    rows.forEach(function (r, ri) {
      Array.prototype.forEach.call(r.cells, function (td, ci) {
        var active = document.activeElement === td || td.contains(document.getSelection().anchorNode);
        var raw = grid[ri][ci];
        if (raw.charAt(0) === '=' && !active) {
          td.dataset.f = raw;
          var v = calc(ci, ri);
          if (td.textContent !== v) td.textContent = v;
          td.dataset.d = v;
          td.classList.add('num');
        } else {
          if (!active) { delete td.dataset.f; delete td.dataset.d; }
          td.classList.toggle('num', raw.charAt(0) === '=' || tableNum(raw) !== null);
        }
      });
    });
  });
}
// Le bloc de colonnes où se trouve le curseur.
function wColsOf(root) {
  var sel = document.getSelection(), n = sel && sel.anchorNode;
  if (!n) return null;
  if (n.nodeType === 3) n = n.parentNode;
  var g = n.closest ? n.closest('.wcols') : null;
  return g && root.contains(g) ? g : null;
}
function wCell(root) {
  var sel = document.getSelection();
  var n = sel && sel.anchorNode;
  if (!n) return null;
  if (n.nodeType === 3) n = n.parentNode;
  var c = n.closest ? n.closest('td,th') : null;
  return c && root.contains(c) ? c : null;
}
function wNewCell(tag) { var c = document.createElement(tag || 'td'); c.innerHTML = '<br>'; return c; }
var wTable = {
  row: function (c, after) {
    var tr = c.parentNode, nr = document.createElement('tr');
    Array.prototype.forEach.call(tr.cells, function () { nr.appendChild(wNewCell('td')); });
    tr.parentNode.insertBefore(nr, after === false ? tr : tr.nextSibling);
    return nr.cells[Math.min(c.cellIndex, nr.cells.length - 1)];
  },
  col: function (c) {
    var i = c.cellIndex, t = c.closest('table');
    Array.prototype.forEach.call(t.rows, function (r) { var nc = wNewCell(r.cells[i] && r.cells[i].tagName === 'TH' ? 'th' : 'td'); r.insertBefore(nc, r.cells[i + 1] || null); });
    return c.parentNode.cells[i + 1];
  },
  delRow: function (c) {
    var t = c.closest('table');
    if (t.rows.length <= 1) { t.remove(); return null; }
    var tr = c.parentNode, next = tr.nextElementSibling || tr.previousElementSibling, i = c.cellIndex;
    tr.remove();
    return next.cells[Math.min(i, next.cells.length - 1)];
  },
  // Trie les rangées de données selon la colonne de la cellule (nombres ou texte) ; un second appel inverse l'ordre.
  // Les rangées de calcul (« Total ») restent en bas.
  sort: function (c) {
    var t = c.closest('table'), i = c.cellIndex, rows = Array.prototype.slice.call(t.rows);
    var head = rows.length && rows[0].cells[0] && rows[0].cells[0].tagName === 'TH';
    var body = rows.slice(head ? 1 : 0), parent = body.length ? body[0].parentNode : null;
    var isCalc = function (r) { return Array.prototype.some.call(r.cells, function (x) { return wRaw(x).charAt(0) === '='; }); };
    var data = body.filter(function (r) { return !isCalc(r); }), calc = body.filter(isCalc);
    var desc = t.dataset.sort === i + ':asc';
    var key = function (r) { var x = r.cells[i] ? wRaw(r.cells[i]) : ''; var n = tableNum(x); return n !== null ? n : x.toLowerCase(); };
    data.sort(function (a, b) {
      var x = key(a), y = key(b), r = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'fr', { numeric: true });
      return desc ? -r : r;
    });
    t.dataset.sort = i + ':' + (desc ? 'desc' : 'asc');
    if (parent) data.concat(calc).forEach(function (r) { parent.appendChild(r); });
    return c;
  },
  // Ajoute (ou retrouve) une rangée « Total » : une somme sous chaque colonne de nombres.
  total: function (c) {
    var t = c.closest('table'), rows = Array.prototype.slice.call(t.rows);
    var head = rows.length && rows[0].cells[0] && rows[0].cells[0].tagName === 'TH';
    var data = rows.slice(head ? 1 : 0).filter(function (r) { return !Array.prototype.some.call(r.cells, function (x) { return wRaw(x).charAt(0) === '='; }); });
    var ex = rows.filter(function (r) { return /^total$/i.test(wRaw(r.cells[0])); })[0];
    if (ex) return ex.cells[ex.cells.length - 1];
    var last = rows[rows.length - 1], nr = document.createElement('tr');
    Array.prototype.forEach.call(last.cells, function (x, j) {
      var nums = data.filter(function (r) { return r.cells[j] && tableNum(wRaw(r.cells[j])) !== null; }).length;
      var td = wNewCell('td');
      if (j === 0 && !(data.length && nums * 2 >= data.length)) td.innerHTML = '<strong>Total</strong>';
      else if (nums && nums * 2 >= data.length) { td.dataset.f = '=somme(' + tableColName(j) + ')'; td.textContent = td.dataset.f; }
      nr.appendChild(td);
    });
    last.parentNode.appendChild(nr);
    return nr.cells[nr.cells.length - 1];
  },
  // Met la colonne au format choisi (nombre, %, devise, unité, date) ; la valeur reste lisible par les calculs.
  format: function (c, kind) {
    var t = c.closest('table'), i = c.cellIndex, rows = Array.prototype.slice.call(t.rows);
    var head = rows.length && rows[0].cells[0] && rows[0].cells[0].tagName === 'TH';
    var unit = '';
    if (kind === 'unit') { unit = (window.prompt('Unité à afficher après les nombres (ex. kg, km, h)', '') || '').trim(); if (!unit) return c; }
    var cells = rows.slice(head ? 1 : 0).map(function (r) { return r.cells[i]; }).filter(function (x) { return x && wRaw(x).charAt(0) !== '='; });
    cells.forEach(function (x) {
      var raw = x.textContent.trim();
      if (!raw) return;
      if (kind === 'date') {
        var m = /^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})$/.exec(raw), iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw), d, mo, y;
        if (iso) { y = iso[1]; mo = iso[2]; d = iso[3]; } else if (m) { d = m[1]; mo = m[2]; y = m[3].length === 2 ? '20' + m[3] : m[3]; } else return;
        x.textContent = ('0' + d).slice(-2) + '/' + ('0' + mo).slice(-2) + '/' + y;
        return;
      }
      var v = tableNum(raw);
      if (v === null) return;
      var txt = String(v).replace('.', ',');
      var dec = { n0: 0, n1: 1, n2: 2 }[kind];
      if (dec !== undefined) txt = v.toFixed(dec).replace('.', ',');
      else if (kind === 'eur') txt = v.toFixed(2).replace('.', ',') + ' €';
      else if (kind === 'usd') txt = v.toFixed(2).replace('.', ',') + ' $';
      else if (kind === 'gbp') txt = v.toFixed(2).replace('.', ',') + ' £';
      else if (kind === 'chf') txt = v.toFixed(2).replace('.', ',') + ' CHF';
      else if (kind === 'pct') txt += ' %';
      else if (kind === 'unit') txt += ' ' + unit;
      x.textContent = txt;
    });
    return c;
  },
  delCol: function (c) {
    var t = c.closest('table'), i = c.cellIndex;
    if (t.rows[0].cells.length <= 1) { t.remove(); return null; }
    Array.prototype.forEach.call(t.rows, function (r) { if (r.cells[i]) r.cells[i].remove(); });
    return c.parentNode.cells[Math.min(i, c.parentNode.cells.length - 1)];
  }
};
function wSnapPush(root, before) {
  if (before === root.innerHTML) return;
  (root._snaps = root._snaps || []).push({ before: before, after: root.innerHTML });
  if (root._snaps.length > 30) root._snaps.shift();
}
function wPlace(el) { if (!el) return; var r = document.createRange(); r.selectNodeContents(el); r.collapse(false); var s = document.getSelection(); s.removeAllRanges(); s.addRange(r); }
function wSelectAll(el) { var r = document.createRange(); r.selectNodeContents(el); var s = document.getSelection(); s.removeAllRanges(); s.addRange(r); }

/* ---------- Montage de l'éditeur ---------- */
var wRange = null; // dernière sélection dans l'éditeur (le menu « Lier une note » la retrouve)
function wOf(target) { return target ? $('#w-' + target) : null; }
// Un bloc ne contient jamais un autre bloc (le navigateur imbrique parfois une liste dans un paragraphe).
function wFlatten(root) {
  var sel = document.getSelection(), a = sel.anchorNode, ao = sel.anchorOffset, moved = false;
  Array.prototype.slice.call(root.querySelectorAll('p,div')).forEach(function (el) {
    if (!el.parentNode || el === root || (el.classList && (el.classList.contains('wcols') || el.classList.contains('wcol')))) return;
    var nested = Array.prototype.some.call(el.children, function (c) { return /^(UL|OL|P|DIV|H[1-3]|TABLE|BLOCKQUOTE|HR)$/.test(c.tagName); });
    if (!nested) return;
    while (el.firstChild) el.parentNode.insertBefore(el.firstChild, el);
    el.remove(); moved = true;
  });
  if (moved && a && root.contains(a)) { try { sel.collapse(a, ao); } catch (e) { /* rien */ } }
}
function wIsBlockObj(el) { return /^(TABLE|HR)$/.test(el.tagName) || (el.classList && (el.classList.contains('wtask') || el.classList.contains('wcols'))); }
function wEnds(root) {
  wFlatten(root);
  // Un paragraphe avant et après un tableau ou un séparateur : sans lui, le curseur ne peut pas s'y placer.
  var fix = function (box) {
    var first = box.firstElementChild, last;
    if (!first || wIsBlockObj(first)) box.insertAdjacentHTML('afterbegin', '<p><br></p>');
    last = box.lastElementChild;
    if (!last || wIsBlockObj(last)) box.insertAdjacentHTML('beforeend', '<p><br></p>');
  };
  // Un bloc « colonnes » compte 2 ou 3 colonnes ; s'il n'en reste qu'une (ou aucune), son contenu revient dans la page.
  Array.prototype.slice.call(root.querySelectorAll('.wcols')).forEach(function (g) {
    Array.prototype.slice.call(g.childNodes).forEach(function (c) { if (!(c.nodeType === 1 && c.classList.contains('wcol'))) c.remove(); });
    if (g.children.length < 2) { wColsUnwrap(g); return; }
    Array.prototype.forEach.call(g.children, fix);
  });
  fix(root);
}
// Défait un bloc de colonnes : le contenu de chaque colonne se suit dans la page.
function wColsUnwrap(g) {
  Array.prototype.slice.call(g.children).forEach(function (col) {
    while (col.firstChild) g.parentNode.insertBefore(col.firstChild, g);
  });
  g.remove();
}
function wSync(target) {
  var root = wOf(target), ta = $('#' + target);
  if (!root || !ta) return;
  ta.value = wMd(root);
  var tp = target === 'ntext' ? document.querySelector('.tpls') : null;
  if (tp) tp.hidden = !!ta.value.trim(); // les modèles ne sont proposés que sur une page vide
  if (target === 'ntext' && typeof add !== 'undefined' && add && add.read === null) { var rb = $('#addread'); if (rb) rb.checked = hasLink(ta.value); }
}
function wInit(target) {
  var ta = $('#' + target);
  if (!ta || wOf(target)) return;
  var d = document.createElement('div');
  d.id = 'w-' + target;
  d.className = 'wedit readtext rich';
  d.contentEditable = 'true';
  d.setAttribute('role', 'textbox');
  d.setAttribute('aria-multiline', 'true');
  d.setAttribute('aria-label', target === 'ntext' ? 'Votre note' : 'Texte');
  d.setAttribute('data-target', target);
  d.dataset.placeholder = target === 'ntext' ? 'Écrivez librement…' : '';
  d.innerHTML = mdToEditHtml(ta.value);
  wEnds(d); wCalc(d);
  var bar = document.createElement('div');
  bar.className = 'wtbar'; bar.id = 'wtb-' + target; bar.hidden = true;
  bar.setAttribute('role', 'toolbar'); bar.setAttribute('aria-label', 'Tableau');
  var wb = function (a, ico, label, title) { return '<button type="button" data-a="' + a + '" data-target="' + target + '" aria-label="' + (title || label) + '" title="' + (title || label) + '"><span class="bi">' + ico + '</span><span class="bt">' + label + '</span></button>'; };
  bar.innerHTML = '<div class="bgrp">' + wb('wt-row', '＋═', 'Ligne', 'Ajouter une ligne') + wb('wt-col', '＋║', 'Colonne', 'Ajouter une colonne') + wb('wt-delrow', '－═', 'Ligne', 'Supprimer la ligne') + wb('wt-delcol', '－║', 'Colonne', 'Supprimer la colonne') + '</div>' +
    '<div class="bgrp">' + wb('wt-calc', 'ƒ', 'Calcul', 'Écrire un calcul dans la cellule') + wb('wt-sort', '↕', 'Trier', 'Trier selon cette colonne') + wb('wt-total', 'Σ', 'Total', 'Ajouter une ligne de total') + '<select class="wtfmt" data-target="' + target + '" aria-label="Format de la colonne" title="Format des valeurs de la colonne"><option value="">Format…</option><option value="none">Brut (sans format)</option><option value="n0">Nombre 0 décimale</option><option value="n1">Nombre 1 décimale</option><option value="n2">Nombre 2 décimales</option><option value="pct">Pourcentage %</option><option value="eur">Euro €</option><option value="usd">Dollar $</option><option value="gbp">Livre £</option><option value="chf">Franc suisse CHF</option><option value="unit">Unité (kg, km…)</option><option value="date">Date jj/mm/aaaa</option></select>' + '</div>' +
    '<div class="bgrp danger">' + wb('wt-del', '🗑', 'Supprimer', 'Supprimer le tableau') + '</div>' +
    '<span class="wthint" hidden>Cliquez sur les cellules à utiliser (ou glissez pour une plage), tapez + − * / entre elles, puis quittez la cellule.</span>';
  var cbar = document.createElement('div');
  cbar.className = 'wtbar wcbar'; cbar.id = 'wcb-' + target; cbar.hidden = true;
  cbar.setAttribute('role', 'toolbar'); cbar.setAttribute('aria-label', 'Colonnes');
  cbar.innerHTML = '<div class="bgrp">' + wb('wc-add', '＋', 'Colonne', 'Ajouter une colonne (3 au plus)') + wb('wc-del', '－', 'Colonne', 'Retirer la dernière colonne (son contenu passe dans la précédente)') + '</div>' +
    '<div class="bgrp">' + wb('wc-undo', '▤', 'Dissocier', 'Dissocier : remettre le contenu les uns sous les autres') + '</div>' +
    '<div class="bgrp danger">' + wb('wc-rm', '🗑', 'Supprimer', 'Supprimer les colonnes et leur contenu') + '</div>';
  ta.style.display = 'none';
  ta.parentNode.insertBefore(bar, ta);
  ta.parentNode.insertBefore(cbar, ta);
  ta.parentNode.insertBefore(d, ta);
  try { document.execCommand('defaultParagraphSeparator', false, 'p'); } catch (e) { /* rien */ }
  if (ta.hasAttribute('autofocus')) d.focus();
}
function wFocusEnd(target) { var d = wOf(target); if (d) { d.focus(); wPlace(d.lastElementChild); } }

/* ---------- Mise en forme ---------- */
function wBlockOf(root) {
  var sel = document.getSelection(), n = sel && sel.anchorNode;
  while (n && n.parentNode !== root && !(n.parentNode && n.parentNode.classList && n.parentNode.classList.contains('wcol'))) n = n.parentNode;
  return n && n.nodeType === 1 ? n : null;
}
function wClearSlash(root) {
  var b = wBlockOf(root);
  if (b && b.textContent.trim() === '/') { b.innerHTML = '<br>'; wPlace(b); }
}
var wActs = {
  blk: function (el, tg) {
    var root = wOf(tg);
    root.focus();
    if (wInTask()) return;
    var m = $('#slashm-' + tg); if (m) m.hidden = true;
    wClearSlash(root);
    var k = el.dataset.id, b = wBlockOf(root), tag = b ? b.tagName : '';
    if (k === 'ul') document.execCommand('insertUnorderedList');
    else if (k === 'ol') document.execCommand('insertOrderedList');
    else if (k === 'hr') { document.execCommand('insertHorizontalRule'); wEnds(root); }
    else {
      var want = k === 'q' ? 'BLOCKQUOTE' : k.toUpperCase();
      if (tag === 'UL' || tag === 'OL') document.execCommand(tag === 'UL' ? 'insertUnorderedList' : 'insertOrderedList');
      document.execCommand('formatBlock', false, tag === want ? 'p' : want.toLowerCase());
    }
    wAfter(tg);
  },
  undo: function (el, tg) {
    var root = wOf(tg);
    root.focus();
    // Une action de tableau/colonnes (ajout, suppression…) n'est pas connue du navigateur : on la défait nous-mêmes.
    var sn = root._snaps && root._snaps[root._snaps.length - 1];
    if (sn && root.innerHTML === sn.after) {
      root._snaps.pop();
      root.innerHTML = sn.before;
      wPlace(root.querySelector('td,th') || root);
    } else document.execCommand('undo');
    wAfter(tg);
  },
  fmt: function (el, tg) {
    var root = wOf(tg), k = el.dataset.id;
    root.focus();
    if (wInTask()) return;
    if (k === 'b') document.execCommand('bold');
    else if (k === 'i') document.execCommand('italic');
    else if (k === 's') document.execCommand('strikeThrough');
    else if (k === 'c') {
      var sel = document.getSelection(), n = sel.anchorNode && (sel.anchorNode.nodeType === 3 ? sel.anchorNode.parentNode : sel.anchorNode), c = n && n.closest ? n.closest('code') : null;
      if (c && root.contains(c)) { c.replaceWith.apply(c, Array.prototype.slice.call(c.childNodes)); }
      else { var t = sel.toString() || 'code'; document.execCommand('insertHTML', false, '<code>' + esc(t) + '</code>&#8203;'); }
    } else if (k === 'l') {
      var url = prompt('Adresse du lien (https://…)', 'https://');
      if (url && /^https?:\/\//i.test(url.trim())) {
        if (document.getSelection().isCollapsed) document.execCommand('insertHTML', false, '<a href="' + esc(url.trim()) + '">' + esc(url.trim()) + '</a>&nbsp;');
        else document.execCommand('createLink', false, url.trim());
      }
    }
    wAfter(tg);
  },
  'table-ins': function (el, tg) {
    var root = wOf(tg);
    root.focus();
    var m = $('#slashm-' + tg); if (m) m.hidden = true;
    wClearSlash(root);
    if (wRange) { var s = document.getSelection(); s.removeAllRanges(); s.addRange(wRange); }
    var tpl = wTableHtml(['| Date | Achat | Montant |', '| --- | --- | --- |', '|  |  |  |', '|  |  |  |', '| **Total** |  | =somme(C) |']);
    var b = wBlockOf(root);
    if (b && b.textContent.trim()) { b.insertAdjacentHTML('afterend', tpl); } else if (b) { b.insertAdjacentHTML('beforebegin', tpl); } else root.insertAdjacentHTML('beforeend', tpl);
    wEnds(root); wCalc(root);
    var tb = root.querySelector('table:last-of-type') || root.querySelector('table');
    var first = root.querySelector('table tr:nth-child(2) td');
    wPlace(first); if (first) first.focus && first.focus();
    wAfter(tg);
  },
  'cols-ins': function (el, tg) {
    var root = wOf(tg);
    root.focus();
    if (wInTask()) return;
    var m = $('#slashm-' + tg); if (m) m.hidden = true;
    wClearSlash(root);
    if (wRange && root.contains(wRange.startContainer)) { var s = document.getSelection(); s.removeAllRanges(); s.addRange(wRange); }
    var b = wBlockOf(root);
    if (b && b.closest('.wcol')) { toast('Pas de colonnes dans une colonne.'); return; }
    var n = +el.dataset.id === 3 ? 3 : 2, h = '<div class="wcols">', k;
    for (k = 0; k < n; k++) h += '<div class="wcol"><p><br></p></div>';
    h += '</div>';
    if (b && b.textContent.trim()) b.insertAdjacentHTML('afterend', h); else if (b) b.insertAdjacentHTML('beforebegin', h); else root.insertAdjacentHTML('beforeend', h);
    wEnds(root);
    var gs = root.querySelectorAll('.wcols'), g = gs[gs.length - 1];
    // le bloc inséré est celui qui touche le paragraphe du curseur
    if (b) { var sib = b.nextElementSibling && b.nextElementSibling.classList.contains('wcols') ? b.nextElementSibling : (b.previousElementSibling && b.previousElementSibling.classList.contains('wcols') ? b.previousElementSibling : null); if (sib) g = sib; }
    if (g) wPlace(g.firstElementChild.firstElementChild);
    wAfter(tg);
  },
  'mention-ins': function (el, tg) {
    var n = noteById(el.dataset.id), root = wOf(tg);
    if (!n || !root) return;
    root.focus();
    var title = n.title.replace(/[\[\]]/g, '');
    var sp = document.createElement('span');
    sp.className = 'mention'; sp.contentEditable = 'false'; sp.dataset.t = title; sp.textContent = title;
    var after = document.createTextNode('\u00a0');
    var sel = document.getSelection(), r = wRange && root.contains(wRange.startContainer) ? wRange.cloneRange() : null;
    if (!r) { r = document.createRange(); r.selectNodeContents(root.lastElementChild || root); r.collapse(false); }
    r.deleteContents();
    r.insertNode(after); r.insertNode(sp);
    r.setStartAfter(after); r.collapse(true);
    sel.removeAllRanges(); sel.addRange(r);
    var mb = $('#mbox'); if (mb) mb.hidden = true;
    wAfter(tg);
  }
};
function wAfter(tg) { var root = wOf(tg); if (!root) return; wEnds(root); wCalc(root); wSync(tg); wUi(root); if (typeof scheduleAuto === 'function') scheduleAuto(); }
// Barre « tableau » : visible seulement quand le curseur est dans un tableau.
function wUi(root) {
  var bar = $('#wtb-' + root.dataset.target);
  if (!bar) return;
  var wc = wCell(root);
  bar.hidden = !wc;
  var hint = bar.querySelector('.wthint');
  if (hint) {
    var isF = !!(wc && wc.tagName === 'TD' && wc.textContent.charAt(0) === '=');
    hint.hidden = !isF;
    if (isF) {
      var pv = ''; try { pv = wPreview(root, wc); } catch (e) { /* rien */ }
      hint.innerHTML = 'Cliquez sur les cellules à utiliser (ou glissez pour une plage), tapez + − * / entre elles, puis quittez la cellule.' + (pv ? '<br><b>' + esc(pv) + '</b>' : '');
    }
  }
  var cb = $('#wcb-' + root.dataset.target), inCol = !!wColsOf(root);
  if (cb) {
    cb.hidden = !inCol;
    var bt2 = bar.previousElementSibling;
    if (inCol && bt2 && bt2.classList.contains('btools')) cb.style.top = ((parseFloat(getComputedStyle(bt2).top) || 0) + bt2.offsetHeight) + 'px';
    var addB = cb.querySelector('[data-a="wc-add"]'), g0 = wColsOf(root);
    if (addB) addB.disabled = !!(g0 && g0.children.length >= 3);
  }
  root.classList.toggle('wf-on', !!wFormulaCell(root));
  // La barre du tableau se colle juste sous la barre de mise en forme quand on défile.
  var bt = bar.previousElementSibling;
  if (!bar.hidden && bt && bt.classList.contains('btools')) bar.style.top = ((parseFloat(getComputedStyle(bt).top) || 0) + bt.offsetHeight) + 'px';
}

/* ---------- Menu des formules : s'ouvre quand on tape « = » au début d'une cellule ---------- */
var WF = [
  ['somme', 'somme(#)', 'Additionne toute la colonne'],
  ['moyenne', 'moyenne(#)', 'Moyenne de la colonne'],
  ['min', 'min(#)', 'Plus petite valeur de la colonne'],
  ['max', 'max(#)', 'Plus grande valeur de la colonne'],
  ['arrondi', 'arrondi(#2; 2)', 'Arrondit une cellule (2 décimales)'],
  ['abs', 'abs(#2)', 'Valeur sans le signe − '],
  ['si', 'si(#2>0; 1; 0)', 'Une valeur ou une autre selon une condition']
];
var wfOn = null, wfI = 0, wfItems = [];
function wfHide() { var m = $('#wfm'); if (m) m.hidden = true; wfOn = null; }
function wfShow(root, cell) {
  var txt = cell.textContent.trim();
  var q = /^=([A-Za-zÀ-ÿ]*)$/.exec(txt);
  // « = » seul : pas de menu, il recouvrirait les cellules à choisir (l'aide sous la barre du tableau suffit).
  if (!q || !q[1]) { wfHide(); return; }
  var col = String.fromCharCode(65 + cell.cellIndex), key = q[1].toLowerCase();
  wfItems = WF.filter(function (f) { return !key || f[0].indexOf(key) === 0; });
  if (!wfItems.length) { wfHide(); return; }
  var m = $('#wfm');
  if (!m) { m = document.createElement('div'); m.id = 'wfm'; m.className = 'wfm'; m.setAttribute('role', 'listbox'); m.setAttribute('aria-label', 'Formules'); document.body.appendChild(m); }
  wfI = Math.min(wfI, wfItems.length - 1);
  m.innerHTML = wfItems.map(function (f, i) {
    var t = f[1].replace(/#/g, col);
    return '<button type="button" role="option" data-a="wf-pick" data-i="' + i + '" aria-selected="' + (i === wfI) + '"><b>=' + esc(t) + '</b><small>' + esc(f[2]) + '</small></button>';
  }).join('') + '<div class="wfm-h">Colonnes A, B, C… · lignes 1, 2, 3… (titres = ligne 1)</div>';
  var r = cell.getBoundingClientRect();
  m.hidden = false;
  m.style.left = Math.max(8, Math.min(r.left, window.innerWidth - m.offsetWidth - 8)) + 'px';
  var below = r.bottom + 4, h = m.offsetHeight;
  m.style.top = (below + h > window.innerHeight - 8 ? Math.max(8, r.top - h - 4) : below) + 'px';
  wfOn = { root: root, cell: cell, col: col };
}
function wfPick(i) {
  if (!wfOn || !wfItems[i]) return;
  var c = wfOn.cell, root = wfOn.root, t = wfItems[i][1].replace(/#/g, wfOn.col);
  c.textContent = '=' + t;
  wfHide();
  root.focus(); wPlace(c);
  wAfter(root.dataset.target);
}

/* ---------- Tâche depuis l'éditeur : la ligne du curseur devient une tâche de la note ---------- */
// Ouvre le formulaire « Ajouter une tâche » (absent de base) et y place le curseur.
function openTaskForm(target) {
  if (target === 'ntext') { add.todoForm = true; renderAddTodos(true); }
  else { var n = noteById(curId); if (!n) return; todoForm = curId; refreshTodos(n); }
  var inp = $(target === 'ntext' ? '#atodoin' : '#todoin');
  if (inp) { inp.scrollIntoView({ block: 'nearest' }); inp.focus(); }
}
// Bloc « tâche » placé dans le texte : case, texte modifiable, flèches pour le déplacer. Le texte et l'état vivent dans la
// liste des tâches de la note (n.todos) ; le texte de la note ne garde qu'une ligne « {{tâche:ID}} » à cet endroit.
function wTaskHtml(tid, text, done) {
  return '<div class="wtask' + (done ? ' done' : '') + '" data-tid="' + tid + '" contenteditable="false">' +
    '<button type="button" class="wtchk" role="checkbox" aria-checked="' + !!done + '" aria-label="Tâche terminée" data-a="wt-task-toggle"></button>' +
    '<span class="wttx" contenteditable="true" data-placeholder="Tâche…" role="textbox" aria-label="Texte de la tâche">' + esc(text || '') + '</span>' +
    '<span class="wtmv"><button type="button" data-a="wt-task-up" aria-label="Monter la tâche" title="Monter">↑</button><button type="button" data-a="wt-task-down" aria-label="Descendre la tâche" title="Descendre">↓</button></span></div>';
}
function wInTask() { var a = document.getSelection().anchorNode, el = a && (a.nodeType === 3 ? a.parentNode : a); return !!(el && el.closest && el.closest('.wtask')); }
function wTaskEl(html) { var t = document.createElement('div'); t.innerHTML = html; return t.firstChild; }
function wTaskFocus(blk) {
  var sp = blk && blk.querySelector('.wttx');
  if (!sp) return;
  sp.focus();
  var r = document.createRange(); r.selectNodeContents(sp); r.collapse(false);
  var s = document.getSelection(); s.removeAllRanges(); s.addRange(r);
}
// Envoie au serveur le texte de la tâche : création au premier texte, puis modification.
function wTaskSync(blk) {
  if (!blk || !blk.isConnected) return;
  var tid = blk.dataset.tid, sp = blk.querySelector('.wttx'), n = noteById(curId);
  var text = sp ? sp.textContent.replace(/\s+/g, ' ').trim().slice(0, 300) : '';
  if (!n || !text) return;
  var t = noteTodo(curId, tid);
  if (!t) { queueOp({ kind: 'todo-add', noteId: curId, tid: tid, text: text, due: null }); delete blk.dataset.new; }
  else if (t.text !== text) todoCall(curId, 'PATCH', '/' + tid, { text: text });
}
var wtTimers = {};
function wTaskLater(blk) {
  var k = blk.dataset.tid;
  clearTimeout(wtTimers[k]);
  wtTimers[k] = setTimeout(function () { wTaskSync(blk); }, 700);
}
// Met à jour les cases (et le texte, si on n'y écrit pas) des tâches affichées dans le texte.
function refreshInlineTasks(n) {
  if (!n) return;
  document.querySelectorAll('.rtask[data-tid], .wtask[data-tid]').forEach(function (el) {
    var t = (n.todos || []).filter(function (x) { return x.id === el.dataset.tid; })[0];
    if (!t || curId !== n.id) return;
    el.classList.toggle('done', !!t.done);
    var chk = el.querySelector('[role=checkbox]'); if (chk) chk.setAttribute('aria-checked', String(!!t.done));
    var sp = el.querySelector('.wttx');
    if (sp && document.activeElement !== sp && sp.textContent !== t.text) sp.textContent = t.text;
  });
}
function wTaskInsertAt(root, text) {
  var sel = document.getSelection(), a = sel.anchorNode, el = a && (a.nodeType === 3 ? a.parentNode : a);
  var li = el && el.closest ? el.closest('li') : null;
  var tid = uid(), blk = wTaskEl(wTaskHtml(tid, text, false));
  if (!text) blk.dataset.new = '1';
  if (li && root.contains(li)) {
    var list = li.parentNode;
    list.parentNode.insertBefore(blk, list.nextSibling);
    li.remove();
    if (!list.children.length) list.remove();
  } else {
    var b = wBlockOf(root);
    if (!b) root.appendChild(blk);
    else if (b.tagName === 'TABLE' || b.tagName === 'HR' || (b.classList && b.classList.contains('wtask')) || /^(UL|OL)$/.test(b.tagName)) b.parentNode.insertBefore(blk, b.nextSibling);
    else if (text || !b.textContent.trim() || b.textContent.trim() === '/') b.parentNode.replaceChild(blk, b);
    else b.parentNode.insertBefore(blk, b.nextSibling);
  }
  return blk;
}
function wTask(target) {
  var root = wOf(target);
  if (!root) return;
  root.focus();
  var m = $('#slashm-' + target); if (m) m.hidden = true;
  if (target === 'ntext') { wTaskNew(root, target); return; }
  var sel = document.getSelection(), a = sel.anchorNode, el = a && (a.nodeType === 3 ? a.parentNode : a);
  if (el && el.closest && el.closest('.wtask')) { wTaskFocus(el.closest('.wtask')); return; } // déjà dans une tâche
  var li = el && el.closest ? el.closest('li') : null, text = '';
  if (li && root.contains(li)) text = wInlineMd(li).replace(/\n/g, ' ').trim();
  else {
    var b = wBlockOf(root);
    if (b && b.tagName !== 'TABLE' && b.tagName !== 'HR' && !(b.classList && b.classList.contains('wtask'))) text = wInlineMd(b).replace(/\n/g, ' ').trim();
  }
  if (text === '/') text = '';
  text = text.replace(/\[\[([^\]]+)\]\]/g, '$1').replace(/\*\*|~~|`/g, '').slice(0, 300);
  var blk = wTaskInsertAt(root, text);
  wEnds(root);
  if (text) wTaskSync(blk);
  wTaskFocus(blk);
  wAfter(target);
}
// Nouvelle note : les tâches ne reçoivent un emplacement qu'après l'enregistrement de la note ; elles se listent sous le texte.
function wTaskNew(root, target) {
  var sel = document.getSelection(), a = sel.anchorNode, el = a && (a.nodeType === 3 ? a.parentNode : a);
  var li = el && el.closest ? el.closest('li') : null, text = '';
  if (li && root.contains(li)) {
    text = wInlineMd(li).replace(/\n/g, ' ').trim();
    var list = li.parentNode; li.remove(); if (!list.children.length) list.remove();
  } else {
    var b = wBlockOf(root);
    if (b && b.tagName !== 'TABLE' && b.tagName !== 'HR') {
      text = wInlineMd(b).replace(/\n/g, ' ').trim();
      if (text) { var np = document.createElement('p'); np.innerHTML = '<br>'; b.parentNode.replaceChild(np, b); wPlace(np); }
    }
  }
  if (text === '/') text = '';
  text = text.replace(/\[\[([^\]]+)\]\]/g, '$1').replace(/\*\*|~~|`/g, '').slice(0, 300);
  wAfter(target);
  if (!text) { openTaskForm(target); return; }
  add.todos = (add.todos || []).concat([text]); renderAddTodos(); toast('Tâche ajoutée');
}
function wTaskMove(blk, dir) {
  var other = dir < 0 ? blk.previousElementSibling : blk.nextElementSibling;
  if (!other) return;
  if (dir < 0) blk.parentNode.insertBefore(blk, other); else blk.parentNode.insertBefore(blk, other.nextSibling);
  var root = blk.closest('.wedit');
  wTaskFocus(blk);
  if (root) wAfter(root.dataset.target);
}
function wTaskRemove(blk, root) {
  var tid = blk.dataset.tid, prev = blk.previousElementSibling, next = blk.nextElementSibling;
  clearTimeout(wtTimers[tid]);
  blk.remove();
  if (noteTodo(curId, tid)) todoCall(curId, 'DELETE', '/' + tid);
  wEnds(root);
  var to = prev || next;
  if (to && to.classList && to.classList.contains('wtask')) wTaskFocus(to); else if (to) wPlace(to);
  wAfter(root.dataset.target);
}

/* ---------- Événements de l'éditeur ---------- */
document.addEventListener('mousedown', function (e) {
  // Les boutons de mise en forme ne volent pas le curseur de l'éditeur.
  if (e.target.closest && e.target.closest('.btools button, .slashm button, .wtbar button, .wcbar button, .wfm button, .wtask button') && document.querySelector('.wedit')) e.preventDefault();
});
/* ---------- Choisir les cellules d'un calcul à la souris ----------
   Dans une cellule « =… » dont le curseur suit un opérateur (=, +, (, ; …), un clic sur une autre cellule insère son adresse ;
   un glisser sur plusieurs cellules insère la plage ; un clic sur un titre de colonne insère la colonne entière.
   Une cellule d'un autre tableau s'écrit avec le nom du tableau ([Nom].B2) ou T1.B2. */
function wFormulaCell(root) {
  var cur = wCell(root), sel = document.getSelection();
  if (!cur || cur.tagName === 'TH' || !sel.rangeCount) return null;
  var r = sel.getRangeAt(0), pre = r.cloneRange();
  pre.selectNodeContents(cur); pre.setEnd(r.startContainer, r.startOffset);
  var before = pre.toString().replace(/[​ ]/g, ' ');
  return before.charAt(0) === '=' && /[=+\-*\/(;%<>:]\s*$/.test(before) ? cur : null;
}
function wRefText(root, cur, a, b) {
  var tb = a.closest('table'), tbs = Array.prototype.slice.call(root.querySelectorAll('table'));
  var head = tb.rows.length && tb.rows[0].cells.length && tb.rows[0].cells[0].tagName === 'TH';
  var letter = function (c) { return tableColName(c.cellIndex); };
  var rowOf = function (c) { return Array.prototype.indexOf.call(tb.rows, c.parentNode) + 1; };
  var prefix = '';
  if (tb !== cur.closest('table')) {
    var nm = wTableName(tb), first = nm && tbs.filter(function (x) { return wTableName(x).toLowerCase() === nm.toLowerCase(); })[0];
    prefix = nm && first === tb && !/[\]\n]/.test(nm) ? '[' + nm + '].' : 'T' + (tbs.indexOf(tb) + 1) + '.';
  }
  if (a.tagName === 'TH' && head) return prefix + letter(a);
  if (a === b || b.closest('table') !== tb) return prefix + letter(a) + rowOf(a);
  var c1 = Math.min(a.cellIndex, b.cellIndex), c2 = Math.max(a.cellIndex, b.cellIndex), r1 = Math.min(rowOf(a), rowOf(b)), r2 = Math.max(rowOf(a), rowOf(b));
  return prefix + tableColName(c1) + r1 + ':' + tableColName(c2) + r2;
}
var wPick = null;
function wPickMark() {
  document.querySelectorAll('.wsel').forEach(function (x) { x.classList.remove('wsel'); });
  if (!wPick) return;
  var a = wPick.from, b = wPick.to, tb = a.closest('table');
  if (a.tagName === 'TH' || b.closest('table') !== tb) { a.classList.add('wsel'); return; }
  var c1 = Math.min(a.cellIndex, b.cellIndex), c2 = Math.max(a.cellIndex, b.cellIndex);
  var r1 = Math.min(a.parentNode.rowIndex, b.parentNode.rowIndex), r2 = Math.max(a.parentNode.rowIndex, b.parentNode.rowIndex);
  Array.prototype.forEach.call(tb.rows, function (row) { if (row.rowIndex >= r1 && row.rowIndex <= r2) Array.prototype.forEach.call(row.cells, function (c) { if (c.cellIndex >= c1 && c.cellIndex <= c2) c.classList.add('wsel'); }); });
}
document.addEventListener('mousedown', function (e) {
  var root = e.target.closest && e.target.closest('.wedit'), td = root && e.target.closest('td,th');
  if (!td || e.button) return;
  var cur = wFormulaCell(root);
  if (!cur || cur === td) return;
  e.preventDefault();
  wPick = { root: root, cur: cur, from: td, to: td };
  wPickMark();
}, true);
document.addEventListener('mouseover', function (e) {
  if (!wPick) return;
  var td = e.target.closest && e.target.closest('td,th');
  if (td && wPick.root.contains(td)) { wPick.to = td; wPickMark(); }
});
document.addEventListener('mouseup', function () {
  if (!wPick) return;
  var p = wPick; wPick = null; wPickMark();
  var ref = wRefText(p.root, p.cur, p.from, p.to);
  p.cur.focus();
  document.execCommand('insertText', false, ref);
  wAfter(p.root.dataset.target);
});
document.addEventListener('selectionchange', function () {
  var sel = document.getSelection();
  if (!sel || !sel.rangeCount) return;
  var root = sel.anchorNode && (sel.anchorNode.nodeType === 3 ? sel.anchorNode.parentNode : sel.anchorNode);
  root = root && root.closest ? root.closest('.wedit') : null;
  if (!root) return;
  wRange = sel.getRangeAt(0).cloneRange();
  // On entre dans une cellule calculée : on montre sa formule, pas son résultat.
  var ac = wCell(root);
  if (ac && ac.dataset.f && ac.dataset.d !== undefined && ac.textContent === ac.dataset.d && !wPick) {
    var fm = ac.dataset.f; delete ac.dataset.f; delete ac.dataset.d; ac.textContent = fm; wPlace(ac); return;
  }
  if (!wPick) wCalc(root); // une formule qu'on vient de quitter se calcule aussitôt
  wUi(root);
});
document.addEventListener('focusin', function (e) {
  var td = e.target.closest && e.target.closest('.wedit td[data-f]');
  if (td) { td.textContent = td.dataset.f; delete td.dataset.f; wPlace(td); }
});
document.addEventListener('focusout', function (e) {
  var ft = e.target.closest && e.target.closest('.wtask');
  if (ft) { clearTimeout(wtTimers[ft.dataset.tid]); wTaskSync(ft); }
  var root = e.target.closest && e.target.closest('.wedit');
  if (root) wfHide();
  if (root) setTimeout(function () { wCalc(root); wSync(root.dataset.target); }, 0);
});
// Les colonnes ne se fusionnent pas par accident : pas de suppression ni de frappe qui chevauche deux colonnes,
// ni de Retour arrière en tout début de colonne, ni de Suppr en toute fin.
function wColBox(n, root) { if (n && n.nodeType === 3) n = n.parentNode; var c = n && n.closest ? n.closest('.wcol') : null; return c && root.contains(c) ? c : root; }
document.addEventListener('beforeinput', function (e) {
  var root = e.target.closest && e.target.closest('.wedit');
  if (!root || !root.querySelector('.wcols') || !/^(delete|insert)/.test(e.inputType || '')) return;
  var sel = document.getSelection();
  if (!sel.rangeCount) return;
  var r = sel.getRangeAt(0);
  if (wColBox(r.startContainer, root) !== wColBox(r.endContainer, root)) e.preventDefault();
}, true);
document.addEventListener('beforeinput', function (e) {
  var root = e.target.closest && e.target.closest('.wedit');
  if (!root || (e.inputType !== 'deleteContentBackward' && e.inputType !== 'deleteContentForward')) return;
  var sel = document.getSelection();
  if (!sel.rangeCount || !sel.isCollapsed) return;
  var r = sel.getRangeAt(0), col = wColBox(r.startContainer, root);
  if (col === root) return;
  var blk = wBlockOf(root);
  if (!blk) return;
  var probe = document.createRange();
  probe.selectNodeContents(col);
  if (e.inputType === 'deleteContentBackward') {
    probe.setEnd(r.startContainer, r.startOffset);
    if (!blk.previousElementSibling && !probe.toString().replace(/[\u200b\s]/g, '') && !/^(UL|OL)$/.test(blk.tagName)) e.preventDefault();
  } else {
    probe.setStart(r.startContainer, r.startOffset);
    if (!blk.nextElementSibling && !probe.toString().replace(/[\u200b\s]/g, '')) e.preventDefault();
  }
}, true);
document.addEventListener('input', function (e) {
  var root = e.target.closest && e.target.closest('.wedit');
  if (!root) return;
  var tg = root.dataset.target;
  var inTask = e.target.closest && e.target.closest('.wtask');
  if (inTask) { wTaskLater(inTask); wSync(tg); if (typeof scheduleAuto === 'function') scheduleAuto(); return; }
  // Raccourcis d'écriture : « # », « - », « 1. », « > » en début de ligne, puis espace.
  var b = wBlockOf(root);
  if (b && b.tagName === 'P' && e.inputType === 'insertText') {
    var t = b.textContent.replace(/ /g, ' '), mm = /^(#{1,3}|-|\*|\d+\.|>) $/.exec(t);
    if (mm) {
      var k = mm[1], blk;
      if (k === '-' || k === '*' || /\d/.test(k)) { blk = document.createElement(k === '-' || k === '*' ? 'ul' : 'ol'); blk.innerHTML = '<li><br></li>'; }
      else { blk = document.createElement(k === '>' ? 'blockquote' : 'h' + k.length); blk.innerHTML = '<br>'; }
      b.parentNode.replaceChild(blk, b);
      wPlace(blk.firstElementChild || blk);
    }
  }
  wEnds(root); wCalc(root); wSync(tg); wUi(root);
  var wc = wCell(root);
  if (wc) { wfI = 0; wfShow(root, wc); } else wfHide();
  var m = $('#slashm-' + tg);
  var cur = wBlockOf(root);
  if (m) m.hidden = !(cur && cur.tagName === 'P' && cur.textContent.trim() === '/');
});
document.addEventListener('keydown', function (e) {
  var root = e.target.closest && e.target.closest('.wedit');
  if (!root) return;
  var tg = root.dataset.target;
  var ttx = e.target.closest && e.target.closest('.wttx');
  if (ttx) {
    var blk = ttx.closest('.wtask');
    if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); wTaskMove(blk, e.key === 'ArrowUp' ? -1 : 1); return; }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (!ttx.textContent.trim()) { // Entrée sur une tâche vide : on sort de la liste de tâches
        var np = document.createElement('p'); np.innerHTML = '<br>';
        blk.parentNode.insertBefore(np, blk.nextSibling);
        wTaskRemove(blk, root); wPlace(np); return;
      }
      wTaskSync(blk);
      var nb2 = wTaskEl(wTaskHtml(uid(), '', false)); nb2.dataset.new = '1';
      blk.parentNode.insertBefore(nb2, blk.nextSibling);
      wTaskFocus(nb2); wAfter(tg); return;
    }
    if (e.key === 'Backspace' && !ttx.textContent.trim()) { e.preventDefault(); wTaskRemove(blk, root); return; }
    if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !e.altKey) {
      var sib = e.key === 'ArrowUp' ? blk.previousElementSibling : blk.nextElementSibling;
      if (sib) { e.preventDefault(); if (sib.classList.contains('wtask')) wTaskFocus(sib); else wPlace(sib); }
      return;
    }
    if ((e.ctrlKey || e.metaKey) && /^[bik]$/i.test(e.key)) e.preventDefault(); // pas de mise en forme dans une tâche
    return;
  }
  if ((e.ctrlKey || e.metaKey) && !e.altKey) {
    var k = String(e.key).toLowerCase();
    if (k === 'b' || k === 'i') { e.preventDefault(); wActs.fmt({ dataset: { id: k } }, tg); return; }
    if (k === 'k') { e.preventDefault(); wActs.fmt({ dataset: { id: 'l' } }, tg); return; }
    if (k === 'enter' && tg === 'ntext') { e.preventDefault(); wSync(tg); addText(); return; }
  }
  if (wfOn && $('#wfm') && !$('#wfm').hidden) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); wfI = (wfI + (e.key === 'ArrowDown' ? 1 : wfItems.length - 1)) % wfItems.length; wfShow(wfOn.root, wfOn.cell); return; }
    if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); wfPick(wfI); return; }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); wfHide(); return; }
  }
  var capEl = e.target.closest && e.target.closest('caption');
  if (capEl && e.key === 'Enter') { e.preventDefault(); var fc = capEl.parentNode.querySelector('td,th'); if (fc) { wPlace(fc); wAfter(tg); } return; }
  var cell = wCell(root);
  if (cell && e.key === 'Tab') {
    e.preventDefault();
    var cells = Array.prototype.slice.call(cell.closest('table').querySelectorAll('td,th')), i = cells.indexOf(cell) + (e.shiftKey ? -1 : 1);
    var nxt = cells[i];
    if (!nxt && !e.shiftKey) nxt = wTable.row(cell.parentNode.cells[0]);
    if (nxt) { nxt.focus ? nxt.focus() : 0; wSelectAll(nxt); }
    return;
  }
  if (cell && e.key === 'Enter') {
    e.preventDefault();
    var row = cell.parentNode, below = row.nextElementSibling ? row.nextElementSibling.cells[Math.min(cell.cellIndex, row.nextElementSibling.cells.length - 1)] : wTable.row(cell);
    wPlace(below);
    wAfter(tg);
    return;
  }
  if (e.key === 'Escape') { var sm = $('#slashm-' + tg); if (sm && !sm.hidden) { sm.hidden = true; e.stopPropagation(); } }
}, true);
// Coller : du texte simple (les titres, listes et tableaux écrits à la main sont reconnus).
document.addEventListener('paste', function (e) {
  var root = e.target.closest && e.target.closest('.wedit');
  if (!root) return;
  e.preventDefault();
  var t = (e.clipboardData || window.clipboardData).getData('text/plain').replace(/\r\n?/g, '\n');
  if (!t) return;
  if (e.target.closest && e.target.closest('.wttx')) { document.execCommand('insertText', false, t.split('\n')[0]); return; }
  // Cellules copiées depuis Excel, Sheets ou LibreOffice (séparées par des tabulations) : un vrai tableau.
  var tsv = t.replace(/\n+$/, '').split('\n');
  if (!wCell(root) && t.indexOf('\t') > -1 && tsv.every(function (l) { return l.indexOf('\t') > -1; })) {
    var md = tsv.map(function (l) { return '| ' + l.split('\t').map(function (x) { return x.replace(/\|/g, '∣').replace(/^"|"$/g, '').trim(); }).join(' | ') + ' |'; });
    md.splice(1, 0, '|' + tsv[0].split('\t').map(function () { return ' --- |'; }).join(''));
    document.execCommand('insertHTML', false, mdToEditHtml(md.join('\n')));
  } else if (t.indexOf('\n') > -1) document.execCommand('insertHTML', false, mdToEditHtml(t.replace(/\n+$/, '')));
  else document.execCommand('insertText', false, t);
  wAfter(root.dataset.target);
});
document.addEventListener('drop', function (e) { if (e.target.closest && e.target.closest('.wedit')) e.preventDefault(); });
