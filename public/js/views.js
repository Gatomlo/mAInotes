/* Vues principales : cartes, filtres, carnets et tags. */
'use strict';

function hl(text, q) {
  text = String(text || '');
  var nq = norm(q).trim();
  if (!nq) return esc(text);
  var nt = norm(text);
  if (nt.length !== text.length) return esc(text);
  var out = '', i = 0, j;
  while ((j = nt.indexOf(nq, i)) > -1) { out += esc(text.slice(i, j)) + '<mark>' + esc(text.slice(j, j + nq.length)) + '</mark>'; i = j + nq.length; }
  return out + esc(text.slice(i));
}
function snippet(c, q) {
  c = plainText(c);
  var nq = norm(q).trim(), nt = norm(c), k = nq && nt.length === c.length ? nt.indexOf(nq) : -1;
  var st = k > 110 ? k - 50 : 0, s = c.slice(st, st + 170);
  return (st ? '…' : '') + s + (st + 170 < c.length ? '…' : '');
}
// Badge de carnet ; sur une carte, le toucher filtre sur ce carnet.
function catChip(n, quick) {
  var c = nb(n.notebookId);
  var q = function (id) { return quick ? ' data-a="qcat" data-id="' + id + '" role="button" tabindex="0" title="Filtrer sur ce carnet"' : ''; };
  var chk = '<span class="chip check"' + q('__none') + '>' + I(IC.help, 14) + 'À vérifier</span>';
  if (c && !n.needsReview) return '<span class="chip cat cat-' + c.color + '"' + q(c.id) + '><i class="dot"></i>' + esc(c.name) + '</span>';
  if (c) return '<span class="chip cat cat-' + c.color + '"' + q(c.id) + '><i class="dot"></i>' + esc(c.name) + '</span>' + chk;
  return chk;
}
// Badge de lecture : le toucher fait passer « À lire » à « Lu » (et inversement).
// Pastille de partage : « de Bob » pour une note reçue, « Partagée » pour une note que je partage.
function shareChip(n) {
  if (n.ownerName) return '<span class="chip share" title="' + (canEdit(n) ? 'Vous pouvez la modifier' : 'Lecture seule') + '">de ' + esc(n.ownerName) + (canEdit(n) ? '' : ' · lecture') + '</span>';
  if ((n.shares || []).length) return '<span class="chip share" title="Partagée avec ' + esc(n.shares.map(function (s) { return userName(s.userId); }).filter(Boolean).join(', ')) + '">Partagée</span>';
  return '';
}
function readChip(n) {
  return shareChip(n) + readChip0(n);
}
function readChip0(n) {
  if (n.read === 'todo') return '<button class="chip read todo" data-a="read-toggle" data-id="' + n.id + '" title="Marquer comme lu">' + I(IC.bookmark, 13) + 'À lire</button>';
  if (n.read === 'done') return '<button class="chip read done" data-a="read-toggle" data-id="' + n.id + '" title="Lu' + (n.readAt ? ' le ' + esc(fmtFull(n.readAt)) : '') + ' · toucher pour remettre à lire">' + I(IC.check, 13) + 'Lu</button>';
  return '';
}
function tagChips(n, quick) {
  return n.tagIds.map(function (id) { var t = tagById(id); return t ? '<span class="chip"' + (quick ? ' data-a="qtag" data-id="' + t.id + '" role="button" tabindex="0" title="Filtrer sur ce tag"' : '') + '>#' + esc(t.name) + '</span>' : ''; }).join('');
}
function matchLabel(n, q) {
  var nq = norm(q).trim();
  if (!nq) return '';
  var w = [];
  if (norm(n.title).indexOf(nq) > -1) w.push('le titre');
  if (norm(n.content).indexOf(nq) > -1) w.push(n.type === 'image' ? 'la légende' : 'le texte');
  if (norm(n.transcript).indexOf(nq) > -1) w.push('la transcription');
  if (norm(n.description).indexOf(nq) > -1) w.push("la description de l'image");
  if (norm(linksText(n)).indexOf(nq) > -1) w.push('un lien');
  var c = nb(n.notebookId);
  if (c && norm(c.name + ' ' + (c.desc || '')).indexOf(nq) > -1) w.push('le carnet');
  if (n.tagIds.some(function (id) { var t = tagById(id); return t && norm(t.name).indexOf(nq) > -1; })) w.push('un tag');
  if (norm(todosText(n)).indexOf(nq) > -1) w.push('une tâche');
  if (!w.length && nq.split(/\s+/).length > 1) w.push('plusieurs champs');
  else if (!w.length) w.push('une propriété');
  return w.length ? '<div class="match">' + I(IC.search, 13) + 'Trouvé dans ' + w.join(' et ') + '</div>' : '';
}
function headLine(n) {
  return '<div class="head"><span>' + (isPinned(n) ? '<span class="pinmk" title="Épinglée">' + I(IC.bookmark, 14) + '</span>' : '') + I(IC[n.type] || IC.text) + '<span class="hl">' + TYPE_LABEL[n.type] + (n.type === 'voice' ? ' · ' : '') + '</span>' + (n.type === 'voice' ? fmtDur(n.dur) : '') + '</span><span>' + fmtDate(n.createdAt) + '</span></div>';
}
function thumbHtml(n) {
  if (n.type !== 'image' || !n.media.length) return '';
  return '<div class="thumb"><img alt="" loading="lazy" src="api/media/' + n.id + '/' + n.media[0].id + '?ai=1"></div>';
}
function provLabel(n) {
  var p = n.provider || {}, list = [];
  Object.keys(p).forEach(function (k) { if (p[k] && list.indexOf(PROV[p[k]]) < 0) list.push(PROV[p[k]]); });
  return list.join(', ');
}

function card(n, q) {
  if (n.status === 'queued' || n.status === 'analyzing' || n.status === 'uploading') {
    var what = n.status === 'uploading' ? 'Envoi du fichier' : n.type === 'voice' && !n.transcript ? 'Transcription et classement en cours' : n.type === 'image' && !n.description && !n.content ? 'Description et classement en cours' : 'Classement en cours';
    return '<div class="card busy" aria-busy="true" role="button" tabindex="0" data-a="open" data-id="' + n.id + '">' + headLine(n) + '<div class="ttl">' + esc(n.title) + '</div><div class="bar" style="width:78%"></div><div class="status">' + I(IC.spark) + what + '</div></div>';
  }
  var body = n.type === 'voice' ? (n.transcript || n.content) : n.type === 'image' ? [n.content, n.description].filter(Boolean).join(' — ') : n.content;
  var ex = body ? (norm(q).trim() ? hl(snippet(body, q), q) : linkify(snippet(body, ''))) : '<span class="muted">' + (n.type === 'voice' ? 'Pas encore transcrite.' : n.type === 'image' ? 'Pas encore décrite.' : '') + '</span>';
  var exBlock = '<div class="exc">' + ex + '</div>';
  if (n.type === 'text' && !norm(q).trim() && n.content && n.content.indexOf('|') > -1) {
    var ct = cardTable(n.content, n.id);
    if (ct) exBlock = (ct.rest ? '<div class="exc exc2">' + linkify(snippet(ct.rest, '')) + '</div>' : '') + ct.html;
  }
  var foot;
  if (n.status === 'pending' || n.status === 'error') {
    var lbl = n.status === 'error' ? '<span class="chip err">Erreur d\'analyse</span>' : n.pendingReason === 'budget' ? '<span class="chip check">Plafond atteint</span>' : n.pendingReason === 'quota' ? '<span class="chip check">Quota atteint</span>' : '<span class="chip check">À analyser</span>';
    foot = readChip(n) + (n.notebookId ? catChip(n, true) : '') + lbl + '<button class="btn" style="height:44px;margin-left:auto;padding:0 14px" data-a="analyze" data-id="' + n.id + '">' + I(IC.spark, 16) + (n.status === 'error' ? 'Relancer' : 'Analyser') + '</button>';
  } else {
    var tags = tagChips(n, true);
    var end = (n.locked ? '<span aria-label="Classement verrouillé" role="img">' + I(IC.lock, 16) + '</span>' : '') + (n.ai && !n.locked && n.notebookId ? '<span aria-label="Classé par l\'IA" role="img" title="Classé par l\'IA (' + esc(provLabel(n)) + ')">' + I(IC.spark, 16) + '</span>' : '');
    foot = readChip(n) + (n.type === 'synthesis' ? '<span class="chip">Synthèse</span>' : catChip(n, true)) + tags + (n.enrichment ? '<span class="chip wait" title="Pistes complémentaires">' + I(IC.spark, 12) + 'Pistes</span>' : '') + (end ? '<span class="end">' + end + '</span>' : '');
  }
  return '<div class="card" role="button" tabindex="0" data-a="open" data-id="' + n.id + '" aria-label="Ouvrir : ' + esc(n.title) + '">' + thumbHtml(n) + headLine(n) +
    '<div class="ttl">' + hl(n.title, q) + '</div>' + todoBar(n) + exBlock + (n.links && n.links.length ? linkCard(n.links[0], true) + (n.links.length > 1 ? '<div class="muted" style="font-size:13px">+ ' + plural(n.links.length - 1, 'autre lien', 'autres liens') + '</div>' : '') : '') + matchLabel(n, q) + '<div class="foot">' + foot + '</div></div>';
}

