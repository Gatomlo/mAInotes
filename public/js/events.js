/* Gestion des clics, saisies et raccourcis clavier (délégation sur le document). */
'use strict';

function analyze(id, extra) {
  return api('POST', 'notes/' + id + '/analyze', extra || {}).then(function (r) { upsertNote(r.note); render(); scheduleSync(); if (modal === 'detail') openDetail(id); }, fail);
}

// Teste la clé et recharge la liste des modèles disponibles dans les menus.
function testKey(p) {
  var out = $('#ktest-' + p);
  if (out) out.textContent = 'Test en cours…';
  var pending = setDirty ? saveSettings() : Promise.resolve();
  return pending.then(function () { return api('POST', 'keys/' + p + '/test', {}); }).then(function (r) {
    return api('GET', 'state').then(function (d) {
      S.providers = d.providers; saveCache();
      var prov = S.providers.filter(function (x) { return x.id === p; })[0];
      var box = $('#models-' + p);
      if (box && prov) {
        $$('select', box).forEach(function (sel) {
          var k = sel.id.split('-').pop();
          var tmp = document.createElement('div');
          tmp.innerHTML = modelSelect(prov, k, sel.value);
          sel.innerHTML = tmp.firstChild.innerHTML;
        });
      }
      var n = (r.models && r.models.chat || []).length;
      var o = $('#ktest-' + p);
      if (o) o.innerHTML = '<span class="ok">Connexion réussie.</span> ' + n + (n > 1 ? ' modèles disponibles' : ' modèle disponible') + ' : choisissez-les dans « Modèles ».';
    });
  }, function (e) { var o = $('#ktest-' + p); if (o) o.innerHTML = '<span class="ko">' + esc(e.message) + '</span>'; });
}

