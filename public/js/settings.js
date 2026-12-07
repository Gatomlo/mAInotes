/* Onglets Réglages (IA, clés, budget, limites) et Compte (édition du compte unique). */
'use strict';

var setDirty = false, accountLoaded = false;

/* Cartes des onglets Réglages et Compte en accordéons, fermés par défaut. L'état
   ouvert/fermé est retenu pendant la session, pour survivre aux réaffichages. */
var accOpen = {};
function accordionize(root) {
  if (!root) return;
  $$('.panel', root).forEach(function (panel) {
    if (panel.parentElement !== root) return;
    if (panel.querySelector(':scope > details.acc-d')) return;
    var first = panel.firstElementChild;
    if (!first) return;
    var head = first.tagName === 'H3' || (first.classList.contains('kv') && first.querySelector('h3')) ? first : null;
    if (!head) return;
    var key = root.id + ':' + (head.querySelector('h3') || head).textContent.trim();
    var d = document.createElement('details');
    d.className = 'acc-d';
    if (accOpen[key]) d.open = true;
    var sum = document.createElement('summary');
    sum.appendChild(head);
    d.appendChild(sum);
    var body = document.createElement('div');
    body.className = 'acc-b';
    while (panel.firstChild) body.appendChild(panel.firstChild);
    d.appendChild(body);
    panel.appendChild(d);
    panel.classList.add('acc');
    d.addEventListener('toggle', function () { accOpen[key] = d.open; });
  });
}
// Consignes pour l'IA selon le type de note, placées sous le choix de l'IA qui les reçoit
// en premier (enregistrées avec les autres réglages). [type, fonction, libellé, aide, exemple]
var INS_TYPES = [
  ['text', 'classif', 'Consigne pour les notes écrites', '', 'ex. Si la note est une liste de courses, titre « Courses » suivi de la date.'],
  ['link', 'classif', 'Consigne pour les notes avec un lien', '', 'ex. Pour une vidéo YouTube, indique la chaîne et la durée si elles sont connues.'],
  ['voice', 'transcr', 'Consigne pour les notes vocales', 'Appliquée au classement du texte transcrit.', 'ex. Les vocaux sont souvent dictés en voiture : ignore les hésitations, titre sur l\'action à faire.'],
  ['image', 'vision', 'Consigne pour les images', 'Appliquée à la description puis au classement.', 'ex. Ticket de caisse : magasin, date et montant total seulement.']
];
function insFields(st, fn) {
  var ins = st.instructions || {};
  return INS_TYPES.filter(function (t) { return t[1] === fn; }).map(function (t) {
    return '<div class="ins"><label class="l" for="ins-' + t[0] + '">' + t[2] + '</label><textarea id="ins-' + t[0] + '" class="field" rows="2" maxlength="800" data-set="instructions.' + t[0] + '" placeholder="' + esc(t[4]) + '">' + esc(ins[t[0]] || '') + '</textarea>' +
      (t[3] ? '<div class="help"><span>' + t[3] + '</span></div>' : '') + '</div>';
  }).join('');
}

var FN = [['classif', 'Classement des notes'], ['transcr', 'Transcription des vocaux'], ['vision', 'Description des images'], ['synth', 'Synthèse des notes affichées'], ['enrich', 'Enrichissement des notes']];

// Menu des modèles réellement disponibles (liste lue au dernier test de connexion).
// Le modèle en place reste choisi même s'il n'y figure plus, avec un avertissement.
function modelSelect(p, k, cur) {
  var list = p.models && p.models[k] ? p.models[k] : [];
  var h = '';
  if (cur && list.indexOf(cur) < 0) h += opt(cur, cur, esc(cur) + (list.length ? ' – absent de la liste, à remplacer' : ''));
  h += list.map(function (m) { return opt(m, cur, esc(m)); }).join('');
  return '<select id="m-' + p.id + '-' + k + '" class="field" data-set="models.' + p.id + '.' + k + '">' + h + '</select>';
}