// Miniature d'une note qui contient un tableau : le texte autour (court) puis le tableau lui-même, calculs faits.
function cardTable(content, id) {
  var lines = String(content).split('\n'), tables = [], rest = [], env = tableEnv(tableScan(content)), seen = 0;
  for (var i = 0; i < lines.length; i++) {
    if (TABLE_NAME.test(lines[i]) && TABLE_ROW.test(lines[i + 1] || '')) continue;
    if (TABLE_ROW.test(lines[i])) {
      var blk = [];
      while (i < lines.length && TABLE_ROW.test(lines[i])) blk.push(lines[i++]);
      i--;
      if (seen++ < 3) tables.push(blk); else rest.push(plainText(blk.join('\n')));
    } else rest.push(lines[i]);
  }
  if (!tables.length) return null;
  return { rest: rest.join('\n').trim(), html: tables.map(function (rows, k) { return '<div class="ctable">' + tableHtml(rows, id, env, k) + '</div>'; }).join('') };
}

function outboxCard(item) {
  return '<div class="card outbox">' + '<div class="head"><span>' + I(IC[item.type]) + TYPE_LABEL[item.type] + (item.type === 'voice' ? ' · ' + fmtDur(item.dur) : '') + '</span><span>' + fmtDate(item.createdAt) + '</span></div>' +
    '<div class="ttl">' + esc(item.content ? snippet(item.content, '') : TYPE_LABEL[item.type]) + '</div>' +
    '<div class="foot"><span class="chip wait">' + I(IC.cloud, 14) + (item.error ? 'Refusée : ' + esc(item.error) : 'Enregistrée sur l\'appareil, envoi au retour du réseau') + '</span>' +
    (item.error ? '<button class="btn danger" style="height:44px;margin-left:auto" data-a="outbox-del" data-id="' + item.clientId + '">Supprimer</button>' : '') + '</div></div>';
}

// Vue liste : une note par ligne (titre, date de création, carnet, tags).
function listRow(n, q) {
  var busy = n.status === 'queued' || n.status === 'analyzing' || n.status === 'uploading';
  var state = busy ? '<span class="chip wait">' + I(IC.spark, 12) + 'Analyse</span>' : n.status === 'error' ? '<span class="chip err">Erreur</span>' : n.status === 'pending' ? '<span class="chip check">À analyser</span>' : '';
  var tags = tagChips(n, true);
  var d = new Date(n.createdAt);
  return '<div class="lrow" role="button" tabindex="0" data-a="open" data-id="' + n.id + '" aria-label="Ouvrir : ' + esc(n.title) + '">' +
    '<span class="lt">' + I(IC[n.type] || IC.text, 16) + '<span>' + hl(n.title, q) + '</span>' + (n.enrichment ? I(IC.spark, 13) : '') + '</span>' +
    '<span class="ld" title="' + esc(fmtFull(n.createdAt)) + '">' + d.toLocaleDateString('fr-BE', { day: 'numeric', month: 'short', year: 'numeric' }) + '</span>' +
    '<span class="lc">' + readChip(n) + (n.type === 'synthesis' ? '<span class="chip">Synthèse</span>' : catChip(n, true)) + tags + state + '</span></div>';
}

function live() { return S.notes.filter(function (n) { return !n.trashedAt; }); }

// Notes visibles pour un jeu de filtres (par défaut, ceux de l'écran).
function filtered(f) {
  f = f || F;
  var nq = norm(f.q).trim();
  var range = dateRange(f);
  return live().filter(function (n) {
    if (range && (n.createdAt < range[0] || n.createdAt > range[1])) return false;
    var busy = n.status === 'queued' || n.status === 'analyzing' || n.status === 'uploading';
    if (f.read && n.read !== f.read) return false;
    if (busy) return !f.cat && !f.tags.length && !nq;
    if (f.cat === '__none') { if (n.notebookId && !n.needsReview) return false; if (n.type === 'synthesis') return false; }
    else if (f.cat && n.notebookId !== f.cat) return false;
    if (f.tags.length) {
      var hit = f.tags.filter(function (t) { return n.tagIds.indexOf(t) > -1; }).length;
      if (f.tagMode === 'any' ? !hit : hit < f.tags.length) return false;
    }
    if (nq) {
      // Chaque mot doit se trouver quelque part (titre, texte, carnet, tags, propriétés…), pas forcément au même endroit.
      var hay = norm(n.title + '\n' + searchText(n));
      if (!nq.split(/\s+/).every(function (w) { return hay.indexOf(w) > -1; })) return false;
    }
    return true;
  }).sort(function (a, b) { return (isPinned(b) ? 1 : 0) - (isPinned(a) ? 1 : 0) || b.createdAt - a.createdAt; });
}
function filterCount() { return (F.cat ? 1 : 0) + F.tags.length + (F.read ? 1 : 0) + (dateRange() ? 1 : 0); }
var READ_LABEL = { todo: 'À lire', done: 'Lues' };