var ACTIONS = {
  zoom: function (el) { openZoom(el.dataset.src); },
  'lb-close': closeZoom,
  reload: function () { location.reload(); },
  'pw-toggle': function (el) { var i = $('#' + el.dataset.id); var show = i.type === 'password'; i.type = show ? 'text' : 'password'; el.textContent = show ? 'Masquer' : 'Afficher'; },
  tab: function (el) { closeModal(); setTab(el.dataset.id); window.scrollTo(0, 0); },
  add: function () { openAdd('text'); },
  close: function () { if (modal === 'detail') saveDetail(true); else closeModal(); },
  flush: function () { flushOutbox(); },
  'outbox-del': function (el) { outbox = outbox.filter(function (x) { return x.clientId !== el.dataset.id; }); idbDel(el.dataset.id); render(); },

  filters: function () { openFilters(); },
  fcat: function (el) { F.cat = el.dataset.id || null; renderHome(); if (el.classList.contains('qchip')) window.scrollTo(0, 0); },
  ftag: function (el) { var id = el.dataset.id, i = F.tags.indexOf(id); if (i > -1) F.tags.splice(i, 1); else F.tags.push(id); renderHome(); },
  fread: function (el) { F.read = el.dataset.id || ''; renderHome(); },
  trmode: function (el) { TR = el.dataset.id; renderToread(); window.scrollTo(0, 0); },
  'read-toggle': function (el) { var n = noteById(el.dataset.id); if (n) setRead(n, n.read === 'todo' ? 'done' : 'todo'); },
  'todo-toggle': function (el) { todoCall(el.dataset.id, 'PATCH', '/' + el.dataset.tid, { done: el.getAttribute('aria-checked') !== 'true' }); },
  'todo-del': function (el) { todoCall(el.dataset.id, 'DELETE', '/' + el.dataset.tid); },
  'todo-add': function (el) {
    var inp = $('#todoin'), text = inp ? inp.value.trim() : '';
    if (!text) { if (inp) inp.focus(); return; }
    var dd = $('#todoin-due'), due = dd ? dd.value || null : null;
    todoCall(el.dataset.id, 'POST', '', { text: text, due: due }).then(function (ok) { var i = $('#todoin'); if (ok && i) i.focus(); });
  },
  'user-pw': function (el) {
    var pw = prompt('Nouveau mot de passe provisoire (10 caractères au moins) :');
    if (pw) api('PATCH', 'users/' + el.dataset.id, { password: pw }).then(function () { toast('Mot de passe changé : la personne devra en choisir un nouveau'); renderUsers(); }, fail);
  },
  'user-role': function (el) { api('PATCH', 'users/' + el.dataset.id, { role: el.dataset.role }).then(function () { renderUsers(); }, fail); },
  'user-del': function (el) {
    if (!confirm('Supprimer le compte de ' + el.dataset.name + ' et toutes ses notes, carnets et tags ? Les partages vers lui disparaissent.')) return;
    api('DELETE', 'users/' + el.dataset.id).then(function () { toast('Compte supprimé'); return sync(); }).then(renderUsers, fail);
  },
  'notify-enable': function () { notifyEnable(); },
  'notify-disable': function () { notifyDisable(); },
  'notify-test': function () { api('POST', 'notify/test', {}).then(function () { toast('Notification de test envoyée'); }, fail); },
  'notify-toggle': function (el) { api('PATCH', 'notify', { enabled: el.getAttribute('aria-checked') !== 'true' }).then(function () { renderNotify(); }, fail); },
  'todo-suggest': function (el) {
    if (!confirm('Partager la note avec ' + el.dataset.name + ' (elle pourra la modifier) et lui assigner cette tâche ?')) return;
    api('POST', 'notes/' + el.dataset.id + '/todos/' + el.dataset.tid + '/suggest', { accept: true }).then(function (r) { upsertNote(r.note); render(); openDetail(el.dataset.id); toast('Tâche assignée à ' + el.dataset.name); sync(); }, fail);
  },
  'todo-suggest-no': function (el) { api('POST', 'notes/' + el.dataset.id + '/todos/' + el.dataset.tid + '/suggest', { accept: false }).then(function (r) { upsertNote(r.note); render(); openDetail(el.dataset.id); }, fail); },
  'undo-append': function (el) {
    api('POST', 'notes/' + el.dataset.id + '/undo-append', { noteId: el.dataset.src }).then(function () { toast('Ajout annulé : la note d\'origine est restaurée'); return sync(); }).then(function () { openDetail(el.dataset.id); render(); }, fail);
  },
  'raw-restore': function (el) { api('PATCH', 'notes/' + el.dataset.id, { restoreRaw: true }).then(function (r) { upsertNote(r.note); render(); openDetail(el.dataset.id); toast('Transcription d\'origine restaurée'); }, fail); },
  'todo-edit': function (el) { todoOpen = todoOpen === el.dataset.tid ? null : el.dataset.tid; var n = noteById(el.dataset.id); if (n) refreshTodos(n); },
  'share-note': function (el) { openShare('note', el.dataset.id); },
  'share-nb': function (el) { openShare('nb', el.dataset.id); },
  'share-save': function () { saveShare(); },
  tkcal: function (el) { TK.calf = el.dataset.id; if (tab === 'tasks') renderTasks(); else renderHome(); },
  tkmode: function (el) { TK.mode = el.dataset.id; renderTasks(); },
  'set-feat': function (el) { var f = {}; f[el.dataset.id] = el.getAttribute('aria-checked') !== 'true'; saveSettings({ features: f }); },
  dread: function (el) { var n = curNote(); if (n) setRead(n, el.dataset.id || null).then(function () { if (modal === 'detail' && curId === n.id) openDetail(n.id, false); }); },
  'toast-undo': function () { var f = toastUndo; toastUndo = null; $('#toast').hidden = true; if (f) f(); },
  ftagmode: function (el) { F.tagMode = el.dataset.id; renderHome(); },
  frm: function (el) {
    var k = el.dataset.k;
    if (k === 'cat') F.cat = null;
    if (k === 'tag') F.tags = F.tags.filter(function (x) { return x !== el.dataset.id; });
    if (k === 'period') { F.period = ''; F.from = ''; F.to = ''; }
    if (k === 'read') F.read = '';
    renderHome();
  },
  'fp-more': function (el) { if (el.dataset.id === 'cats') FP.allCats = !FP.allCats; else FP.allTags = !FP.allTags; renderFilterPanel(); },
  // Toucher un badge sur une note filtre directement sur ce carnet ou ce tag.
  qcat: function (el) { F.cat = el.dataset.id; if (tab !== 'home') setTab('home'); else renderHome(); window.scrollTo(0, 0); },
  qtag: function (el) { if (F.tags.indexOf(el.dataset.id) < 0) F.tags.push(el.dataset.id); renderHome(); window.scrollTo(0, 0); },
  clearf: function () { F = { q: F.q, cat: null, tags: [], tagMode: 'all', read: '', period: '', from: '', to: '' }; renderHome(); },
  view: function (el) {
    var id = el.dataset.id, c = homeNb();
    if (id === 'table' || id === 'kanban' || id === 'calendar') { if (c) nbViewSet(c.id, id); }
    else { if (c) nbViewSet(c.id, null); VIEW = id; try { localStorage.setItem('mainotes-view', VIEW); } catch (e) { /* rien */ } }
    renderHome();
  },
  calnav: function (el) {
    var d = +el.dataset.id;
    if (!d) { PV.y = new Date().getFullYear(); PV.m = new Date().getMonth(); } else { var t = new Date(PV.y, PV.m + d, 1); PV.y = t.getFullYear(); PV.m = t.getMonth(); }
    if (tab === 'tasks' && TK.mode === 'cal') renderTasks(); else renderHome();
  },
  'pe-add': function () { peSync(); ce.props.push({ name: '', type: 'text' }); peRender(); var r = $$('#peditor .pe-name'); if (r.length) r[r.length - 1].focus(); },
  'pe-del': function (el) { peSync(); ce.props.splice(+el.dataset.id, 1); peRender(); },
  qclear: function () { F.q = ''; $('#q').value = ''; renderHome(); $('#q').focus(); },
  open: function (el) { if (modal === 'detail' && curId !== el.dataset.id) saveDetail(false); openDetail(el.dataset.id); },
  analyze: function (el) { analyze(el.dataset.id); },
  enrich: function (el) {
    el.disabled = true;
    el.textContent = 'Enrichissement en cours…';
    var save = modal === 'detail' ? saveDetail(false) : Promise.resolve();
    save.then(function () { return api('POST', 'notes/' + el.dataset.id + '/enrich', {}); }).then(function (r) {
      upsertNote(r.note); render(); if (modal === 'detail') openDetail(el.dataset.id);
      toast(r.empty ? 'Rien à ajouter pour cette note, selon l\'IA.' : 'Pistes ajoutées à la note');
    }, function (e) { fail(e); if (modal === 'detail') openDetail(el.dataset.id); });
  },
  'enrich-del': function (el) { api('DELETE', 'notes/' + el.dataset.id + '/enrichment').then(function (r) { upsertNote(r.note); render(); openDetail(el.dataset.id); }, fail); },
  describe: function (el) { analyze(el.dataset.id, { describe: true }); },
  'analyze-with': function (el) { analyze(curId, { provider: el.dataset.id }); },
  'analyze-all': function () {
    api('POST', 'notes-analyze-all', {}).then(function (r) { toast(plural(r.count, 'note envoyée', 'notes envoyées') + ' à l\'analyse'); return sync(); }, fail);
  },

  addtab: function (el) { if (add.rec && add.rec.on) return; if ($('#ntext')) add.text = $('#ntext').value; if ($('#icap')) add.caption = $('#icap').value; add.notebookId = $('#addcat').value; add.tab = el.dataset.id; renderAdd(); },
  'add-text': addText,
  tpl: function (el) {
    var t = TEMPLATES.filter(function (x) { return x.id === el.dataset.id; })[0];
    if (!t) return;
    var cur = $('#ntext') ? $('#ntext').value.trim() : '';
    add.notebookId = $('#addcat').value;
    if (add.tpl === t.id) { add.tpl = null; add.todos = []; add.text = cur === t.text ? '' : cur; }
    else {
      add.tpl = t.id; add.todos = (t.todos || []).slice();
      add.text = cur && cur !== (TEMPLATES.filter(function (x) { return x.id === add.prevTpl; })[0] || {}).text ? cur + '\n\n' + t.text : t.text;
      if (t.read) add.read = t.read === 'todo';
    }
    add.prevTpl = add.tpl;
    renderAdd();
    if ($('#w-ntext')) wFocusEnd('ntext'); else { var ta = $('#ntext'); if (ta) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); } }
  },
  'rel-off': function (el) { var n = curNote(); if (n) api('PATCH', 'notes/' + n.id, { dismissRelated: el.dataset.id }).then(function (r) { upsertNote(r.note); saveCache(); openDetail(n.id, false); }, fail); },
  'rel-link': function (el) {
    var n = curNote(), t = noteById(el.dataset.id);
    if (!n || !t) return;
    var field = n.type === 'voice' ? 'transcript' : 'content', cur = n[field] || '';
    var body = { dismissRelated: t.id }; body[field] = (cur ? cur + '\n' : '') + '[[' + t.title.replace(/[\[\]]/g, '') + ']]';
    api('PATCH', 'notes/' + n.id, body).then(function (r) { upsertNote(r.note); saveCache(); toast('Lien ajouté au texte'); openDetail(n.id, false); render(); }, fail);
  },
  'xf-open': function (el) { openTransform(el.dataset.id); },
  'xf-run': function (el) { xfRun(el.dataset.id); },
  'xf-apply': function (el) { xfApply(el.dataset.id); },
  'xf-back': function () { var id = xf && xf.id; if (id) openDetail(id, false); else closeModal(); },
  ask: openAsk,
  'ask-go': askGo,
  fmt: function (el) { var ta = $('#' + el.dataset.target); if (ta) applyInline(ta, el.dataset.id); },
  bprev: function (el) {
    var on = !previewOn();
    try { localStorage.setItem('mainotes-preview', on ? '1' : '0'); } catch (e) { /* rien */ }
    $$('.bprev-t').forEach(function (b) { b.setAttribute('aria-pressed', String(on)); });
    initPreview(el.dataset.target);
  },
  blk: function (el) {
    var ta = $('#' + el.dataset.target);
    if (!ta) return;
    var m = $('#slashm-' + el.dataset.target); if (m) m.hidden = true;
    applyBlock(ta, el.dataset.id, !!el.dataset.slash);
  },
  'table-ins': function (el) {
    var ta = $('#' + el.dataset.target), sm = $('#slashm-' + el.dataset.target);
    if (sm) sm.hidden = true;
    if (!ta) return;
    var v = ta.value, a = ta.selectionStart == null ? v.length : ta.selectionStart, s0 = v.lastIndexOf('\n', a - 1) + 1, e0 = v.indexOf('\n', a);
    if (e0 < 0) e0 = v.length;
    if (el.dataset.slash && v.slice(s0, a) === '/') v = v.slice(0, s0) + v.slice(a), a = s0, e0 = v.indexOf('\n', a) < 0 ? v.length : v.indexOf('\n', a);
    var line = v.slice(v.lastIndexOf('\n', a - 1) + 1, e0);
    var tpl = '| Date | Achat | Montant |\n| --- | --- | --- |\n|  |  |  |\n|  |  |  |\n| **Total** |  | =somme(C) |\n';
    var ins = (line.trim() ? '\n\n' : '') + tpl, at = line.trim() ? e0 : v.lastIndexOf('\n', a - 1) + 1;
    ta.value = v.slice(0, at) + ins + v.slice(at);
    var caret = at + ins.indexOf('|  |') + 2;
    ta.focus(); ta.setSelectionRange(caret, caret);
    ta.dispatchEvent(new Event('input', { bubbles: true }));
  },
  'mention-open': function (el) {
    if (el && el.dataset && el.dataset.slash) { var ta = $('#' + el.dataset.target), sm = $('#slashm-' + el.dataset.target); if (sm) sm.hidden = true; if (ta) { var v = ta.value, p = ta.selectionStart, s0 = v.lastIndexOf('\n', p - 1) + 1; if (v.slice(s0, p) === '/') { ta.value = v.slice(0, s0) + v.slice(p); ta.setSelectionRange(s0, s0); } } } var b = $('#mbox'); if (!b) return; b.dataset.target = (el && el.dataset && el.dataset.target) || ''; b.hidden = !b.hidden; if (!b.hidden) { mentionList(); $('#mq').focus(); } },
  'mention-ins': function (el) {
    var n = noteById(el.dataset.id), tgt = $('#mbox') && $('#mbox').dataset.target, ta = (tgt && $('#' + tgt)) || $('#d-content') || $('#d-transcript');
    if (!n || !ta) return;
    var ins = '[[' + n.title.replace(/[\[\]]/g, '') + ']]', a = ta.selectionStart == null ? ta.value.length : ta.selectionStart, z = ta.selectionEnd == null ? a : ta.selectionEnd;
    ta.value = ta.value.slice(0, a) + ins + ta.value.slice(z);
    ta.focus(); ta.setSelectionRange(a + ins.length, a + ins.length);
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    $('#mbox').hidden = true;
  },
  // Colonne Relation d'une note : ajouter ou retirer un lien (plusieurs possibles), file hors connexion comme les autres propriétés.
  'rel-open': function (el) {
    var box = el.parentNode.querySelector('.rpick');
    if (!box) return;
    box.hidden = !box.hidden;
    if (!box.hidden) { relPickList(box); $('.rq', box).focus(); }
  },
  'rel-pick': function (el) { relSet(el.dataset.nid, el.dataset.pid, function (ids) { return ids.concat([el.dataset.id]); }); },
  'rel-unlink': function (el) { relSet(el.dataset.nid, el.dataset.pid, function (ids) { return ids.filter(function (x) { return x !== el.dataset.id; }); }); },
  addcat: function (el) {
    add.notebookId = el.dataset.id; $('#addcat').value = el.dataset.id;
    $$('[data-a="addcat"]').forEach(function (b) { b.setAttribute('aria-pressed', String(b === el)); });
    var bt = $('#addcatbtn'), pn = $('#addcatpanel');
    if (bt) { bt.innerHTML = el.innerHTML.replace(/<small>.*?<\/small>/, '').replace(/\s+$/, '').replace(/^(?!<i |<svg)(.*)$/, '<span>$1</span>') + ' ▾'; bt.setAttribute('aria-expanded', 'false'); if (pn) pn.hidden = true; }
  },
  'addcat-open': function (el) { var pn = $('#addcatpanel'); if (!pn) return; pn.hidden = !pn.hidden; el.setAttribute('aria-expanded', String(!pn.hidden)); },
  'rec-start': function () { add.notebookId = $('#addcat').value; startRecording(); },
  'rec-stop': function () { stopRecording(); },
  'rec-discard': function () { if (add.audio) URL.revokeObjectURL(add.audio.url); add.audio = null; renderAdd(); },
  'add-voice': addVoice,
  'add-img': addImages,

  dsave: function () { saveDetail(false).then(function (ok) { if (ok) openDetail(curId, false); }); },
  dedit: function () { openDetail(curId, true); },
  dcancel: function () { cancelEdit(); },
  dlock: function (el) { var on = el.getAttribute('aria-checked') !== 'true'; el.setAttribute('aria-checked', String(on)); patchNote({ locked: on }); },
  dtag: function (el) { var n = curNote(); patchNote({ tagIds: n.tagIds.filter(function (x) { return x !== el.dataset.id; }) }).then(function () { dtSel(); dtList(false); }); },
  dtpick: function (el) { dtPick(Number(el.dataset.i)); },
  sg: function (el) {
    saveDetail(false).then(function () {
      return api('POST', 'notes/' + curId + '/suggestion', { action: el.dataset.id });
    }).then(function (r) {
      upsertNote(r.note); S.notebooks = r.notebooks; S.tags = r.tags; render(); openDetail(curId);
      if (el.dataset.id === 'notebook') toast('Carnet créé : complétez sa description dans l\'onglet Carnets.');
    }, fail);
  },
  del: function () { var n = curNote(); closeModal(); if (n) trashNote(n); },
  qedit: function (el) { openDetail(el.dataset.id, true); },
  qread: function (el) { var n = noteById(el.dataset.id); closeModal(); if (n) setRead(n, n.read === 'todo' ? 'done' : 'todo'); },
  qtrash: function (el) { var n = noteById(el.dataset.id); closeModal(); if (n) trashNote(n); },
  purge: function (el) {
    if (!confirm('Supprimer définitivement cette note et ses fichiers ?')) return;
    api('DELETE', 'notes/' + el.dataset.id + '?purge=1').then(function () { S.notes = S.notes.filter(function (n) { return n.id !== el.dataset.id; }); closeModal(); render(); }, fail);
  },
  restore: function (el) { api('POST', 'notes/' + el.dataset.id + '/restore', {}).then(function (r) { upsertNote(r.note); render(); if (modal === 'trash') openTrash(); else if (modal === 'detail') openDetail(el.dataset.id); toast('Note restaurée'); }, fail); },
  'trash-open': function () { openTrash(); },
  'trash-empty': function () { if (!confirm('Vider la corbeille ? Les notes et leurs fichiers seront supprimés définitivement.')) return; api('POST', 'trash/empty', {}).then(function () { S.notes = S.notes.filter(function (n) { return !n.trashedAt; }); closeModal(); render(); }, fail); },

  'cat-new': function () { openNotebook(null); },
  'cat-edit': function (el) {
    var c = nb(el.dataset.id);
    if (c && roleOf(c) !== 'owner') return toast('Carnet de ' + c.ownerName + ' (' + (c.role === 'edit' ? 'modification' : 'lecture') + ') : seul son propriétaire le modifie.');
    openNotebook(el.dataset.id);
  },
  ccolor: function (el) { ce.color = el.dataset.id; $$('#sw button').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.id === ce.color)); }); },
  csave: saveNotebook,
  cdel: function () {
    var c = nb(ce.id);
    if (!c || !confirm('Supprimer le carnet « ' + c.name + ' » ? Ses notes passeront « à vérifier ».')) return;
    api('DELETE', 'notebooks/' + c.id).then(function (r) { closeModal(); toast('Carnet supprimé · ' + plural(r.moved, 'note', 'notes') + ' à vérifier'); return sync(); }, fail);
  },
  'tag-edit': function (el) { openTag(el.dataset.id); },
  tsave: function (el) {
    api('PATCH', 'tags/' + el.dataset.id, { name: $('#tname').value, desc: $('#tdesc').value }).then(function () { closeModal(); return sync(); }, function (e) { var x = $('#terr'); x.textContent = e.message; x.hidden = false; });
  },
  tdel: function (el) {
    var t = tagById(el.dataset.id);
    if (!t || !confirm('Supprimer le tag #' + t.name + ' ? Il sera retiré de toutes les notes.')) return;
    api('DELETE', 'tags/' + t.id).then(function () { F.tags = F.tags.filter(function (x) { return x !== t.id; }); closeModal(); toast('Tag supprimé'); return sync(); }, fail);
  },
  'merge-open': function (el) { openMerge(el.dataset.id); },
  'merge-go': function () {
    var from = $('#mfrom').value, to = $('#mto').value;
    if (from === to) return;
    api('POST', (mg.kind === 'notebook' ? 'notebooks' : 'tags') + '/merge', { from: from, to: to }).then(function (r) {
      closeModal();
      if (F.cat === from) F.cat = to;
      F.tags = F.tags.map(function (x) { return x === from ? to : x; });
      openSheet(shead('Fusion effectuée') + '<p>' + plural(r.moved, 'note a rejoint', 'notes ont rejoint') + ' la cible.</p><div class="actions"><button class="btn" data-a="merge-undo">Annuler la fusion</button><button class="btn primary" data-a="close">Fermer</button></div>', 'Fusion');
      modal = 'merged';
      return sync();
    }, fail);
  },
  'merge-undo': function () { api('POST', 'merge/undo', {}).then(function () { closeModal(); toast('Fusion annulée'); return sync(); }, fail); },

  'retri-open': function () { openRetri(''); },
  'retri-scope': function (el) { rt.scope = el.dataset.id; renderRetriConfirm(); },
  'retri-go': function () {
    api('POST', 'retri', { scope: rt.scope }).then(function (r) { S.retri = r.retri; renderRetriRecap(); scheduleSync(); }, fail);
  },
  'retri-recap': function () { renderRetriRecap(); },
  'retri-undo': function (el) {
    api('POST', 'retri/' + S.retri.id + '/undo', el.dataset.id ? { noteId: el.dataset.id } : {}).then(function (r) { S.retri = r.retri; return sync().then(renderRetriRecap); }, fail);
  },

  synth: openSynth,
  'synth-mode': function (el) { syn.mode = el.dataset.id; renderSynthConfirm(); },
  'synth-go': synthGo,
  'synth-copy': function () {
    var t = curSynth.title + '\n\n' + curSynth.text.replace(/\[(\d+)\]/g, '');
    (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(function () { toast('Texte copié'); }, function () { toast('Copie impossible sur ce navigateur.'); });
  },
  'synth-note': function () { api('POST', 'syntheses/' + curSynth.id + '/note', {}).then(function (r) { upsertNote(r.note); render(); toast('Synthèse enregistrée comme note'); }, fail); },
  'hist-open': function () { openHist(); },
  'hist-view': function (el) { viewHist(el.dataset.id); },
  'hist-del': function (el) {
    if (!confirm('Supprimer cette synthèse de l\'historique ?')) return;
    api('DELETE', 'syntheses/' + el.dataset.id).then(openHist, fail);
  },
  'hist-title': function () { api('PATCH', 'syntheses/' + curSynth.id, { title: $('#htitle').value }).then(function (r) { curSynth = r.synthesis; cacheSynth(r.synthesis); toast('Titre enregistré'); }, fail); },
  'hist-pin': function () { api('PATCH', 'syntheses/' + curSynth.id, { pinned: !curSynth.pinned }).then(function (r) { cacheSynth(r.synthesis); showSynthesis(r.synthesis, true); }, fail); },

  'set-save': function () { saveSettings(); },
  'set-trig': function (el) { var t = {}; t[el.dataset.k] = el.dataset.id; saveSettings({ trigger: t }); },
  'set-enable': function (el) { var e = {}; e[el.dataset.id] = el.getAttribute('aria-checked') !== 'true'; saveSettings({ enabled: e }); },
  'set-sw': function (el) { var b = {}; b[el.dataset.id] = el.getAttribute('aria-checked') !== 'true'; saveSettings(b); },
  'key-save': function (el) {
    var p = el.dataset.id, v = $('#key-' + p).value.trim();
    if (!v) { toast('Collez d\'abord la clé.'); return; }
    var pending = setDirty ? saveSettings() : Promise.resolve();
    pending.then(function () { return api('PUT', 'keys/' + p, { key: v }); }).then(function (r) {
      S.providers = r.providers;
      var en = {}; en[p] = true;
      return saveSettings({ enabled: en });
    }).then(function () { toast('Clé enregistrée (chiffrée sur le serveur)'); return testKey(p); }, fail);
  },
  'key-del': function (el) {
    if (!confirm('Effacer la clé ' + PROV[el.dataset.id] + ' ?')) return;
    api('PUT', 'keys/' + el.dataset.id, { key: '' }).then(function (r) { S.providers = r.providers; renderSet(); render(); }, fail);
  },
  'key-test': function (el) { testKey(el.dataset.id); },
  'log-open': openLog,
  'install-pref': function (el) { setInstallPref(el.dataset.id); },
  'install-go': function () {
    if (!installPrompt) return;
    var p = installPrompt;
    installPrompt = null;
    p.prompt();
    (p.userChoice || Promise.resolve({})).then(function (r) { if (r.outcome === 'dismissed') toast('Installation annulée'); renderInstall(); });
  },

  logout: function () {
    api('POST', 'auth/logout', {}).then(function () { clearCache(); S.user = null; showAuth('login', {}); }, fail);
  },
  'sess-del': function (el) { api('DELETE', 'account/sessions/' + el.dataset.id).then(renderAccount, fail); },
  'sess-others': function () { api('POST', 'account/sessions/revoke-others', {}).then(function () { toast('Autres appareils déconnectés'); renderAccount(); }, fail); },
  'sw-local': function (el) { el.setAttribute('aria-checked', String(el.getAttribute('aria-checked') !== 'true')); },
  // Annuler la dernière mise en forme ou saisie (champ texte simple si l'éditeur visuel est absent).
  undo: function (el) {
    var ta = $('#' + el.dataset.target);
    if (!ta) return;
    ta.focus();
    document.execCommand('undo');
    ta.dispatchEvent(new Event('input', { bubbles: true }));
  }
};
// Éditeur « tel qu'on le voit » : si la page éditable existe, les boutons agissent dessus (voir editor.js).
['blk', 'fmt', 'undo', 'table-ins', 'cols-ins', 'mention-ins'].forEach(function (k) {
  var orig = ACTIONS[k];
  ACTIONS[k] = function (el) {
    var tg = k === 'mention-ins' ? ($('#mbox') && $('#mbox').dataset.target) : el.dataset.target;
    if (tg && wOf(tg)) return wActs[k](el, tg);
    return orig ? orig(el) : undefined;
  };
});
(function () {
  var orig = ACTIONS['mention-open'];
  ACTIONS['mention-open'] = function (el) {
    var tg = el && el.dataset && el.dataset.target;
    if (tg && wOf(tg)) { wClearSlash(wOf(tg)); var sm = $('#slashm-' + tg); if (sm) sm.hidden = true; }
    return orig(el);
  };
})();
function wTableDo(el, fn) {
  var tg = el.dataset.target, root = wOf(tg);
  if (!root) return;
  var cell = wRange && root.contains(wRange.startContainer) ? null : null;
  var sel = document.getSelection(), c = null;
  if (wRange) { sel.removeAllRanges(); sel.addRange(wRange); }
  c = wCell(root);
  if (!c) return;
  var before = root.innerHTML;
  var next = fn(c);
  root.focus();
  if (next) wPlace(next);
  wAfter(tg);
  wSnapPush(root, before);
}
ACTIONS['task-ins'] = function (el) { if (wOf(el.dataset.target)) wTask(el.dataset.target); else openTaskForm(el.dataset.target); };
ACTIONS['atodo-add'] = function () {
  var inp = $('#atodoin'), t = inp ? inp.value.trim() : '';
  if (!t) { if (inp) inp.focus(); return; }
  add.todos = (add.todos || []).concat([t.slice(0, 300)]);
  renderAddTodos(true);
};
ACTIONS['atodo-del'] = function (el) { add.todos = (add.todos || []).filter(function (x, i) { return i !== +el.dataset.id; }); renderAddTodos(); };
var AUTO_IDS = { 'd-title': 1, 'd-transcript': 1, 'd-description': 1, 'd-content': 1, 'd-cat': 1, 'd-due': 1, 'd-time': 1 };
function autoWatch(e) {
  if (modal !== 'detail' || !detailEdit) return;
  var t = e.target;
  if ((t.id && AUTO_IDS[t.id]) || (t.closest && t.closest('.wedit'))) scheduleAuto();
}
document.addEventListener('input', autoWatch);
document.addEventListener('change', autoWatch);
ACTIONS.nmenu = function (el) {
  var m = $('#nmenu');
  if (!m) return;
  m.hidden = !m.hidden;
  el.setAttribute('aria-expanded', String(!m.hidden));
  if (!m.hidden) { var f = $('button', m); if (f) f.focus(); }
};
ACTIONS['dlock-note'] = function () {
  var n = noteById(curId);
  if (!n) return;
  patchNote({ locked: !n.locked }).then(function () { openDetail(curId, false); });
};
// Le menu « ⋯ » se referme au premier clic ailleurs (ou sur l'une de ses actions).
document.addEventListener('click', function (e) {
  var m = $('#nmenu');
  if (m && !m.hidden && !e.target.closest('[data-a="nmenu"]')) m.hidden = true;
}, true);
document.addEventListener('keydown', function (e) {
  var m = $('#nmenu');
  if (e.key === 'Escape' && m && !m.hidden) { m.hidden = true; e.stopPropagation(); var b = $('[data-a="nmenu"]'); if (b) b.focus(); }
}, true);
ACTIONS['wf-pick'] = function (el) { wfPick(+el.dataset.i); };
ACTIONS['wt-row'] = function (el) { wTableDo(el, function (c) { return wTable.row(c); }); };
ACTIONS['wt-col'] = function (el) { wTableDo(el, function (c) { return wTable.col(c); }); };
ACTIONS['wt-delrow'] = function (el) { wTableDo(el, function (c) { return wTable.delRow(c); }); };
ACTIONS['wt-delcol'] = function (el) { wTableDo(el, function (c) { return wTable.delCol(c); }); };
ACTIONS['todo-form'] = function (el) { openTaskForm(el.dataset.target || 'd-content'); };
ACTIONS['atodo-form'] = function () { openTaskForm('ntext'); };
ACTIONS['wt-task-toggle'] = function (el) {
  var blk = el.closest('.wtask'), t = blk && noteTodo(curId, blk.dataset.tid);
  if (!t) { toast('Écrivez d\'abord le texte de la tâche.'); return; }
  todoCall(curId, 'PATCH', '/' + t.id, { done: !t.done });
  var root = blk.closest('.wedit'); if (root) wSync(root.dataset.target);
};
ACTIONS['wt-task-up'] = function (el) { wTaskMove(el.closest('.wtask'), -1); };
ACTIONS['wt-task-down'] = function (el) { wTaskMove(el.closest('.wtask'), 1); };
ACTIONS['wt-calc'] = function (el) { wTableDo(el, function (c) { if (c.tagName === 'TD' && c.textContent.charAt(0) !== '=') c.textContent = '=' + c.textContent.replace(/^\s+$/, ''); return c; }); };
ACTIONS['wt-sort'] = function (el) { wTableDo(el, function (c) { return wTable.sort(c); }); };
ACTIONS['wt-total'] = function (el) { wTableDo(el, function (c) { return wTable.total(c); }); };
// Barre des colonnes : agit sur le bloc de colonnes où se trouve le curseur.
function wColsDo(el, fn) {
  var tg = el.dataset.target, root = wOf(tg);
  if (!root) return;
  var sel = document.getSelection();
  if (wRange) { sel.removeAllRanges(); sel.addRange(wRange); }
  var g = wColsOf(root);
  if (!g) return;
  var before = root.innerHTML;
  var next = fn(g);
  root.focus();
  if (next) wPlace(next);
  wAfter(tg);
  wSnapPush(root, before);
}
ACTIONS['wc-add'] = function (el) {
  wColsDo(el, function (g) {
    if (g.children.length >= 3) { toast('Trois colonnes au plus.'); return null; }
    var c = document.createElement('div'); c.className = 'wcol'; c.innerHTML = '<p><br></p>'; g.appendChild(c);
    return c.firstElementChild;
  });
};
ACTIONS['wc-del'] = function (el) {
  wColsDo(el, function (g) {
    var last = g.lastElementChild, prev = last.previousElementSibling;
    if (!prev) return null;
    var hasText = last.textContent.trim() || last.querySelector('table,.wtask,hr');
    if (hasText) while (last.firstChild) prev.appendChild(last.firstChild);
    last.remove();
    return prev.lastElementChild;
  });
};
ACTIONS['wc-undo'] = function (el) { wColsDo(el, function (g) { var p = g.previousElementSibling; wColsUnwrap(g); return p; }); };
ACTIONS['wc-rm'] = function (el) {
  wColsDo(el, function (g) {
    // les tâches du bloc supprimé sont aussi supprimées de la note
    Array.prototype.forEach.call(g.querySelectorAll('.wtask'), function (t) { var tid = t.dataset.tid; clearTimeout(wtTimers[tid]); if (noteTodo(curId, tid)) todoCall(curId, 'DELETE', '/' + tid); });
    var p = g.previousElementSibling || g.nextElementSibling; g.remove(); return p;
  });
};
ACTIONS['wt-del'] = function (el) { wTableDo(el, function (c) { c.closest('table').remove(); return null; }); };