// Quotas du fournisseur : limites saisies, compteur du jour, limites annoncées par
// l'API et dernier blocage (avec l'heure du nouvel essai).
function quotaHtml(p) {
  var q = p.quota || {};
  var set = q.set || {};
  var hhmm = function (t) { return new Date(t).toLocaleTimeString('fr-BE', { hour: '2-digit', minute: '2-digit' }); };
  var h = '<details' + (set.perDay || set.perMinute || q.lastQuota || q.observed ? ' open' : '') + '><summary class="l">Quotas du fournisseur</summary><div style="display:flex;flex-direction:column;gap:10px">';
  if (q.lastQuota) h += '<div class="banner warn" style="margin:0">' + esc(q.lastQuota.message.replace(/ Nouvel essai.*$/, '')) + ' Nouvel essai à ' + hhmm(q.lastQuota.retryAt) + '.</div>';
  h += '<div class="grid2"><div><label class="l" for="qm-' + p.id + '">Requêtes par minute</label><input id="qm-' + p.id + '" class="field" type="number" min="1" data-set="quotas.' + p.id + '.perMinute" data-num="1" value="' + (set.perMinute || '') + '" placeholder="Sans limite"></div>' +
    '<div><label class="l" for="qd-' + p.id + '">Requêtes par jour</label><input id="qd-' + p.id + '" class="field" type="number" min="1" data-set="quotas.' + p.id + '.perDay" data-num="1" value="' + (set.perDay || '') + '" placeholder="Sans limite"></div></div>';
  if (set.perDay) {
    var r = Math.min(1, q.today / set.perDay);
    h += '<div class="meter' + (r >= 1 ? ' blocked' : r >= 0.8 ? ' alert' : '') + '"><i style="width:' + Math.round(r * 100) + '%"></i></div>';
  }
  h += '<div class="kv"><span>Aujourd\'hui</span><span>' + q.today + (set.perDay ? ' sur ' + set.perDay : '') + ' requête' + (q.today > 1 ? 's' : '') + ' · remise à zéro dans ' + esc(q.resetIn || '') + '</span></div>';
  if (q.observed) h += observedHtml(p.id, q.observed);
  h += '<div class="help"><span>' + (p.id === 'gemini' ? 'Clé gratuite : vos limites exactes (par minute et par jour, selon le modèle) sont dans <a href="https://aistudio.google.com" target="_blank" rel="noopener noreferrer">Google AI Studio</a>. Le jour se compte à partir de minuit, heure du Pacifique (9 h en Belgique). ' : p.id === 'mistral' ? 'Vos limites exactes (offre gratuite ou payante) sont dans la <a href="https://console.mistral.ai" target="_blank" rel="noopener noreferrer">console Mistral</a>. ' : '') +
    'Au-delà du quota par minute, l\'application patiente ; au-delà du quota du jour, les notes attendent le lendemain. Si le fournisseur bloque quand même, elles repartent seules après le délai qu\'il indique.</span></div></div></details>';
  return h;
}
function observedHtml(id, o) {
  var hd = o.headers || {};
  var at = new Date(o.at).toLocaleString('fr-BE', { dateStyle: 'short', timeStyle: 'short' });
  var rows = [];
  var pair = function (label, base) {
    var lim = hd[base + '-limit'], rem = hd[base + '-remaining'];
    if (lim || rem) rows.push('<div class="kv"><span>' + label + '</span><span>' + (rem != null ? esc(rem) + ' restant' + (Number(rem) > 1 ? 's' : '') : '') + (lim ? ' sur ' + esc(lim) : '') + '</span></div>');
  };
  if (id === 'claude') {
    pair('Requêtes par minute', 'anthropic-ratelimit-requests');
    pair('Jetons d\'entrée par minute', 'anthropic-ratelimit-input-tokens');
    pair('Jetons de sortie par minute', 'anthropic-ratelimit-output-tokens');
  } else {
    // Forme courante des API compatibles OpenAI : x-ratelimit-limit-requests, x-ratelimit-remaining-requests…
    [['requests', 'Requêtes'], ['tokens', 'Jetons']].forEach(function (k) {
      var lim = hd['x-ratelimit-limit-' + k[0]], rem = hd['x-ratelimit-remaining-' + k[0]];
      if (lim || rem) rows.push('<div class="kv"><span>' + k[1] + '</span><span>' + (rem != null ? esc(rem) + ' restants' : '') + (lim ? ' sur ' + esc(lim) : '') + '</span></div>');
    });
    if (!rows.length) Object.keys(hd).forEach(function (k) { rows.push('<div class="kv"><span>' + esc(k) + '</span><span>' + esc(hd[k]) + '</span></div>'); });
  }
  if (!rows.length) return '';
  return '<div><div class="l">Limites annoncées par le fournisseur <small class="muted">(dernier appel, ' + at + ')</small></div>' + rows.join('') + '</div>';
}

function opt(v, cur, l) { return '<option value="' + esc(v) + '"' + (String(v) === String(cur) ? ' selected' : '') + '>' + l + '</option>'; }