/* ---------- Panneau de filtres : carnet, tags, date ---------- */
// Même contenu dans la fenêtre du bas (téléphone) et dans la colonne latérale (grand écran).
var FP = { q: '', allCats: false, allTags: false };
var FP_MAX_CATS = 8, FP_MAX_TAGS = 12;
function fpanelShell(inSheet) {
  return '<div class="fp-search search"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + IC.search + '</svg>' +
    '<input class="fpq" type="search" autocomplete="off" aria-label="Chercher un carnet ou un tag" placeholder="Chercher un carnet ou un tag" value="' + esc(FP.q) + '"></div>' +
    '<div class="fp-lists"></div>' +
    '<div class="fp-sec"><label class="l" for="fperiod">Date de création</label>' +
    '<select id="fperiod" class="field">' + PERIODS.map(function (p) { return '<option value="' + p[0] + '">' + p[1] + '</option>'; }).join('') + '</select>' +
    '<div id="fcustom" class="period" hidden><label for="ffrom">du</label><input id="ffrom" type="date" class="field"><label for="fto">au</label><input id="fto" type="date" class="field"></div></div>' +
    (inSheet ? '<div class="fp-foot"><button class="btn" data-a="clearf">Effacer</button><button class="btn primary" data-a="close" id="fpgo"></button></div>' : '');
}
function fpanelRoot() {
  if (modal === 'filters') return $('#sheet');
  var side = $('#fside');
  return side && side.offsetParent !== null ? side : null;
}
function renderFilterPanel() {
  var root = fpanelRoot();
  if (!root) return;
  if (!$('.fp-lists', root)) root.innerHTML = (root.id === 'sheet' ? '<div class="grab"></div>' + shead('Filtres') : '<h2 class="fp-title">Filtres</h2>') + fpanelShell(root.id === 'sheet');
  var nq = norm(FP.q).trim(), match = function (name) { return !nq || norm(name).indexOf(nq) > -1; };
  var base = Object.assign({}, F, { cat: null });
  var all = filtered(base);
  var countIn = function (list, pred) { return list.filter(pred).length; };

  // Carnets : un seul à la fois. Ordre stable (les plus remplis d'abord) pour que la liste ne saute pas au toucher ;
  // le compteur, lui, tient compte des tags, de la date et de la recherche.
  var total = function (pred) { return countIn(live(), pred); };
  var cats = S.notebooks.map(function (c) { var p = function (n) { return n.notebookId === c.id; }; return { c: c, k: countIn(all, p), t: total(p) }; })
    .filter(function (x) { return match(x.c.name); })
    .sort(function (a, b) { return b.t - a.t || a.c.name.localeCompare(b.c.name, 'fr'); });
  var nCats = cats.length;
  if (!FP.allCats && !nq) cats = cats.filter(function (x, i) { return i < FP_MAX_CATS || x.c.id === F.cat; });
  var none = countIn(all, function (n) { return n.type !== 'synthesis' && n.status === 'ready' && (!n.notebookId || n.needsReview); });
  var radio = function (id, label, k, cls, on, act) {
    return '<button class="fp-row' + (cls ? ' ' + cls : '') + (k ? '' : ' zero') + '" role="radio" data-a="' + (act || 'fcat') + '" data-id="' + id + '" aria-checked="' + on + '"><i class="rd"></i>' + label + '<small>' + k + '</small></button>';
  };
  // Lecture : affichée dès qu'une note est marquée « à lire » ou « lue ».
  var h = '';
  if (F.read || live().some(function (n) { return n.read; })) {
    var rall = filtered(Object.assign({}, F, { read: '' }));
    h += '<div class="fp-sec"><div class="l">Lecture</div><div class="fp-list" role="radiogroup" aria-label="Lecture">' +
      radio('', 'Toutes les notes', rall.length, '', !F.read, 'fread') +
      radio('todo', I(IC.bookmark, 14) + '<span>À lire</span>', countIn(rall, function (n) { return n.read === 'todo'; }), '', F.read === 'todo', 'fread') +
      radio('done', I(IC.check, 14) + '<span>Lues</span>', countIn(rall, function (n) { return n.read === 'done'; }), '', F.read === 'done', 'fread') + '</div></div>';
  }
  h += '<div class="fp-sec"><div class="l">Carnet</div><div class="fp-list" role="radiogroup" aria-label="Carnet">';
  if (!nq) h += radio('', 'Tous les carnets', all.length, '', !F.cat);
  cats.forEach(function (x) { h += radio(x.c.id, '<i class="dot"></i><span>' + esc(x.c.name) + '</span>', x.k, 'cat-' + x.c.color, F.cat === x.c.id); });
  if ((none || F.cat === '__none') && match('à vérifier')) h += radio('__none', I(IC.help, 14) + '<span>À vérifier</span>', none, '', F.cat === '__none');
  if (!nCats && nq) h += '<p class="sub">Aucun carnet ne correspond.</p>';
  h += '</div>';
  if (!nq && nCats > FP_MAX_CATS) h += '<button class="linkbtn" data-a="fp-more" data-id="cats">' + (FP.allCats ? 'Moins de carnets' : 'Voir tous les carnets (' + nCats + ')') + '</button>';
  h += '</div>';

  // Tags : plusieurs à la fois. Compteur = notes affichées si on ajoute ce tag ; les tags sans note sont masqués.
  var tbase = Object.assign({}, F, { tags: F.tagMode === 'any' ? [] : F.tags });
  var shown = filtered(tbase);
  var tags = S.tags.map(function (t) { var p = function (n) { return n.tagIds.indexOf(t.id) > -1; }; return { t: t, k: countIn(shown, p), u: total(p), on: F.tags.indexOf(t.id) > -1 }; })
    .filter(function (x) { return (x.on || x.k) && match(x.t.name); })
    .sort(function (a, b) { return b.u - a.u || a.t.name.localeCompare(b.t.name, 'fr'); });
  var nTags = tags.length;
  if (!FP.allTags && !nq) tags = tags.filter(function (x, i) { return i < FP_MAX_TAGS || x.on; });
  h += '<div class="fp-sec"><div class="fp-head"><div class="l">Tags</div>' + (F.tags.length > 1 ? '<div class="modes small" role="group" aria-label="Combinaison des tags"><button data-a="ftagmode" data-id="all" aria-pressed="' + (F.tagMode !== 'any') + '">Tous</button><button data-a="ftagmode" data-id="any" aria-pressed="' + (F.tagMode === 'any') + '">Au moins un</button></div>' : '') + '</div>';
  h += '<div class="fp-tags" role="group" aria-label="Tags">' + (tags.map(function (x) {
    return '<button class="fchip tag" data-a="ftag" data-id="' + x.t.id + '" aria-pressed="' + x.on + '">#' + esc(x.t.name) + ' <small>' + x.k + '</small></button>';
  }).join('') || '<p class="sub">' + (nq ? 'Aucun tag ne correspond.' : S.tags.length ? 'Aucun tag dans les notes affichées.' : 'Aucun tag pour l\'instant.') + '</p>') + '</div>';
  if (!nq && nTags > tags.length) h += '<button class="linkbtn" data-a="fp-more" data-id="tags">Voir tous les tags (' + nTags + ')</button>';
  else if (!nq && FP.allTags && nTags > FP_MAX_TAGS) h += '<button class="linkbtn" data-a="fp-more" data-id="tags">Moins de tags</button>';
  h += '</div>';
  $('.fp-lists', root).innerHTML = h;

  var per = $('#fperiod', root);
  if (per) { per.value = F.period; $('#fcustom', root).hidden = F.period !== 'custom'; if (document.activeElement !== $('#ffrom', root)) $('#ffrom', root).value = F.from; if (document.activeElement !== $('#fto', root)) $('#fto', root).value = F.to; }
  var go = $('#fpgo', root);
  if (go) go.textContent = 'Voir ' + plural(filtered().length, 'note', 'notes');
}
function openFilters() {
  FP.q = '';
  modal = 'filters';
  openSheet('', 'Filtres');
  $('#sheet').innerHTML = '';
  renderFilterPanel();
}

// La colonne latérale apparaît ou disparaît avec la largeur de l'écran.
if (window.matchMedia) {
  var wideMq = window.matchMedia('(min-width:1024px)');
  var onWide = function () { if (S.user && S.settings) renderFilterPanel(); };
  if (wideMq.addEventListener) wideMq.addEventListener('change', onWide); else if (wideMq.addListener) wideMq.addListener(onWide);
}

// Filtres actifs sous la recherche, chacun retirable d'un geste.
function renderActive() {
  var h = '';
  var x = function (k, id, label, cls) { return '<button class="achip' + (cls ? ' ' + cls : '') + '" data-a="frm" data-k="' + k + '" data-id="' + (id || '') + '" aria-label="Retirer le filtre ' + esc(label.replace(/<[^>]+>/g, '')) + '">' + label + I(IC.x, 14) + '</button>'; };
  if (F.cat === '__none') h += x('cat', '', 'À vérifier');
  else if (F.cat && nb(F.cat)) h += x('cat', '', '<i class="dot"></i>' + esc(nb(F.cat).name), 'cat-' + nb(F.cat).color);
  F.tags.forEach(function (id, i) { var t = tagById(id); if (t) h += (i && F.tagMode === 'any' ? '<span class="aor">ou</span>' : '') + x('tag', id, '#' + esc(t.name)); });
  if (F.read) h += x('read', '', I(F.read === 'todo' ? IC.bookmark : IC.check, 14) + READ_LABEL[F.read]);
  if (dateRange()) h += x('period', '', esc(periodLabel()));
  if (filterCount() > 1) h += '<button class="linkbtn" data-a="clearf">Tout effacer</button>';
  $('#actchips').innerHTML = h;
  $('#actchips').hidden = !h;
}