// À lire / Lu : affiché tout de suite, enregistré ensuite ; « Annuler » remet l'état précédent.
function setRead(n, state, quiet) {
  var before = n.read || null, beforeAt = n.readAt || null;
  if (before === state) return Promise.resolve();
  n.read = state; n.readAt = state === 'done' ? Date.now() : null;
  render();
  return api('PATCH', 'notes/' + n.id, { read: state }).then(function (r) {
    upsertNote(r.note); saveCache(); render();
    if (!quiet) toast(state === 'done' ? 'Marquée comme lue' : state === 'todo' ? 'Ajoutée à la liste « À lire »' : 'Retirée de la liste « À lire »', function () { setRead(noteById(n.id), before, true); });
  }, function (e) { n.read = before; n.readAt = beforeAt; render(); fail(e); });
}

// Corbeille immédiate, avec « Annuler » quelques secondes (la note est restaurée).
function trashNote(n) {
  var id = n.id;
  n.trashedAt = Date.now();
  render();
  return api('DELETE', 'notes/' + id).then(function () {
    toast('Note mise à la corbeille', function () {
      api('POST', 'notes/' + id + '/restore', {}).then(function (r) { upsertNote(r.note); render(); }, fail);
    });
  }, function (e) { n.trashedAt = null; render(); fail(e); });
}