function renderSet() {
  var st = S.settings;
  if (!st) return;
  var pv = function (id) { return S.providers.filter(function (p) { return p.id === id; })[0] || {}; };
  var fn = FN.map(function (f) {
    var opts = Object.keys(PROV).filter(function (k) { return pv(k).supports && pv(k).supports[f[0]]; }).map(function (k) { return opt(k, st.providers[f[0]], PROV[k] + (k === 'infomaniak' ? ' (par défaut)' : '') + (pv(k).enabled && pv(k).hasKey ? '' : ' – inactif')); }).join('');
    return '<div><label class="l" for="prov-' + f[0] + '">' + f[1] + '</label><select id="prov-' + f[0] + '" class="field" data-set="providers.' + f[0] + '">' + opts + '</select></div>' + insFields(st, f[0]);
  }).join('');
  var trig = function (k, label, values) {
    return '<div><div class="l">' + label + '</div><div class="modes" role="group" aria-label="' + label + '">' + values.map(function (v) { return '<button type="button" data-a="set-trig" data-k="' + k + '" data-id="' + v[0] + '" aria-pressed="' + (st.trigger[k] === v[0]) + '">' + v[1] + '</button>'; }).join('') + '</div></div>';
  };
  var provPanels = S.providers.map(function (p) {
    var b = p.budget || {};
    var ratio = b.cap ? Math.min(1, b.ratio) : 0;
    var models = st.models[p.id] || {};
    var mfield = function (k, l) { return '<div><label class="l" for="m-' + p.id + '-' + k + '">' + l + '</label>' + modelSelect(p, k, models[k]) + '</div>'; };
    return '<div class="panel"><div class="kv"><h3>' + esc(p.label) + '</h3><span>' + (p.hasKey ? 'Clé enregistrée' : 'Aucune clé') + '</span></div>' +
      '<div class="switch" style="border:0;padding:0"><div><b>Activé</b><span>' + (p.id === 'infomaniak' ? 'Fournisseur principal.' : 'Rien ne part chez ' + esc(p.label) + ' tant que ce n\'est pas activé.') + '</span></div><button class="sw" role="switch" aria-checked="' + !!p.enabled + '" aria-label="Activer ' + esc(p.label) + '" data-a="set-enable" data-id="' + p.id + '"><i></i></button></div>' +
      (p.id === 'infomaniak' ? '<div><label class="l" for="ik-product">Identifiant du produit IA</label><input id="ik-product" class="field" inputmode="numeric" data-set="infomaniak.productId" value="' + esc(st.infomaniak.productId) + '" placeholder="ex. 104812"><div class="help"><span>Visible dans le manager Infomaniak, rubrique IA (« product_id »).</span></div></div>' +
        '<details><summary class="l">Adresse de l\'API (avancé)</summary><input id="ik-url" class="field" data-set="infomaniak.baseUrl" value="' + esc(st.infomaniak.baseUrl) + '"><div class="help"><span>{product_id} est remplacé automatiquement. À changer seulement si Infomaniak modifie son adresse.</span></div></details>' : '') +
      '<div><label class="l" for="key-' + p.id + '">Clé API</label><div class="pw-row"><input id="key-' + p.id + '" type="password" class="field" autocomplete="off" placeholder="' + (p.hasKey ? '•••••••• (remplacer)' : 'Coller la clé') + '"><button type="button" class="btn" data-a="key-save" data-id="' + p.id + '">Enregistrer</button></div>' +
      '<div class="actions" style="margin-top:8px"><button type="button" class="btn" data-a="key-test" data-id="' + p.id + '"' + (p.hasKey ? '' : ' disabled') + '>Tester la connexion</button>' + (p.hasKey ? '<button type="button" class="btn danger" data-a="key-del" data-id="' + p.id + '">Effacer la clé</button>' : '') + '</div><div class="help" id="ktest-' + p.id + '"></div></div>' +
      '<details' + (p.hasKey ? ' open' : '') + '><summary class="l">Modèles</summary><div class="grid2" id="models-' + p.id + '">' + mfield('chat', 'Texte (classement, synthèse)') + mfield('vision', 'Images') + (models.audio !== undefined ? mfield('audio', 'Audio') : '') + '</div>' +
      '<div class="help"><span>' + (p.models ? 'Modèles ouverts à votre compte, lus le ' + fmtFull(p.models.at) + '. ' : 'Enregistrez la clé puis cliquez « Tester la connexion » pour charger les modèles disponibles. ') + 'Le plus petit modèle suffit pour classer : c\'est le réglage le plus sobre.</span></div>' +
      (p.hasKey ? '<div class="actions"><button type="button" class="btn" data-a="key-test" data-id="' + p.id + '">Actualiser la liste</button></div>' : '') + '</details>' +
      '<div><label class="l" for="bud-' + p.id + '">Plafond mensuel (€)</label><input id="bud-' + p.id + '" class="field" type="number" min="0" step="0.5" data-set="budgets.' + p.id + '" value="' + (b.cap != null ? b.cap : '') + '" placeholder="Aucun plafond"></div>' +
      '<div class="meter' + (b.blocked ? ' blocked' : b.alert ? ' alert' : '') + '"><i style="width:' + Math.round(ratio * 100) + '%"></i></div>' +
      '<div class="kv"><span>Ce mois-ci</span><span>' + fmtEur(p.usage.cost) + (b.cap ? ' sur ' + fmtEur(b.cap) + ' (' + Math.round(b.ratio * 100) + ' %)' : '') + ' · ' + plural(p.usage.calls, 'appel', 'appels') + '</span></div>' + quotaHtml(p) + '</div>';
  }).join('');

  $('#view-set').innerHTML =
    '<p class="sub">Tout ce qui pilote l\'IA et la consommation. Les clés restent sur le serveur, chiffrées, et ne sont jamais réaffichées.</p>' +
    '<div class="sec"><h2 style="font-size:18px">Fournisseurs, clés et budget</h2><button class="btn" data-a="log-open">Journal des appels</button></div>' +
    '<p class="sub">Coûts estimés à partir des jetons consommés ; seule la facture du fournisseur fait foi. Alerte à 80 %, blocage à 100 % : les notes restent alors en attente, sans perte.</p>' +
    provPanels +
    '<div class="panel"><h3>Choix des IA</h3>' +
    '<p class="sub" style="margin:0">Sous chaque fonction, une consigne facultative pour le type de note concerné, envoyée seulement avec ces notes. Le type est connu dès l\'envoi, avant que l\'IA choisisse le carnet.</p>' + fn +
    '<div><label class="l" for="recours">Recours à un autre fournisseur</label><select id="recours" class="field" data-set="recours">' + opt('never', st.recours, 'Jamais') + opt('fail', st.recours, 'En cas d\'échec') + opt('ask', st.recours, 'À la demande (bouton sur la note)') + '</select></div></div>' +
    '<div class="panel"><h3>Déclenchement de l\'analyse</h3>' +
    trig('transcr', 'Transcription', [['auto', 'Automatique'], ['manual', 'Manuel']]) +
    trig('classif', 'Classement', [['auto', 'Automatique'], ['manual', 'Manuel']]) +
    trig('vision', 'Description des images', [['off', 'Désactivée'], ['demand', 'À la demande'], ['auto', 'Automatique']]) +
    trig('todos', 'Listes, échéances, heures et personnes', [['off', 'Désactivés'], ['auto', 'Automatiques']]) +
    trig('clean', 'Nettoyage des dictées', [['off', 'Désactivé'], ['auto', 'Automatique']]) +
    trig('enrich', 'Enrichissement des notes', [['off', 'Désactivé'], ['demand', 'À la demande'], ['auto', 'Automatique']]) +
    '<div class="help">' + I(IC.spark, 14) + '<span>Listes : si la note est une liste (courses, choses à faire), les éléments deviennent des cases à cocher, avec la date et l\'heure citées (« mardi prochain à 14 h ») et la personne désignée (« dis à Bob de… » : suggestion, un clic pour partager et assigner). « Rajoute du lait à ma liste » complète la liste existante (annulable). Nettoyage des dictées : hésitations retirées en local (gratuit), texte reformulé par l\'IA dans le même appel, original conservé. Aucun appel en plus ; une seule fois par note.</span></div>' +
    '<div class="help">' + I(IC.spark, 14) + '<span>Enrichissement : explication du sujet, pistes, recherches et liens vérifiés. Automatique : demandé dans l\'appel de classement (aucun appel en plus, réponse plus longue, fournisseur du classement), seulement pour les notes qui s\'y prêtent. À la demande : bouton « Enrichir » sur la note, un appel par clic.</span></div>' +
    '<div class="help"><span>En manuel, la note est enregistrée sans appel IA, avec le statut « À analyser ». Le re-tri et la synthèse restent toujours lancés par vous.</span></div></div>' +
    '<div class="panel"><h3>Création par l\'IA</h3>' +
    '<div><label class="l" for="pr-nb">Carnets</label><select id="pr-nb" class="field" data-set="propose.notebook" data-bool="1">' + opt('0', st.propose.notebook ? '1' : '0', 'Strict : seulement les carnets existants') + opt('1', st.propose.notebook ? '1' : '0', 'L\'IA peut proposer un nouveau carnet') + '</select></div>' +
    '<div><label class="l" for="pr-tag">Tags</label><select id="pr-tag" class="field" data-set="propose.tag" data-bool="1">' + opt('0', st.propose.tag ? '1' : '0', 'Strict : seulement les tags existants') + opt('1', st.propose.tag ? '1' : '0', 'L\'IA peut proposer de nouveaux tags') + '</select></div>' +
    '<div class="help"><span>Une proposition n\'est jamais créée sans votre clic. Aucun appel IA en plus.</span></div></div>' +
    '<div class="panel"><h3>Audio et images</h3>' +
    '<div><label class="l" for="maxsec">Durée maximale d\'un vocal</label><select id="maxsec" class="field" data-set="maxVoiceSec" data-num="1">' + opt(30, st.maxVoiceSec, '30 secondes') + opt(60, st.maxVoiceSec, '1 minute') + opt(120, st.maxVoiceSec, '2 minutes (maximum)') + '</select></div>' +
    '<div><label class="l" for="maxmb">Taille maximale d\'une image (Mo)</label><input id="maxmb" class="field" type="number" min="1" max="30" data-set="maxImageMb" data-num="1" value="' + st.maxImageMb + '"></div>' +
    '<div class="switch"><div><b>Réduire la photo avant envoi à l\'IA</b><span>1024 pixels de large : moins de données, coût plus bas.</span></div><button class="sw" role="switch" aria-checked="' + !!st.reduceImage + '" data-a="set-sw" data-id="reduceImage"><i></i></button></div></div>' +
    '<div class="panel"><h3>Synthèses</h3><div class="grid2">' +
    '<div><label class="l" for="smn">Notes maximum</label><input id="smn" class="field" type="number" min="5" data-set="synthMaxNotes" data-num="1" value="' + st.synthMaxNotes + '"></div>' +
    '<div><label class="l" for="smw">Mots maximum envoyés</label><input id="smw" class="field" type="number" min="500" step="500" data-set="synthMaxWords" data-num="1" value="' + st.synthMaxWords + '"></div>' +
    '<div><label class="l" for="hmax">Synthèses gardées dans l\'historique</label><input id="hmax" class="field" type="number" min="5" max="200" data-set="historyMax" data-num="1" value="' + st.historyMax + '"></div></div>' +
    '<div class="actions"><button class="btn" data-a="hist-open">Ouvrir l\'historique</button></div></div>' +

    '<div class="panel"><h3>Espace de travail</h3>' +
    '<div class="switch"><div><b>Tâches</b><span>Cases à cocher dans les notes, progression sur les cartes et onglet Tâches. Désactivées, elles sont masquées sans rien supprimer.</span></div><button class="sw" role="switch" aria-checked="' + tasksOn() + '" aria-label="Activer les tâches" data-a="set-feat" data-id="tasks"><i></i></button></div>' +
    '<div class="switch"><div><b>Propriétés des carnets</b><span>Statut, échéance, note… par carnet, modifiables dans la fiche d\'une note.</span></div><button class="sw" role="switch" aria-checked="' + propsOn() + '" aria-label="Activer les propriétés" data-a="set-feat" data-id="props"><i></i></button></div>' +
    '<div class="switch"><div><b>Vues Tableau, Kanban et Calendrier</b><span>Proposées quand un seul carnet est affiché (le kanban demande une propriété de type sélection, le calendrier une propriété de type date).</span></div><button class="sw" role="switch" aria-checked="' + viewsOn() + '" aria-label="Activer les vues supplémentaires" data-a="set-feat" data-id="views"><i></i></button></div>' +
    '<div class="switch"><div><b>Liens entre notes</b><span>Citez une note avec [[Titre]] ; la note citée affiche « Citée dans ».</span></div><button class="sw" role="switch" aria-checked="' + linksOn() + '" aria-label="Activer les liens entre notes" data-a="set-feat" data-id="links"><i></i></button></div>' +
    '<div class="switch"><div><b>Modèles de notes</b><span>Compte rendu, courses, fiche livre, projet, proposés à la création d\'une note.</span></div><button class="sw" role="switch" aria-checked="' + templatesOn() + '" aria-label="Activer les modèles de notes" data-a="set-feat" data-id="templates"><i></i></button></div>' +
    '<div class="switch"><div><b>Fonctions IA sur les notes</b><span>Transformer une note (tâches, résumé, reformulation) et poser une question à ses notes. Toujours manuelles : un appel par clic, compté dans le plafond mensuel.</span></div><button class="sw" role="switch" aria-checked="' + aiOn() + '" aria-label="Activer les fonctions IA sur les notes" data-a="set-feat" data-id="ai"><i></i></button></div></div>' +
    '<div id="usersbox"></div>' +
    '<div class="panel"><h3>Carnets et tags</h3><div class="actions"><button class="btn" data-a="tab" data-id="cats">Gérer les carnets et les tags</button></div></div>' +
    '<div class="savebar" id="savebar" hidden><span>Modifications non enregistrées</span><button class="btn primary" data-a="set-save" id="setsave">Enregistrer les réglages</button></div>';
  setDirty = false;
  if (isAdmin()) renderUsers();
  autoRefreshModels();
}