function render() {
  if (!S.user || !S.settings) return;
  if (!tasksOn() && tab === 'tasks') { setTab('home'); return; }
  var all = live();
  var check = all.filter(function (n) { return n.type !== 'synthesis' && n.status === 'ready' && (!n.notebookId || n.needsReview); }).length;
  $('#count').textContent = tab === 'home' ? plural(all.length, 'note', 'notes') + (check ? ' · ' + check + ' à vérifier' : '') : '';
  renderBanners();
  renderSync();
  renderTasksTab();
  renderHome();
  if (tab === 'cats') renderCats();
  if (tab === 'toread') renderToread();
  if (tab === 'tasks') renderTasks();
  if (tab === 'set') {
    renderMeHead();
    if (typeof renderSet === 'function' && !setDirty) renderSet();
  }
  if (tab === 'account' && typeof renderAccount === 'function' && !accountLoaded) renderAccount();
}

// Pastille d'état dans l'en-tête : synchronisé, hors connexion ou envoi en attente.
function renderSync() {
  var el = $('#syncpill');
  if (!el) return;
  var st = !online ? ['off', 'Hors connexion' + (ops.length ? ' · ' + plural(ops.length, 'modification', 'modifications') : '')] : outbox.length ? ['wait', plural(outbox.length, 'envoi', 'envois') + ' en attente'] : ops.length ? ['wait', plural(ops.length, 'modification', 'modifications') + ' en attente'] : ['ok', 'Synchronisé'];
  el.className = 'syncpill ' + st[0];
  el.innerHTML = '<i></i>' + st[1];
}

function renderBanners() {
  var el = $('#banners');
  if (!el || !S.settings) return;
  var h = '';
  if (!online) h += '<div class="banner warn" role="status">' + I(IC.cloud, 18) + '<span>Hors connexion : les nouvelles notes restent sur cet appareil et partiront au retour du réseau.</span></div>';
  if (outbox.length) h += '<div class="banner info"><span>' + plural(outbox.length, 'note en attente d\'envoi', 'notes en attente d\'envoi') + '</span>' + (online ? '<button data-a="flush">Envoyer maintenant</button>' : '') + '</div>';
  (S.providers || []).forEach(function (p) {
    if (p.quota && p.quota.lastQuota) h += '<div class="banner warn">' + esc(p.quota.lastQuota.message.replace(/ Nouvel essai.*$/, '')) + ' Les notes attendent ; nouvel essai à ' + new Date(p.quota.lastQuota.retryAt).toLocaleTimeString('fr-BE', { hour: '2-digit', minute: '2-digit' }) + '.<button data-a="tab" data-id="set">Réglages</button></div>';
    if (p.budget && p.budget.blocked) h += '<div class="banner warn">Plafond mensuel atteint pour ' + esc(p.label) + ' (' + fmtEur(p.budget.used) + ' sur ' + fmtEur(p.budget.cap) + ') : les analyses sont mises en attente.<button data-a="tab" data-id="set">Réglages</button></div>';
    else if (p.budget && p.budget.alert) h += '<div class="banner warn">' + esc(p.label) + ' : ' + Math.round(p.budget.ratio * 100) + ' % du plafond mensuel consommé (' + fmtEur(p.budget.used) + ' sur ' + fmtEur(p.budget.cap) + ').</div>';
  });
  var main = (S.providers || []).filter(function (p) { return p.id === S.settings.providers.classif; })[0];
  if (main && (!main.hasKey || !main.enabled)) h += '<div class="banner info">' + I(IC.spark, 18) + '<span>L\'IA n\'est pas encore configurée : les notes sont enregistrées mais pas analysées.</span><button data-a="tab" data-id="set">Configurer</button></div>';
  el.innerHTML = h;
}

function renderHome() {
  // Des filtres pointant vers un carnet ou un tag supprimé ne doivent pas vider l'écran.
  if (F.cat && F.cat !== '__none' && !nb(F.cat)) F.cat = null;
  F.tags = F.tags.filter(function (id) { return tagById(id); });
  var list = filtered(), active = F.cat || F.tags.length || F.q.trim() || dateRange();
  var nf = filterCount();
  $('#fbadge').textContent = nf || '';
  $('#fbadge').hidden = !nf;
  $('#fbtn').setAttribute('aria-label', 'Filtres' + (nf ? ' (' + nf + ' actif' + (nf > 1 ? 's' : '') + ')' : ''));
  renderActive();
  renderFilterPanel();
  var cv = curView(), hc = homeNb();
  $$('[data-a="view"]').forEach(function (b) {
    if (b.dataset.id === 'table' || b.dataset.id === 'kanban' || b.dataset.id === 'calendar') b.hidden = !(hc && viewApplicable(hc, b.dataset.id));
    b.setAttribute('aria-pressed', String(b.dataset.id === cv));
  });
  $('#resinfo').textContent = active ? plural(list.length, 'note', 'notes') + ' sur ' + live().length : '';
  $('#qclear').hidden = !F.q;
  var toread = live().filter(function (n) { return n.read === 'todo'; }).length;
  $('#toreadbadge').hidden = !toread;
  $('#toreadbadge').textContent = toread > 99 ? '99+' : toread;
  $('#tab-toread').setAttribute('aria-label', 'À lire' + (toread ? ' (' + toread + ')' : ''));
  var nready = list.filter(function (n) { return n.status === 'ready' && n.type !== 'synthesis'; }).length;
  $('#synth').hidden = !nready;
  $('#askbtn').hidden = !aiOn() || !live().some(function (n) { return n.status === 'ready' && n.type !== 'synthesis'; });
  $('#synth').setAttribute('aria-label', 'Synthèse des ' + plural(nready, 'note affichée', 'notes affichées'));
  $('#synth').title = 'Synthèse des ' + plural(nready, 'note', 'notes');
  renderQuickCats();
  var pend = live().filter(function (n) { return n.status === 'pending' || n.status === 'error'; });
  var calls = pend.reduce(function (a, n) { return a + 1 + ((n.type === 'voice' && !n.transcript) || (n.type === 'image' && !n.description && !n.content) ? 1 : 0); }, 0);
  $('#pendbar').innerHTML = pend.length ? '<div class="pendbar"><span>' + plural(pend.length, 'note à analyser', 'notes à analyser') + '</span><button class="btn primary" style="height:44px" data-a="analyze-all">Tout analyser · ≈ ' + plural(calls, 'appel', 'appels') + '</button></div>' : '';
  var showOutbox = !active ? outbox.map(outboxCard).join('') : '';
  if (cv === 'agenda') { $('#grid').className = 'pv'; $('#grid').innerHTML = agendaView(list); return; }
  var pvMode = cv === 'table' || cv === 'kanban' || cv === 'calendar';
  $('#grid').className = pvMode ? 'pv' : cv === 'list' ? 'rows' : 'grid';
  if (pvMode) { $('#grid').innerHTML = renderPropView(list, hc, cv); layoutMasonry(); return; }
  $('#grid').innerHTML = showOutbox + (list.length ? list.map(function (n) { return VIEW === 'list' ? listRow(n, F.q) : card(n, F.q); }).join('') :
    (showOutbox ? '' : '<div class="empty"><h3>' + (active ? 'Aucune note ne correspond' : 'Aucune note pour l\'instant') + '</h3><p>' + (active ? 'Essayez un autre mot ou retirez un filtre.' : 'Ajoutez un texte, un vocal ou une image : le classement se fait tout seul.') + '</p></div>'));
  layoutMasonry();
}

/* Maçonnerie : la grille garde l'ordre de lecture (gauche à droite), mais chaque
   carte n'occupe que la hauteur dont elle a besoin, sans trou sous les petites.
   Un ResizeObserver recalcule à chaque changement de taille (fenêtre, image chargée). */