/* ---------- Gestes tactiles ----------
   Carte : glisser à droite = À lire / Lu, glisser à gauche = corbeille, appui long = actions rapides.
   Bouton + : appui long = vocal immédiat, glisser vers le haut = image. */
var SWIPE = 84, gest = null, swallowClick = 0;
function gestCard(t) { return t && t.closest ? t.closest('#grid [data-a="open"]') : null; }
function gestReset(g) {
  clearTimeout(g.timer);
  if (g.mode !== 'swipe') return;
  g.el.classList.remove('swiping');
  g.el.style.transform = '';
  delete g.el.dataset.sw;
}
function longPress(g) {
  swallowClick = Date.now();
  if (navigator.vibrate) navigator.vibrate(12);
  if (g.fab) { closeModal(); openAdd('voice'); startRecording(); return; }
  openQuick(g.el.dataset.id);
}
document.addEventListener('pointerdown', function (e) {
  if (e.button > 0) return;
  if (gest) { gestReset(gest); gest = null; }
  var fab = e.target.closest('#fab');
  var el = fab || gestCard(e.target);
  if (!el || (!fab && e.target.closest('a[href]'))) return;
  gest = { el: el, fab: !!fab, x: e.clientX, y: e.clientY, id: e.pointerId, touch: e.pointerType !== 'mouse', mode: '' };
  if (gest.touch || fab) gest.timer = setTimeout(function () { if (gest && !gest.mode) { gest.mode = 'long'; longPress(gest); } }, 480);
});
document.addEventListener('pointermove', function (e) {
  var g = gest;
  if (!g || e.pointerId !== g.id || g.mode === 'long') return;
  var dx = e.clientX - g.x, dy = e.clientY - g.y;
  if (g.fab) {
    if (!g.mode && dy < -36 && Math.abs(dx) < 60) { g.mode = 'up'; clearTimeout(g.timer); }
    else if (!g.mode && Math.abs(dx) > 24) { clearTimeout(g.timer); }
    return;
  }
  if (!g.mode) {
    if (Math.abs(dx) > 10 || Math.abs(dy) > 10) clearTimeout(g.timer);
    if (g.touch && Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy) * 1.5) { g.mode = 'swipe'; g.el.classList.add('swiping'); }
    else if (Math.abs(dy) > 10) { gest = null; return; }
    else return;
  }
  var n = noteById(g.el.dataset.id);
  g.el.style.transform = 'translateX(' + dx + 'px)';
  g.el.dataset.sw = dx > SWIPE ? (n && n.read === 'todo' ? 'done' : 'todo') : dx < -SWIPE ? 'trash' : '';
});
document.addEventListener('pointerup', function (e) {
  var g = gest;
  if (!g || e.pointerId !== g.id) return;
  gest = null;
  var act = g.el.dataset.sw;
  gestReset(g);
  if (g.mode === 'long') swallowClick = Date.now(); // le doigt se lève sur la fenêtre qui vient de s'ouvrir
  else if (g.fab && g.mode === 'up') {
    swallowClick = Date.now();
    closeModal(); openAdd('image');
    var f = $('#ifile'); if (f) f.click();
  } else if (g.mode === 'swipe') {
    swallowClick = Date.now();
    var n = noteById(g.el.dataset.id);
    if (n && act === 'trash') trashNote(n);
    else if (n && act) setRead(n, act);
  }
});
document.addEventListener('pointercancel', function () { if (gest) { gestReset(gest); gest = null; } });
// Clic droit (ordinateur) ou appui long natif (Android) : mêmes actions rapides.
document.addEventListener('contextmenu', function (e) {
  if (e.target.closest('#fab')) { e.preventDefault(); return; }
  var el = gestCard(e.target);
  if (!el || e.target.closest('a[href]')) return;
  e.preventDefault();
  if (modal !== 'quick') openQuick(el.dataset.id);
});