/* Installer sur cet appareil : ouverture sur l'accueil ou directement sur « Nouvelle note ». */
function installPref() { try { return localStorage.getItem('mainotes-install') === 'new' ? 'new' : 'home'; } catch (e) { return 'home'; } }
function renderInstall() {
  var box = $('#installpanel');
  if (!box) return;
  var pref = installPref();
  var ua = navigator.userAgent;
  var ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && 'ontouchend' in document);
  var android = /Android/.test(ua);
  var choice = function (v, img, title, sub) {
    return '<button type="button" data-a="install-pref" data-id="' + v + '" aria-pressed="' + (pref === v) + '"><img src="icons/' + img + '" alt="">' + title + '<small>' + sub + '</small></button>';
  };
  var how = installPrompt ? '<div class="actions"><button class="btn primary" data-a="install-go">' + I(IC.upload, 18) + 'Installer « ' + (pref === 'new' ? 'Nouvelle note' : 'mAInotes') + ' »</button></div>'
    : ios ? '<div class="help"><span>Sur iPhone ou iPad, dans <b>Safari</b> : bouton <b>Partager</b> (carré avec une flèche) › <b>Sur l\'écran d\'accueil</b> › Ajouter.</span></div>'
    : android ? '<div class="help"><span>Dans <b>Chrome</b> : menu <b>⋮</b> › <b>Installer l\'application</b> (ou « Ajouter à l\'écran d\'accueil »).</span></div>'
    : '<div class="help"><span>Dans Chrome ou Edge : icône d\'installation à droite de la barre d\'adresse, ou menu › Installer.</span></div>';
  box.innerHTML = '<h3>Installer sur cet appareil</h3>' +
    (isInstalled() ? '<p class="sub" style="margin:0">' + I(IC.check || '<path d="m5 12 5 5 9-10"/>', 14) + ' Vous utilisez l\'application installée, en plein écran.</p>' : '<p class="sub" style="margin:0">L\'application s\'ouvre en plein écran, comme une application du téléphone. Choisissez sur quoi elle s\'ouvre :</p>') +
    '<div class="install-choice">' + choice('home', 'icon-192.png', 'mAInotes', 'Ouvre l\'accueil') + choice('new', 'new-192.png', 'Nouvelle note', 'Ouvre directement la création d\'une note') + '</div>' +
    how +
    '<div class="help"><span><b>Mode voiture</b> : cette adresse ouvre l\'enregistrement et le démarre aussitôt ; la note est enregistrée dès que vous touchez le gros bouton d\'arrêt. Il ne s\'active que par cette adresse : dans Routines (Samsung), Tasker ou MacroDroid, créez « quand le Bluetooth de la voiture se connecte, ouvrir cette adresse ». Il s\'éteint tout seul après 10 minutes sans enregistrement :<br><input class="field" readonly value="' + esc(new URL('./?action=new&type=voice&car=1', location.href).href) + '" onclick="this.select()" aria-label="Adresse du mode voiture" style="margin-top:6px"></span></div>' +
    '<div class="help"><span>Pour avoir les deux icônes, installez une fois avec chaque choix. Sur Android, un appui long sur l\'icône « mAInotes » propose aussi les raccourcis Écrire, Parler et Photo.</span></div>';
  accordionize(box.parentNode);
}
function setInstallPref(v) {
  try { localStorage.setItem('mainotes-install', v); } catch (e) { /* rien */ }
  $('#manifest-link').href = v === 'new' ? 'manifest-new.json' : 'manifest.json';
  $('#apple-icon').href = v === 'new' ? 'icons/new-apple-touch-icon.png' : 'icons/apple-touch-icon.png';
  $('#apple-title').content = v === 'new' ? 'Nouvelle note' : 'mAInotes';
  // Safari (iPhone) installe l'adresse affichée : on la fait correspondre au choix.
  try { history.replaceState(null, '', v === 'new' ? './?action=new' : './'); } catch (e) { /* rien */ }
  renderInstall();
}