var masonryRO = window.ResizeObserver ? new ResizeObserver(function (entries) { entries.forEach(function (e) { masonrySpan(e.target); }); }) : null;
function masonrySpan(el) {
  var g = el.parentNode;
  if (!g || !g.classList.contains('masonry')) return;
  var gap = parseFloat(getComputedStyle(g).columnGap) || 0;
  el.style.gridRowEnd = 'span ' + Math.max(1, Math.ceil((el.getBoundingClientRect().height + gap) / 2));
}
function layoutMasonry() {
  var g = $('#grid');
  if (masonryRO) masonryRO.disconnect();
  if (!masonryRO || curView() !== 'cards') return; // sans ResizeObserver : grille simple
  g.classList.add('masonry');
  Array.prototype.forEach.call(g.children, function (el) { masonrySpan(el); masonryRO.observe(el); });
}

/* Carnets rapides, juste au-dessus de la recherche : un toucher filtre sur le carnet. */
function renderQuickCats() {
  var box = $('#qchips');
  if (!box) return;
  var all = live();
  var cats = S.notebooks.map(function (c) { return { c: c, k: all.filter(function (n) { return n.notebookId === c.id; }).length }; })
    .sort(function (a, b) { return b.k - a.k || a.c.name.localeCompare(b.c.name, 'fr'); });
  var check = all.filter(function (n) { return n.type !== 'synthesis' && n.status === 'ready' && (!n.notebookId || n.needsReview); }).length;
  var b = function (id, label, cls) { return '<button type="button" class="qchip' + (cls ? ' ' + cls : '') + '" data-a="fcat" data-id="' + id + '" aria-pressed="' + ((F.cat || '') === id) + '">' + label + '</button>'; };
  box.innerHTML = b('', 'Tout') + cats.map(function (x) { return b(x.c.id, '<i class="dot"></i>' + esc(x.c.name), 'cat-' + x.c.color); }).join('') +
    (check || F.cat === '__none' ? b('__none', I(IC.help, 14) + 'À vérifier', 'chk') : '');
  box.hidden = !S.notebooks.length;
}

/* Onglet « À lire » : la liste des notes à consulter, marquées lues d'un toucher. */
var TR = 'todo';
function renderToread() {
  var all = live();
  var todo = all.filter(function (n) { return n.read === 'todo'; }).sort(function (a, b) { return b.createdAt - a.createdAt; });
  var done = all.filter(function (n) { return n.read === 'done'; }).sort(function (a, b) { return (b.readAt || 0) - (a.readAt || 0); });
  var list = TR === 'done' ? done : todo;
  var row = function (n) {
    var c = nb(n.notebookId);
    var meta = [c ? esc(c.name) : '', n.links && n.links[0] && n.links[0].site ? esc(n.links[0].site) : TYPE_LABEL[n.type]].filter(Boolean).join(' · ');
    return '<li class="trow" data-id="' + n.id + '"><button type="button" class="trow-open" data-a="open" data-id="' + n.id + '"><small>' + meta + (n.read === 'done' && n.readAt ? ' · lue ' + esc(fmtDate(n.readAt)) : '') + '</small><b>' + esc(n.title) + '</b></button>' +
      '<button type="button" class="trow-chk' + (n.read === 'done' ? ' on' : '') + '" data-a="read-toggle" data-id="' + n.id + '" aria-label="' + (n.read === 'done' ? 'Remettre à lire' : 'Marquer comme lue') + '">' + I(n.read === 'done' ? IC.bookmark : IC.check, 22) + '</button></li>';
  };
  $('#view-toread').innerHTML =
    '<p class="sub tr-sub">' + (TR === 'done' ? plural(done.length, 'note lue', 'notes lues') : todo.length ? plural(todo.length, 'note en attente', 'notes en attente') : '') + '</p>' +
    (list.length ? '<ul class="tlist">' + list.map(row).join('') + '</ul>' :
      '<div class="empty"><h3>' + (TR === 'done' ? 'Aucune note lue' : 'Rien à lire') + '</h3><p>' + (TR === 'done' ? 'Les notes marquées lues apparaîtront ici.' : 'Une note avec un lien est mise « à lire » d\'office. Glissez une carte vers la droite pour l\'ajouter.') + '</p></div>') +
    '<div class="tabdock"><div class="modes seg2" role="group" aria-label="Lecture"><button type="button" data-a="trmode" data-id="todo" aria-pressed="' + (TR === 'todo') + '">À lire · ' + todo.length + '</button><button type="button" data-a="trmode" data-id="done" aria-pressed="' + (TR === 'done') + '">Lues · ' + done.length + '</button></div></div>';
}

/* Onglet Réglages : consommation IA du mois et raccourcis, puis les réglages. */
function renderMeHead() {
  var box = $('#me-head');
  if (!box || !S.settings) return;
  var p = (S.providers || []).filter(function (x) { return x.id === S.settings.providers.classif; })[0];
  var b = p && p.budget;
  var meter = '';
  if (b && b.cap) {
    var pct = Math.min(100, Math.round((b.ratio || 0) * 100));
    meter = '<section class="mecard"><div class="kv"><b>IA ce mois-ci</b><span class="mebig">' + pct + ' %</span></div><div class="meter' + (b.blocked ? ' blocked' : b.alert ? ' alert' : '') + '"><i style="width:' + pct + '%"></i></div><p class="sub" style="margin:0">' + esc(p.label) + ' · ' + fmtEur(b.used) + ' sur ' + fmtEur(b.cap) + ' · alerte à 80 %</p></section>';
  }
  var check = live().filter(function (n) { return n.type !== 'synthesis' && n.status === 'ready' && (!n.notebookId || n.needsReview); }).length;
  var trashed = S.notes.filter(function (n) { return n.trashedAt; }).length;
  var tile = function (act, id, icon, label) { return '<button type="button" class="metile" data-a="' + act + '"' + (id ? ' data-id="' + id + '"' : '') + '>' + I(icon, 22) + '<span>' + label + '</span></button>'; };
  box.innerHTML = meter + '<div class="metiles">' +
    tile('hist-open', '', IC.synthesis, 'Synthèses' + (S.synthesesCount ? ' · ' + S.synthesesCount : '')) +
    tile('qcat', '__none', IC.help, 'À vérifier' + (check ? ' · ' + check : '')) +
    tile('trash-open', '', '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>', 'Corbeille' + (trashed ? ' · ' + trashed : '')) + '</div>';
}