document.addEventListener('click', function (e) {
  if (swallowClick && Date.now() - swallowClick < 700) { swallowClick = 0; e.preventDefault(); return; }
  swallowClick = 0;
  var ytb = e.target.closest('[data-yt]');
  if (ytb) { // la vignette devient le lecteur
    e.preventDefault(); e.stopPropagation();
    ytb.outerHTML = '<iframe class="lk-frame" src="https://www.youtube-nocookie.com/embed/' + ytb.getAttribute('data-yt') + '?autoplay=1&rel=0&playsinline=1" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>';
    return;
  }
  if (e.target.closest('a[href]')) return; // un vrai lien s'ouvre, sans ouvrir la carte
  if (e.target.closest('#lb')) { closeZoom(); return; }
  var el = e.target.closest('[data-a]');
  if (el && ACTIONS[el.dataset.a]) {
    if (el.tagName === 'A') return;
    e.preventDefault();
    ACTIONS[el.dataset.a](el, e);
    return;
  }
  if (e.target.id === 'ov') { if (modal === 'detail') saveDetail(true); else if (!(add && add.rec && add.rec.on)) closeModal(); }
  if (!e.target.closest('.cbx') && $('#dtaglist')) dtList(false);
});

document.addEventListener('keydown', function (e) {
  if (e.key === 'Escape' && !$('#lb').hidden) { closeZoom(); return; }
  if ((e.key === 'Enter' || e.key === ' ') && e.target.dataset && (e.target.dataset.a === 'qcat' || e.target.dataset.a === 'qtag')) { e.preventDefault(); ACTIONS[e.target.dataset.a](e.target); return; }
  if (e.key === 'Escape' && !$('#ov').hidden) {
    if ($('#dtaglist') && !$('#dtaglist').hidden) { dtList(false); return; }
    if (modal === 'detail') saveDetail(true); else closeModal();
    return;
  }
  if ((e.key === 'Enter' || e.key === ' ') && e.target.classList && (e.target.classList.contains('card') || e.target.classList.contains('lrow')) && e.target.dataset.a === 'open') { e.preventDefault(); openDetail(e.target.dataset.id); return; }
  if (e.target.id === 'dtagq') {
    if (e.key === 'ArrowDown') { e.preventDefault(); dtI = Math.min(dtI + 1, dtOpts.length - 1); dtList(true); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); dtI = Math.max(dtI - 1, 0); dtList(true); }
    else if (e.key === 'Enter') { e.preventDefault(); if (!$('#dtaglist').hidden || e.target.value.trim()) { dtList(true); dtPick(dtI); } }
  }
  if (e.target.id === 'ntext' && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) addText();
});