// Charge d'office la liste des modèles de chaque fournisseur qui a une clé, si elle
// manque ou date de plus de 7 jours (une seule fois par ouverture de l'application).
var modelsTried = {};
function autoRefreshModels() {
  var todo = S.providers.filter(function (p) {
    return p.hasKey && !modelsTried[p.id] && (!p.models || Date.now() - p.models.at > 7 * 864e5);
  });
  var chain = Promise.resolve();
  todo.forEach(function (p) {
    modelsTried[p.id] = true;
    chain = chain.then(function () { return testKey(p.id); });
  });
}

function collectSettings() {
  var out = {};
  $$('#view-set [data-set]').forEach(function (el) {
    var path = el.getAttribute('data-set').split('.');
    var v = el.value;
    if (el.hasAttribute('data-num')) v = Number(v);
    if (el.hasAttribute('data-bool')) v = v === '1';
    var o = out;
    for (var i = 0; i < path.length - 1; i++) o = o[path[i]] = o[path[i]] || {};
    o[path[path.length - 1]] = v;
  });
  return out;
}
function saveSettings(extra) {
  var body = extra || collectSettings();
  return api('PATCH', 'settings', body).then(function (r) {
    S.settings = r.settings; S.providers = r.providers; saveCache();
    setDirty = false;
    if (tab === 'set') renderSet();
    render();
    if (!extra) toast('Réglages enregistrés');
  }, fail);
}