function renderCats() {
  var st = S.settings;
  var def = '<option value="">Choisi par l\'IA (aucun défaut)</option>' + S.notebooks.map(function (c) { return '<option value="' + c.id + '"' + (st.defaultNotebook === c.id ? ' selected' : '') + '>' + esc(c.name) + '</option>'; }).join('');
  var rows = S.notebooks.map(function (c) {
    var k = live().filter(function (n) { return n.notebookId === c.id; }).length;
    return '<button class="row cat-' + c.color + '" data-a="cat-edit" data-id="' + c.id + '"><i class="dot"></i><span class="rt"><b>' + esc(c.name) + (st.defaultNotebook === c.id ? ' <small>· par défaut</small>' : '') + (c.ownerName ? ' <small>· de ' + esc(c.ownerName) + (c.role === 'edit' ? '' : ' · lecture') + '</small>' : (c.shares || []).length ? ' <small>· partagé</small>' : '') + '</b><span>' + (c.needsDesc || !c.desc ? '<em>Description à compléter pour guider le classement.</em>' : esc(c.desc)) + '</span></span><span class="n">' + k + '</span></button>';
  }).join('') || '<div class="empty">Aucun carnet.</div>';
  var tags = S.tags.map(function (t) {
    var k = live().filter(function (n) { return n.tagIds.indexOf(t.id) > -1; }).length;
    return '<button class="chip" data-a="tag-edit" data-id="' + t.id + '" style="height:44px;font-size:14px">#' + esc(t.name) + ' · ' + k + '</button>';
  }).join('');
  var r = S.retri;
  var retriInfo = r ? (r.status === 'running' ? 'Re-tri en cours : ' + r.done + ' / ' + r.total + ' notes examinées.' : 'Dernier re-tri le ' + fmtFull(r.date) + ' : ' + plural(r.items.length, 'note déplacée', 'notes déplacées') + '.') : '';
  $('#view-cats').innerHTML =
    '<div class="list">' + rows + '</div>' +
    '<div class="tabdock"><button class="btn" data-a="retri-open">' + I(IC.spark, 18) + 'Relancer le tri</button><button class="btn primary" data-a="cat-new">' + I('<path d="M12 5v14M5 12h14"/>', 18) + 'Nouveau carnet</button></div>' +
    '<form class="panel" id="ctxform" style="margin-top:20px"><h3>Description de votre carnet de notes</h3>' +
    '<p class="sub" style="margin:0">Qui vous êtes, à quoi servent vos notes, vos sujets du moment. L\'IA la lit à chaque classement pour choisir le bon carnet.</p>' +
    '<textarea id="ctx" class="field" rows="4" maxlength="1500" placeholder="ex. Enseignante en sciences, je note des idées de cours, des lectures sur l\'IA en éducation et les tâches du ranch (chevaux, travaux, factures).">' + esc(st.context || '') + '</textarea>' +
    '<div class="help"><span>Restez bref : quelques phrases suffisent, et chaque mot est envoyé à chaque classement.</span></div>' +
    '<div class="actions"><button type="submit" class="btn primary">Enregistrer la description</button></div></form>' +
    '<p class="sub">Chaque carnet a aussi sa propre description (« Ce qu\'il doit contenir ») : touchez un carnet pour la compléter. Une note n\'appartient qu\'à un seul carnet.</p>' +
    '<div style="margin-top:12px"><label class="l" for="defcat">Carnet par défaut des nouvelles notes</label><select id="defcat" class="field" data-set="defaultNotebook">' + def + '</select><div class="help"><span>Modifiable note par note à la création. Un carnet choisi à la création n\'est jamais changé par l\'IA.</span></div></div>' +
    '<div class="sec"><h2>Tags</h2></div>' +
    '<div class="chips tags" style="flex-wrap:wrap;overflow:visible">' + tags + '</div>' +
    '<form class="tagform" id="tagform" autocomplete="off"><label for="newtag" class="l" style="width:100%;margin:0">Nouveau tag</label><input id="newtag" placeholder="ex. voyage" maxlength="30"><button type="submit" class="btn primary">Ajouter</button></form>' +
    '<div class="sec"><h2>Fusion et re-tri</h2></div>' +
    '<div class="actions" style="margin-top:12px"><button class="btn" data-a="merge-open" data-id="notebook">Fusionner des carnets</button><button class="btn" data-a="merge-open" data-id="tag">Fusionner des tags</button></div>' +
    (retriInfo ? '<p class="help"><span>' + esc(retriInfo) + '</span>' + (r && r.items.length ? ' <button class="linkbtn" data-a="retri-recap">Voir le récapitulatif</button>' : '') + '</p>' : '') +
    '<p class="help"><span>Renommer, supprimer et fusionner n\'appellent jamais l\'IA. Seul le re-tri, lancé par vous, le fait.</span></p>';
}

var TAB_TITLE = { home: 'Mes notes', cats: 'Carnets', tasks: 'Tâches', toread: 'À lire', set: 'Réglages', account: 'Mon compte' };
var TAB_VIEW = { home: 'view-home', cats: 'view-cats', tasks: 'view-tasks', toread: 'view-toread', set: 'view-settings', account: 'view-account' };
function setTab(t) {
  if (carMode && t !== tab) { carMode = false; document.body.classList.remove('carmode'); }
  if (!TAB_TITLE[t]) t = 'home';
  tab = t;
  document.body.dataset.tab = t;
  $('#vtitle').textContent = TAB_TITLE[t];
  Object.keys(TAB_VIEW).forEach(function (k) {
    $('#' + TAB_VIEW[k]).hidden = k !== t;
    var b = $('#tab-' + k);
    if (b) b.setAttribute('aria-selected', String(k === t));
  });
  // Mon compte s'ouvre depuis l'icône en haut à droite, hors de la barre d'onglets.
  if (t === 'account') $('#acctbtn').setAttribute('aria-current', 'page'); else $('#acctbtn').removeAttribute('aria-current');
  if (t === 'set') setDirty = false;
  if (t === 'account') accountLoaded = false;
  if (S.user && S.settings) render();
}