document.addEventListener('input', function (e) {
  var t = e.target;
  if (t.id === 'q') { F.q = t.value; renderHome(); return; }
  if (t.classList && t.classList.contains('fpq')) { FP.q = t.value; renderFilterPanel(); return; }
  if (t.id === 'dtagq') { dtI = 0; dtList(true); return; }
  if (t.id === 'mq') { mentionList(); return; }
  if ((t.id === 'ntext' || t.id === 'icap') && add && add.read === null) { var rb = $('#addread'); if (rb) rb.checked = hasLink(t.value); return; }
  if (t.id === 'mfrom' || t.id === 'mto') { mergeInfo(); return; }
  if (t.closest && t.closest('#view-set') && t.hasAttribute('data-set')) { setDirty = true; var b = $('#savebar'); if (b) b.hidden = false; }
});
document.addEventListener('change', function (e) {
  var t = e.target;
  if (t.id === 'fperiod') { var box = t.parentNode; F.period = t.value; renderHome(); if (t.value === 'custom') $('#ffrom', box).focus(); }
  if (t.id === 'ffrom' || t.id === 'fto') { var bx = t.parentNode; F.from = $('#ffrom', bx).value; F.to = $('#fto', bx).value; renderHome(); }
  if (t.id === 'afile') importAudio(t.files[0]);
  if (t.id === 'ifile') { add.notebookId = $('#addcat').value; pickImages(t.files); }
  if (t.id === 'addcat' && add) add.notebookId = t.value;
  if (t.id === 'addenrich' && add) add.enrich = t.checked;
  if (t.id === 'addread' && add) add.read = t.checked;
  if (t.id === 'defcat') saveSettings({ defaultNotebook: t.value }).then(function () { renderCats(); toast('Carnet par défaut enregistré'); });
  if (t.closest && t.closest('#view-set') && t.tagName === 'SELECT' && t.hasAttribute('data-set')) { setDirty = true; var b = $('#savebar'); if (b) b.hidden = false; }
});
document.addEventListener('focusin', function (e) { if (e.target.id === 'dtagq') dtList(true); });
document.addEventListener('submit', function (e) {
  if (e.target.id === 'ctxform') {
    e.preventDefault();
    saveSettings({ context: $('#ctx').value }).then(function () { toast('Description enregistrée'); renderCats(); });
    return;
  }
  if (e.target.id === 'tagform') {
    e.preventDefault();
    var v = $('#newtag').value.trim();
    if (!v) return;
    api('POST', 'tags', { name: v }).then(function (r) { if (r.existed) toast('Ce tag existe déjà.'); return sync().then(function () { if (!r.existed) askRetri('Tag #' + r.tag.name + ' ajouté.'); }); }, fail);
  }
});