/* ---------- Compte ---------- */
// Version affichée : le code réellement chargé dans cette page, la copie hors connexion de l'appareil et la version du serveur.
function renderVersion() {
  var el = $('#vertxt');
  if (!el) return;
  var num = function (t) { var m = /mainotes-v(\d+)/.exec(t || ''); return m ? +m[1] : 0; };
  var cache = window.caches && caches.keys ? caches.keys().then(function (ks) { return Math.max.apply(null, [0].concat(ks.map(num))); }) : Promise.resolve(0);
  var server = fetch('sw.js', { cache: 'no-store' }).then(function (r) { return r.text(); }).then(num).catch(function () { return 0; });
  Promise.all([cache, server]).then(function (v) {
    var late = v[1] && APP_BUILD < v[1];
    el.innerHTML = 'Code chargé : <b>v' + APP_BUILD + '</b> · serveur : <b>' + (v[1] ? 'v' + v[1] : '?') + '</b> · copie hors connexion : v' + (v[0] || '?') + '.' +
      (late ? ' <b>Une mise à jour est disponible</b> : fermez puis rouvrez l\'application.' : v[1] ? ' Vous êtes à jour.' : '') +
      (!late && v[0] && v[0] < APP_BUILD ? ' <span class="muted">(La copie hors connexion se met à jour toute seule ; elle ne sert que sans réseau.)</span>' : '');
  });
}
function renderAccount() {
  accountLoaded = true;
  $('#view-account').innerHTML = '<p class="sub">Chargement…</p>';
  api('GET', 'account').then(function (r) {
    var u = r.user;
    S.user = u;
    $('#view-account').innerHTML =
      '<div class="sec" style="margin-top:8px"><p class="sub" style="margin:0;flex:1 1 200px">' + esc(u.name || u.login) + ' · ' + (u.role === 'admin' ? 'administrateur' : 'compte') + ', créé le ' + fmtFull(u.createdAt) + '.</p><button class="btn" data-a="logout">Se déconnecter</button></div>' +
      (u.mustChangePassword ? '<div class="banner warn">Votre mot de passe a été défini par l\'administrateur : choisissez-en un nouveau ci-dessous.</div>' : '') +
      '<div class="panel" id="installpanel"></div>' +
      '<div id="notifybox"></div>' +
      '<div class="panel" id="verbox"><h3>Version de l\'application</h3><p class="sub" style="margin:0" id="vertxt">Vérification…</p></div>' +
      '<form class="panel" id="f-profile"><h3>Profil</h3>' +
      '<div><label class="l" for="acc-name">Nom affiché</label><input id="acc-name" class="field" maxlength="80" value="' + esc(u.name) + '" autocomplete="name"></div>' +
      '<div><label class="l" for="acc-login">Identifiant de connexion</label><input id="acc-login" class="field" maxlength="120" value="' + esc(u.login) + '" autocomplete="username"></div>' +
      '<div id="acc-pw-wrap" hidden><label class="l" for="acc-pw">Mot de passe actuel (pour changer l\'identifiant)</label><input id="acc-pw" type="password" class="field" autocomplete="current-password"></div>' +
      '<div class="err" id="acc-err" role="alert" hidden></div>' +
      '<div class="actions"><button type="submit" class="btn primary">Enregistrer le profil</button></div></form>' +
      '<form class="panel" id="f-password"><h3>Mot de passe</h3>' +
      '<p class="sub" style="margin:0">Dernier changement : ' + fmtFull(u.passwordChangedAt || u.createdAt) + '.</p>' +
      '<div><label class="l" for="pw-cur">Mot de passe actuel</label><input id="pw-cur" type="password" class="field" autocomplete="current-password" required></div>' +
      '<div><label class="l" for="pw-new">Nouveau mot de passe</label><input id="pw-new" type="password" class="field" autocomplete="new-password" minlength="10" required><div class="help"><span>10 caractères au moins.</span></div></div>' +
      '<div><label class="l" for="pw-new2">Confirmer</label><input id="pw-new2" type="password" class="field" autocomplete="new-password" minlength="10" required></div>' +
      '<div class="switch" style="border:0;padding:0"><div><b>Déconnecter les autres appareils</b><span>Recommandé si le mot de passe a pu être vu.</span></div><button type="button" class="sw" role="switch" aria-checked="true" id="pw-others" data-a="sw-local"><i></i></button></div>' +
      '<div class="err" id="pw-err" role="alert" hidden></div>' +
      '<div class="actions"><button type="submit" class="btn primary">Changer le mot de passe</button></div></form>' +
      '<div class="panel"><h3>Appareils connectés</h3><div style="display:flex;flex-direction:column;gap:8px">' +
      r.sessions.map(function (s) {
        return '<div class="row" style="cursor:default"><span class="rt"><b>' + esc(s.device) + (s.current ? ' <small>· cet appareil</small>' : '') + '</b><span>Connecté le ' + fmtFull(s.createdAt) + ' · actif ' + fmtDate(s.lastSeen) + '</span></span>' + (s.current ? '' : '<button class="btn" style="height:44px" data-a="sess-del" data-id="' + s.id + '">Déconnecter</button>') + '</div>';
      }).join('') + '</div>' +
      (r.sessions.length > 1 ? '<div class="actions"><button class="btn" data-a="sess-others">Déconnecter tous les autres appareils</button></div>' : '') + '</div>' +
      '<div class="panel"><h3>Vos données</h3><p class="sub" style="margin:0">Export complet : notes, médias (encodés dans le fichier), carnets, tags, synthèses et réglages. Les clés API n\'y figurent pas.</p>' +
      '<div class="actions"><a class="btn" href="api/export" download>Exporter mes données (JSON)</a></div></div>' +
      '<form class="panel" id="f-delete" style="border-color:var(--danger)"><h3>Supprimer le compte</h3><p class="sub" style="margin:0">Efface définitivement toutes les notes, fichiers, synthèses, réglages et clés API. L\'application revient à l\'écran de création de compte. Pensez à exporter d\'abord.</p>' +
      '<div><label class="l" for="del-pw">Mot de passe</label><input id="del-pw" type="password" class="field" autocomplete="current-password" required></div>' +
      '<div><label class="l" for="del-confirm">Tapez SUPPRIMER</label><input id="del-confirm" class="field" autocomplete="off" required></div>' +
      '<div class="err" id="del-err" role="alert" hidden></div>' +
      '<div class="actions"><button type="submit" class="btn danger">Supprimer définitivement</button></div></form>';
    bindAccountForms(u);
    renderInstall();
    renderVersion();
    renderNotify();
    accordionize($('#view-account'));
  }, function (e) { $('#view-account').innerHTML = '<p class="err">' + esc(e.message) + '</p>'; });
}