/* ---------- Tâches : cases à cocher des notes ---------- */
// Barre de progression sur la carte (« 2/3 ») quand la note contient des tâches.
function todoBar(n) {
  if (!tasksOn()) return '';
  var s = todoStats(n);
  if (!s.total) return '';
  var late = (n.todos || []).some(function (t) { var d = todoDue(n, t); return !t.done && d && d < todayStr(); });
  return '<div class="tprog' + (late ? ' late' : '') + '" role="img" aria-label="' + s.done + ' tâche' + (s.done > 1 ? 's' : '') + ' faite' + (s.done > 1 ? 's' : '') + ' sur ' + s.total + (late ? ', une en retard' : '') + '"><span><i style="width:' + Math.round(s.done / s.total * 100) + '%"></i></span><small>' + s.done + '/' + s.total + '</small></div>';
}
// Toutes les tâches non terminées (ou terminées) des notes hors corbeille.
function todoDue(n, t) { return t.due || n.due || null; }
function allTodos() {
  var out = [];
  live().forEach(function (n) { (n.todos || []).forEach(function (t) { out.push({ n: n, t: Object.assign({}, t, { due: todoDue(n, t), time: t.time || n.dueTime || null }) }); }); });
  return out;
}
function renderTasksTab() {
  var on = tasksOn();
  $('#tab-set').hidden = !isAdmin();
  $('#tab-tasks').hidden = !on;
  document.body.classList.toggle('has-tasks', on);
  var open = on ? allTodos().filter(function (x) { return !x.t.done; }) : [];
  var late = open.filter(function (x) { return x.t.due && x.t.due < todayStr(); }).length;
  var b = $('#tasksbadge');
  b.hidden = !open.length;
  b.textContent = open.length > 99 ? '99+' : open.length;
  b.classList.toggle('late', !!late);
  $('#tab-tasks').setAttribute('aria-label', 'Tâches' + (open.length ? ' (' + open.length + ' à faire' + (late ? ', ' + late + ' en retard' : '') + ')' : ''));
}
var TK = { mode: 'todo', nb: '', calf: 'both', who: '' };
// Page Notes, vue « Calendrier » : les notes affichées (filtres compris) à leur date limite, et leurs tâches.
function agendaView(list) {
  var all = [];
  if (tasksOn()) list.forEach(function (n) { (n.todos || []).forEach(function (t) { all.push({ n: n, t: Object.assign({}, t, { due: todoDue(n, t) }) }); }); });
  var out = tasksCalendar(all, list.filter(function (n) { return n.due && n.type !== 'synthesis'; }));
  var none = !list.some(function (n) { return n.due || (tasksOn() && (n.todos || []).some(function (t) { return !t.done && t.due; })); });
  return out + (none ? '<div class="help"><span>Aucune date limite pour l\'instant. Ajoutez-en une en modifiant une note, ou laissez l\'IA la détecter (« pour mardi prochain »).</span></div>' : '');
}
// Calendrier mensuel des échéances de tâches : un clic ouvre la note.
function tasksCalendar(all, notes) {
  var first = new Date(PV.y, PV.m, 1), lead = (first.getDay() + 6) % 7, days = new Date(PV.y, PV.m + 1, 0).getDate();
  var by = {}, undated = 0, today = todayStr(), cells = '';
  var f = TK.calf, showT = f !== 'notes', showN = f !== 'tasks';
  if (showN) notes.forEach(function (n) { (by[n.due] = by[n.due] || []).push({ n: n, label: n.title, title: 'Note : ' + n.title, kind: 'note' }); });
  if (showT) all.forEach(function (x) { if (x.t.done) return; if (!x.t.due) { undated++; return; } (by[x.t.due] = by[x.t.due] || []).push({ n: x.n, label: x.t.text, title: x.n.title + ' : ' + x.t.text, kind: 'task' }); });
  var seg = '<div class="modes small" role="group" aria-label="Afficher dans le calendrier">' + [['both', 'Notes et tâches'], ['notes', 'Notes'], ['tasks', 'Tâches']].map(function (b) { return '<button type="button" data-a="tkcal" data-id="' + b[0] + '" aria-pressed="' + (f === b[0]) + '">' + b[1] + '</button>'; }).join('') + '</div>';
  ['lun', 'mar', 'mer', 'jeu', 'ven', 'sam', 'dim'].forEach(function (d) { cells += '<div class="ch">' + d + '</div>'; });
  for (var i = 0; i < lead; i++) cells += '<div class="cd out"></div>';
  for (var d = 1; d <= days; d++) {
    var key = PV.y + '-' + String(PV.m + 1).padStart(2, '0') + '-' + String(d).padStart(2, '0'), its = by[key] || [];
    cells += '<div class="cd' + (key === today ? ' today' : '') + '"><span class="cn">' + d + '</span>' + its.slice(0, 3).map(function (x) { var c = nb(x.n.notebookId); return '<button type="button" class="cev' + (c ? ' cat-' + c.color : '') + (x.kind === 'note' ? ' cev-note' : '') + '" data-a="open" data-id="' + x.n.id + '" title="' + esc(x.title) + '">' + (x.kind === 'note' ? '<b>Note</b> ' : '') + esc(x.label) + '</button>'; }).join('') + (its.length > 3 ? '<small class="muted">+ ' + (its.length - 3) + '</small>' : '') + '</div>';
  }
  var label = first.toLocaleDateString('fr-BE', { month: 'long', year: 'numeric' });
  return seg + '<div class="cal-top"><button type="button" class="iconbtn" data-a="calnav" data-id="-1" aria-label="Mois précédent">‹</button><b>' + esc(label) + '</b><button type="button" class="iconbtn" data-a="calnav" data-id="1" aria-label="Mois suivant">›</button><button type="button" class="btn" style="height:40px" data-a="calnav" data-id="0">Aujourd\'hui</button></div>' +
    '<div class="cal">' + cells + '</div>' + (showT && undated ? '<p class="sub">' + plural(undated, 'tâche sans date n\'apparaît pas', 'tâches sans date n\'apparaissent pas') + ' dans le calendrier.</p>' : '');
}
function renderTasks() {
  var today = todayStr();
  var week = new Date(); week.setDate(week.getDate() + 7);
  var weekStr = week.getFullYear() + '-' + String(week.getMonth() + 1).padStart(2, '0') + '-' + String(week.getDate()).padStart(2, '0');
  var inNb = function (x) { return (!TK.nb || (TK.nb === '__none' ? !x.n.notebookId : x.n.notebookId === TK.nb)) && (TK.who !== 'me' || (S.user && x.t.assignee === S.user.id)); };
  var all = allTodos().filter(inNb);
  var open = all.filter(function (x) { return !x.t.done; });
  var done = all.filter(function (x) { return x.t.done; }).sort(function (a, b) { return (b.t.doneAt || 0) - (a.t.doneAt || 0); }).slice(0, 100);
  var byDue = function (a, b) { var ka = (a.t.due || '9') + (a.t.time || '99:99'), kb = (b.t.due || '9') + (b.t.time || '99:99'); return ka < kb ? -1 : ka > kb ? 1 : a.n.createdAt - b.n.createdAt; };
  var row = function (x) {
    var c = nb(x.n.notebookId);
    var due = x.t.due ? '<span class="tdue' + (!x.t.done && x.t.due < today ? ' late' : x.t.due === today ? ' today' : '') + '">' + esc((x.t.due === today ? 'Aujourd\'hui' : fmtDay(x.t.due)) + (x.t.time ? ' · ' + x.t.time : '')) + '</span>' : '';
    return '<li class="trow' + (x.t.done ? ' isdone' : '') + '"><button type="button" class="trow-open" data-a="open" data-id="' + x.n.id + '"><small>' + (c ? esc(c.name) + ' · ' : '') + esc(x.n.title) + (x.t.assignee ? ' · pour ' + esc(userName(x.t.assignee)) : '') + (due ? ' · ' : '') + due + '</small><b>' + esc(x.t.text) + '</b></button>' +
      '<button type="button" class="trow-chk' + (x.t.done ? ' on' : '') + '" data-a="todo-toggle" data-id="' + x.n.id + '" data-tid="' + x.t.id + '" role="checkbox" aria-checked="' + x.t.done + '" aria-label="' + (x.t.done ? 'Rouvrir' : 'Terminer') + ' : ' + esc(x.t.text) + '">' + I(IC.check, 22) + '</button></li>';
  };
  var groups = [
    ['En retard', open.filter(function (x) { return x.t.due && x.t.due < today; }), 'late'],
    ['Aujourd\'hui', open.filter(function (x) { return x.t.due === today; })],
    ['Cette semaine', open.filter(function (x) { return x.t.due && x.t.due > today && x.t.due <= weekStr; })],
    ['Plus tard', open.filter(function (x) { return x.t.due && x.t.due > weekStr; })],
    ['Sans date', open.filter(function (x) { return !x.t.due; })]
  ];
  var body;
  if (TK.mode === 'cal') {
    body = tasksCalendar(all, live().filter(function (n) { return n.due && n.type !== 'synthesis' && inNb({ n: n }); }));
  } else if (TK.mode === 'done') {
    body = done.length ? '<ul class="tlist">' + done.map(row).join('') + '</ul>' : '<div class="empty"><h3>Aucune tâche terminée</h3><p>Les tâches cochées apparaîtront ici.</p></div>';
  } else {
    body = groups.filter(function (g) { return g[1].length; }).map(function (g) {
      return '<h3 class="tgrp' + (g[2] ? ' ' + g[2] : '') + '">' + g[0] + ' · ' + g[1].length + '</h3><ul class="tlist">' + g[1].sort(byDue).map(row).join('') + '</ul>';
    }).join('') || '<div class="empty"><h3>Rien à faire</h3><p>Ouvrez une note et ajoutez-y des tâches : elles seront rassemblées ici, avec leur échéance.</p></div>';
  }
  var sel = '<select id="tkcat" class="field tkcat" aria-label="Carnet"><option value="">Tous les carnets</option>' + S.notebooks.map(function (c) { return '<option value="' + c.id + '"' + (TK.nb === c.id ? ' selected' : '') + '>' + esc(c.name) + '</option>'; }).join('') + '<option value="__none"' + (TK.nb === '__none' ? ' selected' : '') + '>Sans carnet</option></select>';
  if ((S.users || []).length > 1) sel += '<select id="tkwho" class="field tkcat" aria-label="Assignation"><option value="">Toutes les tâches</option><option value="me"' + (TK.who === 'me' ? ' selected' : '') + '>Assignées à moi</option></select>';
  $('#view-tasks').innerHTML = '<div class="tk-top"><p class="sub tr-sub">' + (TK.mode === 'todo' || TK.mode === 'cal' ? (open.length ? plural(open.length, 'tâche à faire', 'tâches à faire') : '') : plural(done.length, 'tâche terminée', 'tâches terminées')) + '</p>' + sel + '</div>' + body +
    '<div class="tabdock"><div class="modes seg2" role="group" aria-label="Tâches"><button type="button" data-a="tkmode" data-id="todo" aria-pressed="' + (TK.mode === 'todo') + '">À faire · ' + open.length + '</button><button type="button" data-a="tkmode" data-id="done" aria-pressed="' + (TK.mode === 'done') + '">Terminées · ' + all.filter(function (x) { return x.t.done; }).length + '</button></div></div>';
}