// Tâches : appliquées tout de suite, envoyées au serveur dès que possible (voir queueOp).
function todoCall(noteId, method, suffix, body) {
  var tid = suffix ? suffix.slice(1) : null, op;
  if (method === 'POST') op = { kind: 'todo-add', noteId: noteId, tid: uid(), text: body.text, due: body.due || null };
  else if (method === 'PATCH') op = { kind: 'todo-patch', noteId: noteId, tid: tid, patch: body };
  else op = { kind: 'todo-del', noteId: noteId, tid: tid };
  queueOp(op);
  return Promise.resolve(true);
}
// Menu « / » : taper « / » seul sur une ligne propose les blocs.
document.addEventListener('input', function (e) {
  var t = e.target;
  if (t.tagName !== 'TEXTAREA' || (t.id !== 'd-content' && t.id !== 'ntext')) return;
  initPreview(t.id);
  var m = $('#slashm-' + t.id);
  if (!m) return;
  var v = t.value, p = t.selectionStart, s0 = v.lastIndexOf('\n', p - 1) + 1;
  m.hidden = v.slice(s0, p) !== '/';
});
// Raccourcis clavier de l'éditeur : Ctrl+B gras, Ctrl+I italique, Ctrl+K lien.
document.addEventListener('keydown', function (e) {
  var t = e.target;
  if (!t || t.tagName !== 'TEXTAREA' || (t.id !== 'd-content' && t.id !== 'ntext') || !(e.ctrlKey || e.metaKey) || e.altKey) return;
  var k = { b: 'b', i: 'i', k: 'l' }[String(e.key).toLowerCase()];
  if (k) { e.preventDefault(); applyInline(t, k); }
});
// Tab dans un tableau : passe à la cellule suivante (son contenu est sélectionné) ; après la dernière, ajoute une rangée.
document.addEventListener('keydown', function (e) {
  var t = e.target;
  if (e.key !== 'Tab' || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || !t || t.tagName !== 'TEXTAREA' || (t.id !== 'd-content' && t.id !== 'ntext')) return;
  var v = t.value, a = t.selectionStart, s0 = v.lastIndexOf('\n', a - 1) + 1, e0 = v.indexOf('\n', a);
  if (e0 < 0) e0 = v.length;
  var line = v.slice(s0, e0);
  if (!TABLE_ROW.test(line)) return;
  e.preventDefault();
  var lastPipe = s0 + line.lastIndexOf('|'), q = v.indexOf('|', t.selectionEnd);
  if (q < 0 || q >= e0 || q === lastPipe || (q > lastPipe)) {
    // Fin de rangée : première cellule de la rangée suivante si c'est un tableau, sinon nouvelle rangée.
    var nl = v.slice(e0 + 1, v.indexOf('\n', e0 + 1) < 0 ? v.length : v.indexOf('\n', e0 + 1));
    if (e0 < v.length && TABLE_ROW.test(nl) && !tableCells(nl).every(function (c) { return /^:?-{2,}:?$/.test(c); })) { q = e0 + 1 + nl.indexOf('|'); s0 = e0 + 1; e0 = e0 + 1 + nl.length; }
    else {
      var ins = '\n|' + tableCells(line).map(function () { return '  |'; }).join('');
      t.value = v.slice(0, e0) + ins + v.slice(e0);
      t.setSelectionRange(e0 + 3, e0 + 3);
      t.dispatchEvent(new Event('input', { bubbles: true }));
      return;
    }
  }
  var r = v.indexOf('|', q + 1);
  if (r < 0 || r > e0) r = e0;
  var cell = v.slice(q + 1, r), lead = cell.length - cell.replace(/^\s+/, '').length, trail = cell.length - cell.replace(/\s+$/, '').length;
  var from = q + 1 + Math.min(lead, 1), to = cell.trim() ? r - trail : from;
  t.setSelectionRange(from, to);
});
// Entrée au bout d'une rangée de tableau : une nouvelle rangée vide apparaît dessous.
document.addEventListener('keydown', function (e) {
  var t = e.target;
  if (e.key !== 'Enter' || e.ctrlKey || e.metaKey || e.shiftKey || !t || t.tagName !== 'TEXTAREA' || (t.id !== 'd-content' && t.id !== 'ntext')) return;
  var v = t.value, a = t.selectionStart, s0 = v.lastIndexOf('\n', a - 1) + 1, e0 = v.indexOf('\n', a);
  if (e0 < 0) e0 = v.length;
  var line = v.slice(s0, e0);
  if (a !== e0 || !TABLE_ROW.test(line) || tableCells(line).every(function (c) { return /^:?-{2,}:?$/.test(c); })) return;
  e.preventDefault();
  var ins = '\n|' + tableCells(line).map(function () { return '  |'; }).join('');
  t.value = v.slice(0, e0) + ins + v.slice(e0);
  var caret = e0 + 3;
  t.setSelectionRange(caret, caret);
  t.dispatchEvent(new Event('input', { bubbles: true }));
});
document.addEventListener('keydown', function (e) {
  if (e.key === 'Escape') { var open = $('.slashm:not([hidden])'); if (open) { open.hidden = true; e.stopPropagation(); } }
}, true);
document.addEventListener('keydown', function (e) {
  if (e.target.id === 'atodoin' && e.key === 'Enter') { e.preventDefault(); ACTIONS['atodo-add'](e.target); return; }
  if (e.target.id === 'todoin' && e.key === 'Enter') { e.preventDefault(); var b = $('[data-a="todo-add"]'); if (b) ACTIONS['todo-add'](b); }
});
document.addEventListener('change', function (e) {
  var t = e.target;
  if (t.classList && t.classList.contains('wtfmt')) { var k = t.value; t.value = ''; if (k) wTableDo(t, function (c) { return wTable.format(c, k); }); return; }
  if (t.classList && t.classList.contains('tdue-in')) { todoCall(t.dataset.id, 'PATCH', '/' + t.dataset.tid, { due: t.value || null }); }
  if (t.classList && t.classList.contains('ttime-in')) { todoCall(t.dataset.id, 'PATCH', '/' + t.dataset.tid, { time: t.value || null }); }
  if (t.classList && t.classList.contains('tassign')) { todoCall(t.dataset.id, 'PATCH', '/' + t.dataset.tid, { assignee: t.value || null }); }
  if (t.id === 'notedue') { queueOp({ kind: 'note-due', noteId: t.dataset.id, due: t.value || null }); }
  if (t.id === 'notify-lead') { api('PATCH', 'notify', { lead: +t.value }).then(function () { toast('Délai enregistré'); }, fail); }
  if (t.id === 'notify-hour') { api('PATCH', 'notify', { hour: +t.value }).then(function () { toast('Heure enregistrée'); }, fail); }
  if (t.id === 'tkwho') { TK.who = t.value; renderTasks(); }
  if (t.id === 'tkcat') { TK.nb = t.value; renderTasks(); }
  if (t.classList && t.classList.contains('pe-type')) { peSync(); peRender(); }
  if (t.hasAttribute && t.hasAttribute('data-pvprop')) { PV[t.getAttribute('data-pvprop')] = t.value; renderHome(); }
  if (t.classList && t.classList.contains('kmove')) { moveCard(t.dataset.nid, $('.kanban').dataset.pid, t.value); }
  if (t.classList && t.classList.contains('pinp')) {
    var v = t.dataset.ptype === 'checkbox' ? t.checked : t.value;
    var p = {}; p[t.dataset.pid] = v === '' ? null : v;
    patchProps(t.dataset.nid, p, true);
  }
});
function relSet(noteId, pid, change) {
  var n = noteById(noteId);
  if (!n) return;
  var cur = (n.props && Array.isArray(n.props[pid]) ? n.props[pid] : []).slice();
  var ids = change(cur).filter(function (x, i, a) { return a.indexOf(x) === i; }).slice(0, 50);
  var props = {}; props[pid] = ids;
  queueOp({ kind: 'props', noteId: noteId, props: props, full: true });
}
document.addEventListener('input', function (e) {
  if (e.target.classList && e.target.classList.contains('rq')) relPickList(e.target.closest('.rpick'));
});
// Propriétés : enregistrement (mise à jour locale sans recharger la fiche).
function patchProps(noteId, props) {
  queueOp({ kind: 'props', noteId: noteId, props: props });
  return Promise.resolve(true);
}
function moveCard(noteId, pid, value) { var p = {}; p[pid] = value || null; return patchProps(noteId, p); }
// Kanban : glisser une carte vers une autre colonne change la valeur de la propriété.
var dragNote = null;
document.addEventListener('dragstart', function (e) { var k = e.target.closest && e.target.closest('.kcard'); if (!k) return; dragNote = k.dataset.nid; k.classList.add('drag'); try { e.dataTransfer.setData('text/plain', dragNote); e.dataTransfer.effectAllowed = 'move'; } catch (x) { /* rien */ } });
document.addEventListener('dragend', function (e) { dragNote = null; $$('.kcard.drag,.kcol.over').forEach(function (x) { x.classList.remove('drag', 'over'); }); });
document.addEventListener('dragover', function (e) { var c = e.target.closest && e.target.closest('.kcol'); if (!c || !dragNote) return; e.preventDefault(); $$('.kcol.over').forEach(function (x) { if (x !== c) x.classList.remove('over'); }); c.classList.add('over'); });
document.addEventListener('drop', function (e) {
  var c = e.target.closest && e.target.closest('.kcol');
  if (!c || !dragNote) return;
  e.preventDefault();
  var id = dragNote; dragNote = null;
  moveCard(id, $('.kanban').dataset.pid, c.dataset.val);
});