function bindAccountForms(u) {
  var showErr = function (id, m) { var el = $('#' + id); el.textContent = m; el.hidden = !m; };
  $('#acc-login').addEventListener('input', function () { $('#acc-pw-wrap').hidden = this.value.trim() === u.login; });
  $('#f-profile').addEventListener('submit', function (e) {
    e.preventDefault();
    showErr('acc-err', '');
    api('PATCH', 'account', { name: $('#acc-name').value.trim(), login: $('#acc-login').value.trim(), currentPassword: $('#acc-pw').value })
      .then(function (r) { S.user = r.user; toast('Profil enregistré'); render(); renderAccount(); }, function (er) { showErr('acc-err', er.message); });
  });
  $('#f-password').addEventListener('submit', function (e) {
    e.preventDefault();
    showErr('pw-err', '');
    if ($('#pw-new').value !== $('#pw-new2').value) return showErr('pw-err', 'Les deux mots de passe ne correspondent pas.');
    api('POST', 'account/password', { current: $('#pw-cur').value, next: $('#pw-new').value, logoutOthers: $('#pw-others').getAttribute('aria-checked') === 'true' })
      .then(function () { toast('Mot de passe changé'); renderAccount(); }, function (er) { showErr('pw-err', er.message); });
  });
  $('#f-delete').addEventListener('submit', function (e) {
    e.preventDefault();
    showErr('del-err', '');
    if (!confirm('Supprimer définitivement le compte et toutes les notes ?')) return;
    api('DELETE', 'account', { password: $('#del-pw').value, confirm: $('#del-confirm').value.trim() })
      .then(function () {
        clearCache();
        outbox = [];
        S = { user: null, users: [], notebooks: [], tags: [], notes: [], settings: null, providers: [], retri: null, synthesesCount: 0 };
        showAuth('setup', {});
        toast('Compte supprimé.');
      }, function (er) { showErr('del-err', er.message); });
  });
}

function openLog() {
  modal = 'log';
  openSheet(shead('Journal des appels IA') + '<div class="loglist" id="loglist"><p class="sub">Chargement…</p></div>', 'Journal des appels');
  api('GET', 'log').then(function (r) {
    var lbl = { classif: 'Classement', transcr: 'Transcription', vision: 'Description', synth: 'Synthèse' };
    $('#loglist').innerHTML = r.log.length ? r.log.map(function (l) {
      return '<div><span>' + fmtFull(l.date) + '</span><b>' + (lbl[l.fn] || l.fn) + '</b><span>' + PROV[l.provider] + '</span><span>' + fmtEur(l.cost) + '</span>' + (l.ok ? '<span class="ok">OK</span>' : '<span class="ko" title="' + esc(l.error || '') + '">Échec</span>') + '</div>';
    }).join('') : '<p class="sub">Aucun appel pour l\'instant.</p>';
  }, fail);
}

/* ---------- Utilisateurs (administrateur) ---------- */
function renderUsers() {
  api('GET', 'users').then(function (r) {
    var rows = r.users.map(function (x) {
      var me = S.user && x.id === S.user.id;
      return '<div class="urow"><span class="rt"><b>' + esc(x.name) + (me ? ' <small>· vous</small>' : '') + '</b><span>' + esc(x.login) + ' · ' + (x.role === 'admin' ? 'administrateur' : 'compte') + ' · ' + plural(x.notes, 'note', 'notes') + (x.mustChangePassword ? ' · mot de passe provisoire' : '') + '</span></span>' +
        (me ? '' : '<span style="display:flex;gap:6px;flex-wrap:wrap"><button class="btn" style="height:40px" data-a="user-pw" data-id="' + x.id + '">Mot de passe</button><button class="btn" style="height:40px" data-a="user-role" data-id="' + x.id + '" data-role="' + (x.role === 'admin' ? 'user' : 'admin') + '">' + (x.role === 'admin' ? 'Retirer admin' : 'Nommer admin') + '</button><button class="btn danger" style="height:40px" data-a="user-del" data-id="' + x.id + '" data-name="' + esc(x.name) + '">Supprimer</button></span>') + '</div>';
    }).join('');
    $('#usersbox').innerHTML = '<div class="panel"><h3>Utilisateurs</h3><p class="sub" style="margin:0">Vous créez les comptes (pas d\'inscription libre). Chacun a ses carnets, tags et notes, privés par défaut, et partage ce qu\'il veut. Les clés d\'IA, le plafond mensuel et les réglages restent les vôtres.</p>' +
      '<div style="display:flex;flex-direction:column;gap:8px">' + rows + '</div>' +
      '<form id="f-newuser" style="display:flex;flex-direction:column;gap:8px;margin-top:8px"><div class="l" style="margin:0">Ajouter un compte</div>' +
      '<input id="nu-name" class="field" maxlength="80" placeholder="Nom affiché" aria-label="Nom affiché" autocomplete="off">' +
      '<input id="nu-login" class="field" maxlength="120" placeholder="Identifiant de connexion" aria-label="Identifiant" autocomplete="off" required>' +
      '<input id="nu-pw" class="field" type="text" minlength="10" placeholder="Mot de passe provisoire (10 caractères au moins)" aria-label="Mot de passe provisoire" autocomplete="off" required>' +
      '<div class="err" id="nu-err" role="alert" hidden></div>' +
      '<div class="actions"><button type="submit" class="btn primary">Créer le compte</button></div></form></div>';
    $('#f-newuser').addEventListener('submit', function (e) {
      e.preventDefault();
      api('POST', 'users', { name: $('#nu-name').value.trim(), login: $('#nu-login').value.trim(), password: $('#nu-pw').value })
        .then(function () { toast('Compte créé : transmettez l\'identifiant et le mot de passe provisoire'); return sync(); }).then(renderUsers, function (er) { var el = $('#nu-err'); el.textContent = er.message; el.hidden = false; });
    });
  }, function (e) { $('#usersbox').innerHTML = '<p class="err">' + esc(e.message) + '</p>'; });
}

/* ---------- Notifications à la date d'une note ou d'une tâche ---------- */
function b64ToBytes(b64) {
  var pad = '='.repeat((4 - b64.length % 4) % 4), raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  var out = new Uint8Array(raw.length);
  for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}