/* ---------- Propriétés et vues d'un carnet : tableau, kanban, calendrier ---------- */
var PV = { kprop: '', cprop: '', y: new Date().getFullYear(), m: new Date().getMonth() };
function homeNb() { return F.cat && F.cat !== '__none' ? nb(F.cat) : null; }
function viewApplicable(c, mode) {
  if (!c || !viewsOn()) return false;
  if (mode === 'kanban') return nbProps(c).some(function (p) { return p.type === 'select'; });
  if (mode === 'calendar') return nbProps(c).some(function (p) { return p.type === 'date'; });
  return mode === 'table';
}
// Vue réellement affichée : celle du carnet filtré si elle s'applique, sinon cartes ou liste.
function curView() {
  var c = homeNb();
  if (c && viewsOn()) { var v = nbViewGet(c.id); if (v && viewApplicable(c, v)) return v; }
  return VIEW;
}
function propSel(c, type, key) {
  var ps = nbProps(c).filter(function (p) { return p.type === type; });
  var p = ps.filter(function (x) { return x.id === PV[key]; })[0] || ps[0];
  PV[key] = p ? p.id : '';
  return { list: ps, cur: p };
}
function propChooser(sel, label) {
  if (sel.list.length < 2) return '';
  return '<label class="pv-sel"><span>' + label + '</span><select class="field" data-pvprop="' + (sel.cur.type === 'select' ? 'kprop' : 'cprop') + '">' + sel.list.map(function (p) { return '<option value="' + p.id + '"' + (p.id === sel.cur.id ? ' selected' : '') + '>' + esc(p.name) + '</option>'; }).join('') + '</select></label>';
}
function renderPropView(list, c, mode) {
  var notes = list.filter(function (n) { return n.type !== 'synthesis'; });
  if (!notes.length) return '<div class="empty"><h3>Aucune note à afficher</h3><p>Retirez un filtre ou ajoutez une note dans ce carnet.</p></div>';
  if (mode === 'kanban') return pvKanban(notes, c);
  if (mode === 'calendar') return pvCalendar(notes, c);
  return pvTable(notes, c);
}
function pvTable(notes, c) {
  var props = nbProps(c);
  var head = '<th>Titre</th><th>Créée</th>' + props.map(function (p) { return '<th>' + esc(p.name) + '</th>'; }).join('') + '<th>Tags</th>';
  var rows = notes.map(function (n) {
    var cells = props.map(function (p) {
      if (p.type === 'relation') return '<td>' + relChips(n, p) + '</td>';
      var v = propValue(n, p), t = esc(propShow(p, v));
      var num = p.type === 'number' || CALC[p.type];
      return '<td' + (num ? ' class="num"' : '') + '>' + (p.type === 'select' && v !== '' ? '<span class="chip cat cat-' + c.color + '"><i class="dot"></i>' + t + '</span>' : t) + '</td>';
    }).join('');
    var tags = n.tagIds.map(function (id) { var t = tagById(id); return t ? '<span class="chip">#' + esc(t.name) + '</span>' : ''; }).join(' ');
    return '<tr data-a="open" data-id="' + n.id + '" tabindex="0" role="button"><td class="pt-title">' + esc(n.title) + todoMini(n) + '</td><td>' + esc(fmtDate(n.createdAt)) + '</td>' + cells + '<td>' + tags + '</td></tr>';
  }).join('');
  return '<div class="ptable-w"><table class="ptable"><thead><tr>' + head + '</tr></thead><tbody>' + rows + '</tbody>' + pvFoot(notes, props) + '</table></div>';
}
// Notes liées d'une cellule Relation : un bouton par note.
function relChips(n, p) {
  return relNotes(n, p).map(function (x) { return '<button type="button" class="mention" data-a="open" data-id="' + x.id + '" title="Ouvrir la note">' + esc(x.title) + '</button>'; }).join(' ');
}
// Ligne de totaux : somme, moyenne, min, max ou nombre, au choix par colonne (carnet > Propriétés).
function pvFoot(notes, props) {
  if (!props.some(function (p) { return p.agg; })) return '';
  var cells = props.map(function (p) {
    if (!p.agg) return '<td></td>';
    var nums = notes.map(function (n) { return propNum(n, p); }).filter(function (x) { return x !== null; });
    return '<td class="num"><small>' + AGG_LABEL[p.agg] + '</small> <b>' + fmtNum(Formula.aggregate(p.agg, nums)) + '</b></td>';
  }).join('');
  return '<tfoot><tr><td class="pt-title">Totaux · ' + plural(notes.length, 'note', 'notes') + '</td><td></td>' + cells + '<td></td></tr></tfoot>';
}
function todoMini(n) { var s = tasksOn() ? todoStats(n) : { total: 0 }; return s.total ? ' <small class="muted">' + s.done + '/' + s.total + '</small>' : ''; }
function pvKanban(notes, c) {
  var sel = propSel(c, 'select', 'kprop'), p = sel.cur;
  var cols = p.options.concat(['']).map(function (o) {
    var items = notes.filter(function (n) { var v = propValue(n, p); return o === '' ? !v || p.options.indexOf(v) < 0 : v === o; });
    var cards = items.map(function (n) {
      var due = (n.todos || []).filter(function (t) { var d = todoDue(n, t); return !t.done && d && d < todayStr(); }).length;
      return '<div class="kcard" draggable="true" data-nid="' + n.id + '"><button type="button" class="ktitle" data-a="open" data-id="' + n.id + '">' + esc(n.title) + '</button>' + todoBar(n) +
        '<div class="kfoot"><select class="kmove" data-nid="' + n.id + '" aria-label="Déplacer : ' + esc(n.title) + '"><option value="">Sans valeur</option>' + p.options.map(function (x) { return '<option' + (propValue(n, p) === x ? ' selected' : '') + '>' + esc(x) + '</option>'; }).join('') + '</select>' + (due ? '<span class="tdue late">en retard</span>' : '') + '</div></div>';
    }).join('');
    return '<div class="kcol" data-val="' + esc(o) + '"><h3>' + (o === '' ? '<span class="muted">Sans valeur</span>' : esc(o)) + ' <small>' + items.length + '</small></h3>' + (cards || '<div class="kempty">Déposez une note ici</div>') + '</div>';
  }).join('');
  return propChooser(sel, 'Colonnes') + '<div class="kanban" data-pid="' + p.id + '">' + cols + '</div>';
}
function pvCalendar(notes, c) {
  var sel = propSel(c, 'date', 'cprop'), p = sel.cur;
  var first = new Date(PV.y, PV.m, 1), lead = (first.getDay() + 6) % 7, days = new Date(PV.y, PV.m + 1, 0).getDate();
  var by = {}, undated = 0;
  notes.forEach(function (n) { var v = propValue(n, p); if (!v) { undated++; return; } (by[v] = by[v] || []).push(n); });
  var today = todayStr(), cells = '';
  ['lun', 'mar', 'mer', 'jeu', 'ven', 'sam', 'dim'].forEach(function (d) { cells += '<div class="ch">' + d + '</div>'; });
  for (var i = 0; i < lead; i++) cells += '<div class="cd out"></div>';
  for (var d = 1; d <= days; d++) {
    var key = PV.y + '-' + String(PV.m + 1).padStart(2, '0') + '-' + String(d).padStart(2, '0'), its = by[key] || [];
    cells += '<div class="cd' + (key === today ? ' today' : '') + '"><span class="cn">' + d + '</span>' + its.slice(0, 3).map(function (n) { return '<button type="button" class="cev cat-' + c.color + '" data-a="open" data-id="' + n.id + '" title="' + esc(n.title) + '">' + esc(n.title) + '</button>'; }).join('') + (its.length > 3 ? '<small class="muted">+ ' + (its.length - 3) + '</small>' : '') + '</div>';
  }
  var label = first.toLocaleDateString('fr-BE', { month: 'long', year: 'numeric' });
  return propChooser(sel, 'Date') + '<div class="cal-top"><button type="button" class="iconbtn" data-a="calnav" data-id="-1" aria-label="Mois précédent">‹</button><b>' + esc(label) + '</b><button type="button" class="iconbtn" data-a="calnav" data-id="1" aria-label="Mois suivant">›</button><button type="button" class="btn" style="height:40px" data-a="calnav" data-id="0">Aujourd\'hui</button></div>' +
    '<div class="cal">' + cells + '</div>' + (undated ? '<p class="sub">' + plural(undated, 'note sans date n\'apparaît pas', 'notes sans date n\'apparaissent pas') + ' dans le calendrier.</p>' : '');
}