boot();

// Épingler / désépingler : propre à chaque personne.
ACTIONS.npin = function (el) {
  var on = el.dataset.id === '1', id = curId;
  api('POST', 'notes/' + id + '/pin', { pinned: on }).then(function (r) { upsertNote(r.note); render(); openDetail(id, false); toast(on ? 'Note épinglée en haut' : 'Note désépinglée'); }, fail);
};
// Historique des versions d'une note : relire une ancienne version, la restaurer.
var verList = [];
ACTIONS.nver = function () {
  var id = curId;
  api('GET', 'notes/' + id + '/versions').then(function (r) {
    verList = r.versions;
    var rows = verList.length ? verList.map(function (v, i) {
      var txt = String(v.content || '').replace(/\s+/g, ' ').trim();
      return '<div class="panel" style="gap:6px"><div class="kv"><b>' + fmtFull(v.at) + '</b><span>' + esc(v.by) + '</span></div><div style="font-weight:600">' + esc(v.title || 'Sans titre') + '</div>' +
        '<p class="sub" style="margin:0">' + esc(txt.slice(0, 280)) + (txt.length > 280 ? '…' : '') + '</p>' +
        '<div class="actions"><button class="btn" data-a="nver-restore" data-id="' + i + '">Restaurer cette version</button></div></div>';
    }).join('') : '<p class="sub">Aucune ancienne version pour l\'instant. L\'état d\'avant chaque série de modifications est gardé ici (30 versions au plus).</p>';
    openSheet(shead('Historique des versions') + '<p class="sub" style="margin:0">Restaurer remet le titre et le texte de cette version. La version actuelle est elle-même gardée dans l\'historique.</p>' + rows, 'Historique des versions');
  }, fail);
};
ACTIONS['nver-restore'] = function (el) {
  var v = verList[+el.dataset.id], id = curId;
  if (!v || !confirm('Restaurer la version du ' + fmtFull(v.at) + ' ?')) return;
  api('POST', 'notes/' + id + '/versions/' + v.at + '/restore', {}).then(function (r) { upsertNote(r.note); render(); closeModal(); openDetail(id, false); toast('Version restaurée'); }, fail);
};

// Présence : « Bob modifie cette note en ce moment » (notes partagées). Signal toutes les 20 s pendant qu'on modifie.
function presenceCheck(id) {
  var n = noteById(id);
  if (!n || modal !== 'detail' || curId !== id || !((n.shares && n.shares.length) || (S.user && n.ownerId !== S.user.id))) return;
  api('GET', 'notes/' + id + '/editing').then(function (r) {
    if (modal !== 'detail' || curId !== id) return;
    var old = $('#pres'); if (old) old.remove();
    var bar = $('#sheet .nbar');
    if (r.names && r.names.length && bar) bar.insertAdjacentHTML('afterend', '<div class="banner warn" id="pres" role="status">' + esc(r.names.join(', ')) + (r.names.length > 1 ? ' modifient' : ' modifie') + ' cette note en ce moment. Les deux modifications ne se fusionnent pas : la dernière enregistrée l\'emporte (l\'autre reste dans l\'historique des versions).</div>');
  }, function () { /* rien */ });
}
(function () {
  var orig = openDetail;
  openDetail = function (id, edit) { var r = orig(id, edit); presenceCheck(id); return r; };
  setInterval(function () {
    if (modal !== 'detail' || !curId || !detailEdit) return;
    var n = noteById(curId);
    if (!n || !((n.shares && n.shares.length) || (S.user && n.ownerId !== S.user.id))) return;
    api('POST', 'notes/' + curId + '/editing', {}).then(function () { presenceCheck(curId); }, function () { /* rien */ });
  }, 20000);
})();