function pushSupported() { return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window; }
function thisSub() {
  if (!pushSupported()) return Promise.resolve(null);
  return navigator.serviceWorker.ready.then(function (reg) { return reg.pushManager.getSubscription(); }).catch(function () { return null; });
}
// À chaque ouverture (session connue) : renvoie l'abonnement de cet appareil au serveur (base restaurée, appareil
// renouvelé) et le recrée en silence si le navigateur l'a perdu alors que l'autorisation reste accordée, ou si les
// clés du serveur ont changé. Seulement si l'appareil s'était abonné pour ce compte ; ne demande jamais rien.
function resyncPush() {
  try {
    if (!pushSupported() || Notification.permission !== 'granted' || !S.user) return;
    var uid = localStorage.getItem('mn-push-uid'), wasOn = uid === String(S.user.id);
    navigator.serviceWorker.ready.then(function (reg) {
      return api('GET', 'notify').then(function (n) {
        var want = b64ToBytes(n.publicKey), replaced = false;
        return reg.pushManager.getSubscription().then(function (sub) {
          var have = sub && sub.options && sub.options.applicationServerKey;
          if (sub && have && (have.byteLength !== want.length || new Uint8Array(have).some(function (b, i) { return b !== want[i]; }))) {
            replaced = true;
            return sub.unsubscribe().then(function () { return null; });
          }
          return sub;
        }).then(function (sub) {
          if (sub) return sub;
          if (!wasOn && !replaced) return null;
          return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: want });
        }).then(function (sub) {
          if (!sub) return;
          try { localStorage.setItem('mn-push-uid', String(S.user.id)); } catch (e) {}
          return api('POST', 'notify/subscribe', { subscription: sub.toJSON(), device: (navigator.userAgent.match(/(Edg|Firefox|Chrome|Safari)\//) || [, 'navigateur'])[1] });
        });
      });
    }).catch(function () { /* hors ligne : à la prochaine ouverture */ });
  } catch (e) { /* stockage indisponible */ }
}
function renderNotify() {
  var box = $('#notifybox');
  if (!box) return;
  Promise.all([api('GET', 'notify'), thisSub()]).then(function (r) {
    var n = r[0], sub = r[1], here = !!sub, denied = pushSupported() && Notification.permission === 'denied';
    var hours = ''; for (var h = 5; h <= 22; h++) hours += opt(h, n.hour, (h < 10 ? '0' : '') + h + ' h');
    box.innerHTML = '<div class="panel"><h3>Notifications</h3>' +
      '<p class="sub" style="margin:0">Une notification par jour, à l\'heure choisie : les tâches à faire et les notes dont la date limite tombe ce jour-là (vos tâches, et celles non assignées des notes que vous voyez). Aucun appel IA.</p>' +
      '<div class="switch" style="border:0;padding:0"><div><b>Recevoir les notifications</b><span>' + plural(n.devices, 'appareil abonné', 'appareils abonnés') + '.</span></div><button type="button" class="sw" role="switch" aria-checked="' + n.enabled + '" aria-label="Recevoir les notifications" data-a="notify-toggle"><i></i></button></div>' +
      '<div><label class="l" for="notify-hour">Résumé du matin (heure belge)</label><select id="notify-hour" class="field">' + hours + '</select></div>' +
      '<div><label class="l" for="notify-lead">Rappel des notes et tâches qui ont une heure</label><select id="notify-lead" class="field">' + [[0, 'À l\'heure'], [15, '15 minutes avant'], [30, '30 minutes avant'], [60, '1 heure avant'], [120, '2 heures avant']].map(function (o) { return opt(o[0], n.lead, o[1]); }).join('') + '</select></div>' +
      (!pushSupported() ? '<div class="help"><span>Ce navigateur ne gère pas les notifications. Sur iPhone et iPad, installez d\'abord l\'appli sur l\'écran d\'accueil (Partager › Sur l\'écran d\'accueil).</span></div>' :
        denied ? '<div class="help"><span>Les notifications sont bloquées pour ce site : autorisez-les dans les réglages du navigateur, puis revenez ici.</span></div>' :
        '<div class="actions">' + (here ? '<button type="button" class="btn" data-a="notify-test">Envoyer un test</button><button type="button" class="btn" data-a="notify-disable">Désactiver sur cet appareil</button>' : '<button type="button" class="btn primary" data-a="notify-enable">Activer sur cet appareil</button>') + '</div>' +
        '<div class="help"><span>' + (here ? 'Cet appareil est abonné.' : 'Cet appareil n\'est pas encore abonné : chaque appareil s\'active séparément.') + '</span></div>') + '</div>';
  }, function () { box.innerHTML = ''; });
}
function notifyEnable() {
  if (!pushSupported()) return toast('Notifications non prises en charge ici.');
  Notification.requestPermission().then(function (perm) {
    if (perm !== 'granted') { toast('Notifications refusées.'); return renderNotify(); }
    return api('GET', 'notify').then(function (n) {
      return navigator.serviceWorker.ready.then(function (reg) { return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(n.publicKey) }); });
    }).then(function (sub) {
      return api('POST', 'notify/subscribe', { subscription: sub.toJSON(), device: (navigator.userAgent.match(/(Edg|Firefox|Chrome|Safari)\//) || [, 'navigateur'])[1] });
    }).then(function () { try { localStorage.setItem('mn-push-uid', String(S.user.id)); } catch (e) {} toast('Notifications activées sur cet appareil'); renderNotify(); });
  }).catch(function (e) { toast('Activation impossible : ' + (e && e.message || e)); renderNotify(); });
}
function notifyDisable() {
  try { localStorage.removeItem('mn-push-uid'); } catch (e) {}
  thisSub().then(function (sub) {
    if (!sub) return;
    var ep = sub.endpoint;
    return sub.unsubscribe().then(function () { return api('POST', 'notify/unsubscribe', { endpoint: ep }); });
  }).then(function () { toast('Notifications désactivées sur cet appareil'); renderNotify(); }, fail);
}
