// Analyse des notes en tâche de fond : transcription, description d'image, puis
// classement sur le texte seul. Re-tri et synthèse passent aussi par ici.
const fs = require('fs');
const crypto = require('crypto');
const { uid } = require('./store');
const { parseJsonLoose } = require('./ai/util');
const { extractUrls, refreshLinks, linksText } = require('./links');
const { ENRICH_FIELD, finalizeEnrichment } = require('./enrich');
const createAccess = require('./access');
const { cleanSpeech } = require('./speech');

const TYPE_LABEL = { text: 'Texte', voice: 'Note vocale', image: 'Image', synthesis: 'Synthèse' };
const MAX_CLASSIF_CHARS = 4000;

// Les lignes « {{tâche:ID}} » du texte renvoient à la liste des tâches (ajoutée plus bas) : elles ne partent pas à l'IA.
const stripMarks = (c) => String(c || '').replace(/^\s*(?:\{\{tâche:[A-Za-z0-9_-]+\}\}|\{\{colonnes\}\}|\{\{\|\}\}|\{\{\/colonnes\}\})\s*$/gm, '').replace(/\n{3,}/g, '\n\n');
function baseText(n) {
  const todos = (n.todos || []).length ? 'Tâches :\n' + n.todos.map((t) => '- ' + t.text).join('\n') : '';
  return [stripMarks(n.content), n.transcript, n.description, todos].filter((s) => s && String(s).trim()).join('\n\n');
}

// Texte complet de la note, aperçus des liens compris (recherche, re-tri, synthèse).
function noteText(n) {
  return [baseText(n), linksText(n)].filter(Boolean).join('\n\n');
}

function linksStale(n) {
  const urls = extractUrls(n.content);
  const have = (n.links || []).map((l) => l.url);
  return urls.length !== have.length || urls.some((u) => !have.includes(u));
}

function words(s) {
  return String(s || '').split(/\s+/).filter(Boolean).length;
}

module.exports = function createPipeline(store, ai) {
  const db = () => store.db;
  const access = createAccess(store);
  // Carnets et tags d'un compte : l'IA ne range une note que parmi ceux de son propriétaire.
  const nbsOf = (ownerId) => db().notebooks.filter((c) => c.ownerId === ownerId);
  const tagsOf = (ownerId) => db().tags.filter((t) => t.ownerId === ownerId);
  const ownerContext = (n) => { const u = store.user(n.ownerId); return (u && u.context) || ''; };
  const queue = [];
  let running = false;

  function touch(n) { n.updatedAt = Date.now(); }

  // ---------- Propriétés remplies par l'IA et notes liées (même appel que le classement) ----------
  // Propriétés marquées « IA » : celles du carnet déjà choisi, sinon celles de tous les carnets
  // (l'IA ne remplit que celles du carnet qu'elle retient). Aucun appel en plus.
  function aiProps(n, withNotebook) {
    const s = db().settings;
    if (s.features && s.features.props === false) return [];
    const out = [];
    nbsOf(n.ownerId).concat(withNotebook ? [] : db().notebooks.filter((c) => c.id === n.notebookId && c.ownerId !== n.ownerId)).forEach((c) => {
      if (!withNotebook && c.id !== n.notebookId) return;
      (c.properties || []).filter((p) => p.ai).forEach((p) => out.push({ code: 'P' + (out.length + 1), notebookId: c.id, nbName: c.name, prop: p }));
    });
    return out;
  }
  function relatedCandidates(n) {
    if ((db().settings.features || {}).links === false) return [];
    const terms = [...new Set(plain(baseText(n).slice(0, 600)).split(/[^a-z0-9]+/).filter((w) => w.length >= 4 && !STOP.has(w)))].slice(0, 15);
    if (!terms.length) return [];
    const off = new Set(n.relatedOff || []);
    const mine = plain(stripMarks(n.content));
    return db().notes.filter((x) => x.ownerId === n.ownerId && x.id !== n.id && !x.trashedAt && x.type !== 'synthesis' && x.title && !off.has(x.id) && !mine.includes('[[' + plain(x.title).trim() + ']]'))
      .map((x) => {
        const title = plain(x.title), body = plain(baseText(x).slice(0, 800));
        let score = 0;
        for (const w of terms) { if (title.includes(w)) score += 2; if (body.includes(w)) score += 1; }
        return { n: x, score };
      }).filter((x) => x.score >= 2).sort((a, b) => b.score - a.score).slice(0, 5).map((x) => x.n);
  }
  function propValueFromAi(p, v) {
    if (v === null || v === undefined || v === '') return undefined;
    if (p.type === 'select') return p.options.includes(v) ? v : undefined;
    if (p.type === 'date') return /^\d{4}-\d{2}-\d{2}$/.test(String(v)) && !isNaN(Date.parse(v)) ? String(v) : undefined;
    if (p.type === 'number') { const x = Number(v); return Number.isFinite(x) ? x : undefined; }
    if (p.type === 'checkbox') return v === true || v === 'true' ? true : undefined;
    if (p.type === 'url') return /^https?:\/\//i.test(String(v)) ? String(v).slice(0, 500) : undefined;
    return typeof v === 'string' || typeof v === 'number' ? String(v).trim().slice(0, 200) || undefined : undefined;
  }
  function propLine(p) {
    const t = { text: 'texte court', number: 'nombre', date: 'date AAAA-MM-JJ', select: 'choix parmi : ' + (p.options || []).join(' | '), checkbox: 'true si vrai, sinon omis', url: 'adresse web' }[p.type];
    return `${p.name} (${t})`;
  }

  // ---------- Prompt de classement ----------
  // Liens dont le petit descriptif reste à rédiger : il est demandé dans le même appel
  // que le classement (une ligne de plus dans la réponse, aucun appel supplémentaire).
  function linksToDescribe(n) {
    return (n.links || []).filter((l) => !l.aiDescription);
  }

  // Consignes du propriétaire selon le type de note (et pour les liens qu'elle contient).
  function typeInstructions(n) {
    const ins = db().settings.instructions || {};
    const out = [];
    if (ins[n.type]) out.push(`Notes de type « ${TYPE_LABEL[n.type]} » : ${ins[n.type]}`);
    if (ins.link && (n.links || []).length) out.push('Notes qui contiennent un lien : ' + ins.link);
    return out.length ? '\nConsignes du propriétaire :\n' + out.join('\n') : '';
  }

  // Tâches : extraites dans l'appel de classement (aucun appel en plus), une seule fois par
  // note, seulement si la note n'a pas déjà de tâches et que la fonction est activée.
  function wantsTodos(n, opts) {
    const s = db().settings;
    if ((s.features && s.features.tasks === false) || (s.trigger && s.trigger.todos === 'off')) return false;
    return !opts.noTodos && !n.todosAuto && !(n.todos || []).length && n.type !== 'synthesis';
  }
  const JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
  // Quatre automatismes demandés dans le même appel de classement (aucun appel en plus) :
  // tâches avec échéance, heure et personne ; ajout à une liste existante ; dictée nettoyée.
  const TODOS_FIELD = '"taches": si la note est une liste (courses, choses à faire, à emporter…) ou contient des actions à accomplir : objet {"liste": ["un élément court par ligne, quantité comprise (ex. \\"500 g de patates\\")"], "echeance": "AAAA-MM-JJ" ou null}. "echeance" = date limite de toute la note (« mardi prochain », « demain »…), calculée à partir de la date du jour. "heure" = heure citée pour toute la note (« à 14 h » donne "14:00"), sinon null. Pour un élément qui a sa propre date, sa propre heure ou une personne désignée (« dis à Bob de… », « Alice doit… »), écris-le en objet {"texte": "…", "echeance": "AAAA-MM-JJ" ou omis, "heure": "HH:MM" ou omis, "pour": code de personne ex. "U2" ou omis} au lieu d\'une simple chaîne. null pour "taches" si la note n\'est qu\'un texte à lire ou à retenir';
  const APPEND_FIELD = '"ajout_a": code A# d\'une liste existante si la note demande d\'AJOUTER des éléments à cette liste (« ajoute du lait à ma liste »), sinon null ; dans ce cas "taches.liste" ne contient que les nouveaux éléments';
  const CLEAN_FIELD = '"texte_propre": la transcription réécrite proprement : sans hésitations, répétitions ni formules adressées à un assistant (« est-ce que tu pourrais… »), mêmes informations, rien d\'inventé ni de retiré, même langue';

  function classifPrompt(n, { withNotebook, enrich, todos, people = [], appendCands = [], clean = false }) {
    const s = db().settings;
    const nbs = nbsOf(n.ownerId);
    const tags = tagsOf(n.ownerId);
    const lines = [];
    lines.push('Range cette note personnelle. Réponds uniquement par un objet JSON.');
    const ctx = ownerContext(n);
    if (ctx) lines.push('\nÀ propos de ce carnet de notes (décrit par son propriétaire) :\n' + ctx);
    const ti = typeInstructions(n);
    if (ti) lines.push(ti);
    if (withNotebook) {
      lines.push('\nCarnets (un seul par note) :');
      nbs.forEach((c, i) => lines.push(`C${i + 1} ${c.name}${c.desc ? ' : ' + c.desc : ''}`));
    }
    lines.push('\nTags (zéro, un ou plusieurs) :');
    tags.forEach((t, i) => lines.push(`T${i + 1} ${t.name}${t.desc ? ' : ' + t.desc : ''}`));
    lines.push('\nNote :\n"""\n' + baseText(n).slice(0, MAX_CLASSIF_CHARS) + '\n"""');
    const pending = linksToDescribe(n);
    (n.links || []).filter((l) => l.aiDescription).forEach((l) => lines.push(`Lien : ${l.title} — ${l.description} (${l.url})`));
    if (pending.length) {
      lines.push('\nLiens présents dans la note (aperçu lu sur la page) :');
      pending.forEach((l, i) => {
        lines.push(`L${i + 1} ${l.url}`);
        if (l.title) lines.push(`  Titre : ${l.title}`);
        if (l.summary) lines.push(`  Résumé de la page : ${l.summary}`);
        if (l.excerpt) lines.push(`  Extrait : ${l.excerpt.slice(0, 500)}`);
        if (l.error && !l.title) lines.push('  (page illisible : déduis-le de l\'adresse)');
      });
    }
    const props = aiProps(n, withNotebook);
    const cands = relatedCandidates(n);
    if (props.length) {
      lines.push('\nPropriétés à remplir (seulement celles du carnet que tu retiens ; date du jour : ' + new Date().toISOString().slice(0, 10) + ') :');
      props.forEach((x) => lines.push(`${x.code} [${x.nbName}] ${propLine(x.prop)}`));
    }
    if (cands.length) {
      lines.push('\nNotes existantes proches (candidates) :');
      cands.forEach((x, i) => lines.push(`N${i + 1} ${x.title} : ${baseText(x).replace(/\s+/g, ' ').slice(0, 90)}`));
    }
    const fields = ['"titre": titre court et parlant (8 mots max), en français'];
    if (withNotebook) fields.push('"carnet": code du carnet (ex. "C2") ou null si aucun ne convient');
    fields.push('"tags": liste de codes de tags (ex. ["T1"]), seulement s\'ils conviennent vraiment');
    fields.push('"confiance": nombre entre 0 et 1');
    // En mode strict, ces lignes sont omises : consigne plus courte, moins de jetons (F51).
    if (withNotebook && s.propose.notebook) fields.push('"nouveau_carnet": nom d\'un carnet à créer si aucun ne convient, sinon null');
    if (s.propose.tag) fields.push('"nouveau_tag": nom d\'un tag utile qui n\'existe pas, sinon null');
    if (props.length) fields.push('"proprietes": objet {"P1": valeur} limité aux propriétés du carnet retenu, seulement si l\'information figure dans la note (n\'invente rien)');
    if (cands.length) fields.push('"liees": liste de codes de notes candidates vraiment liées à celle-ci (0 à 3, ex. ["N2"])');
    if (enrich) fields.push(ENRICH_FIELD);
    if (todos) {
      const d = new Date();
      lines.push('\nDate du jour : ' + JOURS[d.getDay()] + ' ' + d.toISOString().slice(0, 10) + '. « Mardi prochain » = le prochain mardi après aujourd\'hui.');
      fields.push(TODOS_FIELD);
      if (people.length) lines.push('\nPersonnes (pour assigner une tâche à quelqu\'un) : ' + people.map((x) => `${x.code} ${x.name}${x.me ? ' (moi, l\'auteur de la note)' : ''}`).join(' · '));
      if (appendCands.length) {
        lines.push('\nListes existantes (si la note ajoute des éléments à l\'une d\'elles) :');
        appendCands.forEach((x, i) => lines.push(`A${i + 1} ${x.title} : ` + x.todos.filter((t) => !t.done).slice(0, 5).map((t) => t.text).join(', ')));
        fields.push(APPEND_FIELD);
      }
    }
    if (clean) fields.push(CLEAN_FIELD);
    if (pending.length) fields.push('"liens": objet {"L1": "une phrase en français (20 mots max) qui dit à quoi correspond ce lien"} pour chaque lien');
    lines.push('\nChamps attendus :\n' + fields.map((f) => '- ' + f).join('\n'));
    return lines.join('\n');
  }

  function parseClassif(text, { withNotebook, props = [], cands = [], owner, people = [], appendCands = [] }) {
    const j = parseJsonLoose(text);
    const nbs = nbsOf(owner);
    const tags = tagsOf(owner);
    const code = (v, prefix, list) => {
      const m = String(v || '').match(new RegExp('^' + prefix + '(\\d+)$', 'i'));
      return m ? (list[Number(m[1]) - 1] || null) : null;
    };
    const nb = withNotebook ? code(j.carnet, 'C', nbs) : null;
    const tagIds = Array.isArray(j.tags) ? [...new Set(j.tags.map((t) => code(t, 'T', tags)).filter(Boolean).map((t) => t.id))] : [];
    const conf = Math.max(0, Math.min(1, Number(j.confiance)));
    const sugg = {};
    const s = db().settings;
    const clean = (v) => (typeof v === 'string' ? v.trim().slice(0, 40) : '');
    if (s.propose.notebook && withNotebook && clean(j.nouveau_carnet) && !nbs.some((c) => c.name.toLowerCase() === clean(j.nouveau_carnet).toLowerCase())) sugg.notebook = clean(j.nouveau_carnet);
    if (s.propose.tag && clean(j.nouveau_tag) && !tags.some((t) => t.name.toLowerCase() === clean(j.nouveau_tag).toLowerCase())) sugg.tag = clean(j.nouveau_tag).replace(/^#/, '');
    const linkDescriptions = {};
    if (j.liens && typeof j.liens === 'object') {
      Object.keys(j.liens).forEach((k) => {
        const m = String(k).match(/^L(\d+)$/i);
        if (m && typeof j.liens[k] === 'string' && j.liens[k].trim()) linkDescriptions[Number(m[1]) - 1] = j.liens[k].trim().slice(0, 240);
      });
    }
    const finalNb = withNotebook ? (nb ? nb.id : null) : null;
    const aiVals = {};
    if (j.proprietes && typeof j.proprietes === 'object') {
      for (const x of props) {
        if (finalNb !== null && x.notebookId !== finalNb) continue;
        const v = propValueFromAi(x.prop, j.proprietes[x.code]);
        if (v !== undefined) aiVals[x.prop.id] = { value: v, notebookId: x.notebookId };
      }
    }
    const related = Array.isArray(j.liees) ? [...new Set(j.liees.map((c) => code(c, 'N', cands)).filter(Boolean).map((x) => x.id))].slice(0, 3) : [];
    return {
      props: aiVals,
      related,
      todos: parseTodos(j.taches, people),
      appendTo: (() => { const m = String(j.ajout_a || '').match(/^A(\d+)$/i); return m && appendCands[Number(m[1]) - 1] ? appendCands[Number(m[1]) - 1].id : null; })(),
      cleanText: typeof j.texte_propre === 'string' && j.texte_propre.trim() ? j.texte_propre.trim().slice(0, 20000) : null,
      enrichment: j.enrichissement && typeof j.enrichissement === 'object' ? j.enrichissement : null,
      linkDescriptions,
      title: String(j.titre || '').trim().slice(0, 120),
      notebookId: nb ? nb.id : null,
      tagIds,
      confidence: Number.isFinite(conf) ? conf : 0.5,
      suggestion: sugg.notebook || sugg.tag ? sugg : null
    };
  }

  const okDate = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) && !isNaN(Date.parse(v)) ? String(v) : null);
  const okTime = (v) => { const m = String(v || '').match(/^(\d{1,2})[:h](\d{2})?$/i); if (!m) return null; const h = Number(m[1]), mi = Number(m[2] || 0); return h < 24 && mi < 60 ? String(h).padStart(2, '0') + ':' + String(mi).padStart(2, '0') : null; };
  function parseTodos(t, people = []) {
    if (!t || typeof t !== 'object') return null;
    const seen = new Set();
    const who = (v) => { const m = String(v || '').match(/^U(\d+)$/i); return m && people[Number(m[1]) - 1] ? people[Number(m[1]) - 1].id : null; };
    const list = (Array.isArray(t) ? t : t.liste || []).map((x) => {
      const o = x && typeof x === 'object' ? x : { texte: x };
      return { text: String(o.texte || o.text || '').trim().replace(/^[-•*\s]+/, '').slice(0, 300), due: okDate(o.echeance), time: okTime(o.heure), who: who(o.pour) };
    }).filter((x) => x.text && !seen.has(x.text.toLowerCase()) && seen.add(x.text.toLowerCase())).slice(0, 30);
    const due = Array.isArray(t) ? null : okDate(t.echeance);
    const time = Array.isArray(t) ? null : okTime(t.heure);
    return list.length ? { list, due, time } : null;
  }

  // En mode automatique, l'enrichissement est demandé dans l'appel de classement
  // (aucun appel en plus) ; jamais lors d'un re-tri, et une seule fois par note.
  // La case « Enrichir cette note » (n.enrich) l'emporte sur le réglage général.
  function wantsAutoEnrich(n, opts) {
    const mode = db().settings.trigger.enrich;
    if (mode === 'off' || opts.noEnrich || n.enrichment || n.type === 'synthesis') return false;
    return n.enrich === true || (n.enrich !== false && mode === 'auto');
  }

  async function classify(n, opts = {}) {
    const withNotebook = !n.notebookChosen && (!n.locked || opts.includeLocked);
    const enrich = wantsAutoEnrich(n, opts);
    const props = aiProps(n, withNotebook), cands = relatedCandidates(n);
    const todos = wantsTodos(n, opts);
    const clean = wantsClean(n, opts);
    const people = todos && db().users.length > 1 ? db().users.map((u, i) => ({ code: 'U' + (i + 1), id: u.id, name: u.name, me: u.id === n.ownerId })) : [];
    const appendCands = todos ? appendCandidates(n) : [];
    const r = await ai.call('classif', 'chat', {
      system: 'Tu classes des notes personnelles en français. Tu ne réponds que par du JSON valide.',
      prompt: classifPrompt(n, { withNotebook, enrich, todos, people, appendCands, clean }),
      maxTokens: enrich ? 3000 : clean ? 2500 : 1500,
      json: true
    }, opts);
    const pending = linksToDescribe(n);
    return { ...parseClassif(r.text, { withNotebook, props, cands, owner: n.ownerId, people, appendCands }), askedTodos: todos, askedClean: clean, provider: r.provider, pendingLinks: pending };
  }

  function applyLinkDescriptions(n, c) {
    (c.pendingLinks || []).forEach((l, i) => {
      if (c.linkDescriptions[i]) { l.description = c.linkDescriptions[i]; l.aiDescription = true; }
    });
  }

  function applyClassif(n, c) {
    applyLinkDescriptions(n, c);
    if (!n.titleManual && c.title) n.title = c.title;
    if (!n.notebookChosen) n.notebookId = c.notebookId;
    n.tagIds = c.tagIds;
    n.confidence = c.confidence;
    n.suggestion = c.suggestion;
    // Propriétés proposées : seulement pour le carnet final, jamais par-dessus une valeur déjà là.
    n.props = n.props || {};
    n.propsAi = n.propsAi || {};
    for (const [pid, x] of Object.entries(c.props || {})) {
      if (x.notebookId === n.notebookId && n.props[pid] === undefined) { n.props[pid] = x.value; n.propsAi[pid] = true; }
    }
    if (c.related && c.related.length) n.related = c.related;
    if (c.askedClean) {
      n.cleanAuto = true;
      // Dictée nettoyée : la transcription d'origine reste disponible (« Restaurer »).
      if (c.cleanText && n.type === 'voice' && !n.transcriptEdited && c.cleanText !== n.transcript) {
        n.transcriptRaw = n.transcriptRaw || n.transcript;
        n.transcript = c.cleanText;
        n.cleanedAi = true;
      }
    }
    if (c.askedTodos) {
      n.todosAuto = true;
      if (c.todos) {
        const target = c.appendTo && store.note(c.appendTo);
        if (target && target.ownerId === n.ownerId && !target.trashedAt && (target.todos || []).length + c.todos.list.length <= 100) appendToList(n, target, c.todos);
        else {
          n.todos = c.todos.list.map((x) => newTodo(n, x, c.todos, false));
          n.todosAi = true;
          if (c.todos.due && !n.due) n.due = c.todos.due;
          if (c.todos.time && !n.dueTime) n.dueTime = c.todos.time;
        }
      }
    }
    n.ai = true;
    n.provider = { ...(n.provider || {}), classif: c.provider };
    n.needsReview = !n.notebookId || c.confidence < 0.4;
  }

  // Une tâche issue de l'IA : date et heure propres seulement si elles diffèrent de celles de la note ;
  // personne désignée : assignée si elle voit déjà la note, sinon simple suggestion (un clic, jamais appliquée seule).
  function newTodo(n, x, meta, standalone) {
    const t = { id: uid(), text: x.text, done: false, due: null, time: null, assignee: null, doneAt: null };
    if (standalone) { t.due = x.due || meta.due || null; t.time = x.time || meta.time || null; }
    else { if (x.due && x.due !== meta.due) t.due = x.due; if (x.time && x.time !== meta.time) t.time = x.time; }
    if (x.who) {
      if (x.who === n.ownerId || access.participants(n).includes(x.who)) t.assignee = x.who;
      else t.suggest = x.who;
    }
    return t;
  }
  // « Ajoute du lait à ma liste de courses » : les éléments rejoignent la liste existante, la note d'origine
  // part à la corbeille (annulable depuis la liste : bandeau « Annuler »).
  function appendToList(n, target, meta) {
    const items = meta.list.map((x) => newTodo(target, x, meta, true));
    items.forEach((t) => { t.fromNote = n.id; });
    target.todos = (target.todos || []).concat(items);
    target.appended = (target.appended || []).concat({ noteId: n.id, ids: items.map((t) => t.id), at: Date.now() });
    target.updatedAt = Date.now();
    n.mergedInto = target.id;
    n.trashedAt = Date.now();
    n.todosAi = true;
  }
  function appendCandidates(n) {
    return relatedCandidates(n).filter((x) => (x.todos || []).some((t) => !t.done) && !x.trashedAt);
  }
  function wantsClean(n, opts) {
    const t = db().settings.trigger || {};
    return n.type === 'voice' && t.clean !== 'off' && !opts.noEnrich && !n.cleanAuto && !n.transcriptEdited && !!String(n.transcript || '').trim();
  }

  // ---------- Plan d'analyse d'une note ----------
  function plan(n, opts) {
    const t = db().settings.trigger;
    const force = !!opts.force;
    const steps = [];
    if (n.type === 'voice' && !n.transcript && n.media.length && (force || t.transcr === 'auto')) steps.push('transcr');
    if (n.type === 'image' && !n.description && n.media.length && t.vision !== 'off') {
      if (opts.describe || t.vision === 'auto' || (force && !String(n.content || '').trim())) steps.push('vision');
    }
    if (force || t.classif === 'auto') steps.push('classif');
    return steps;
  }

  // Lecture des pages liées (sans IA) en arrière-plan, quand le texte a changé.
  function updateLinks(n) {
    if (!linksStale(n)) return Promise.resolve();
    return refreshLinks(n).then(() => { touch(n); store.save(); }, () => {});
  }

  function schedule(n, opts = {}) {
    const steps = plan(n, opts);
    const willHaveText = noteText(n) || steps.includes('transcr') || steps.includes('vision');
    if (!steps.length || (steps.length === 1 && steps[0] === 'classif' && !willHaveText)) {
      n.status = 'pending';
      n.pendingReason = n.type === 'image' && !n.description && !noteText(n) ? 'vision' : 'manual';
      touch(n);
      store.save();
      updateLinks(n);
      return false;
    }
    n.status = 'queued';
    n.pendingReason = null;
    n.error = null;
    n.retryAt = null;
    touch(n);
    store.save();
    queue.push({ id: n.id, opts, steps });
    pump();
    return true;
  }

  // Description d'image : la consigne « Image » du propriétaire (couverture de livre par
  // défaut) passe avant la consigne générale.
  function visionPrompt() {
    const ins = (db().settings.instructions || {}).image;
    return 'Décris cette image en français en 3 à 6 phrases : contenu de la scène, texte visible recopié tel quel, contexte probable. Pas d\'introduction.' +
      (ins ? '\n\nConsigne du propriétaire, prioritaire sur ce qui précède :\n' + ins : '');
  }

  async function runSteps(n, steps, opts) {
    const media = n.media[0];
    await updateLinks(n);
    for (const step of steps) {
      if (step === 'transcr' && !n.transcript) {
        const audio = fs.readFileSync(store.mediaPath(media.file));
        const r = await ai.call('transcr', 'transcribe', { audio, mime: media.mime, filename: media.file, durationSec: media.dur }, opts);
        const local = (db().settings.trigger || {}).clean === 'off' ? r.text : cleanSpeech(r.text);
        if (local !== r.text) n.transcriptRaw = r.text;
        n.transcript = local;
        n.lang = r.lang || 'fr';
        n.provider = { ...(n.provider || {}), transcr: r.provider };
      } else if (step === 'vision' && !n.description) {
        const f = media.aiFile || media.file;
        const image = fs.readFileSync(store.mediaPath(f));
        const r = await ai.call('vision', 'vision', {
          prompt: visionPrompt(),
          image,
          mime: media.aiFile ? 'image/jpeg' : media.mime
        }, opts);
        n.description = r.text.trim();
        n.provider = { ...(n.provider || {}), vision: r.provider };
      } else if (step === 'classif') {
        if (!noteText(n)) continue;
        if (n.locked) { n.needsReview = !n.notebookId; continue; }
        const c = await classify(n, opts);
        applyClassif(n, c);
        if (c.enrichment) n.enrichment = await finalizeEnrichment(c.enrichment, c.provider);
      }
      touch(n);
      store.save();
    }
  }

  async function pump() {
    if (running) return;
    running = true;
    while (queue.length) {
      const job = queue.shift();
      const n = store.note(job.id);
      if (!n || n.trashedAt) continue;
      n.status = 'analyzing';
      touch(n);
      store.save();
      try {
        await runSteps(n, job.steps, job.opts);
        // Sans classement (mode manuel), la note reste « À analyser » même transcrite.
        n.status = job.steps.includes('classif') && noteText(n) ? 'ready' : 'pending';
        if (n.status === 'pending') n.pendingReason = n.type === 'image' && !noteText(n) ? 'vision' : 'manual';
        else n.error = null;
        n.attempts = 0;
      } catch (err) {
        if (err.quota) {
          // Quota du fournisseur : la note attend et repart seule après le délai.
          n.status = 'pending';
          n.pendingReason = 'quota';
          n.error = err.message;
          const wait = err.quota.retryMs;
          n.retryAt = wait && wait <= 26 * 3600e3 ? Date.now() + wait + 2000 : null;
          if (n.retryAt) retryLater(n, job.opts);
        } else if (err.budget || err.config) {
          // Plafond atteint ou IA non configurée : la note attend, sans perte ni relance.
          n.status = 'pending';
          n.pendingReason = err.budget ? 'budget' : 'config';
          n.error = err.message;
        } else {
          n.attempts = (n.attempts || 0) + 1;
          n.error = String(err.message || err).slice(0, 300);
          if (n.attempts < 2) {
            // Une relance automatique, puis statut « erreur » avec bouton de relance.
            n.status = 'queued';
            setTimeout(() => { queue.push(job); pump(); }, 5000);
          } else {
            n.status = 'error';
          }
        }
      }
      touch(n);
      store.save();
    }
    running = false;
  }

  // Enrichissement à la demande : un appel seul, sur le texte de la note.
  async function enrichNote(n, opts = {}) {
    if (!noteText(n)) throw new Error('La note n\'a pas encore de texte à enrichir.');
    const r = await ai.call('enrich', 'chat', {
      system: 'Tu aides à approfondir des notes personnelles. Tu ne réponds que par du JSON valide. Tu n\'inventes ni source ni adresse.',
      prompt: 'Propose un complément pour cette note : explication du sujet, pistes, recherches et sources fiables.' + (ownerContext(n) ? '\n\nÀ propos de ce carnet de notes :\n' + ownerContext(n) : '') + (typeInstructions(n) ? '\n' + typeInstructions(n) : '') + '\n\nNote :\n"""\n' + noteText(n).slice(0, MAX_CLASSIF_CHARS) + '\n"""\n\nRéponds par un objet JSON avec un seul champ :\n- ' + ENRICH_FIELD,
      maxTokens: 3000,
      json: true
    }, opts);
    const j = parseJsonLoose(r.text);
    n.enrichment = await finalizeEnrichment(j.enrichissement !== undefined ? j.enrichissement : j, r.provider);
    n.provider = { ...(n.provider || {}), enrich: r.provider };
    touch(n);
    store.save();
    return n;
  }

  // ---------- Fonctions IA sur les notes (toujours manuelles, un seul appel) ----------
  const TRANSFORMS = {
    todos: { json: true, instr: 'Extrais de cette note la liste des tâches à faire, chacune courte et à l\'infinitif. N\'invente rien. Réponds par un objet JSON {"taches": ["…"]} (liste vide si aucune tâche).' },
    rewrite: { instr: 'Reformule cette note pour qu\'elle soit claire et bien écrite, sans rien ajouter ni retirer d\'information. Réponds par le texte reformulé seul, dans la même langue.' },
    summary: { instr: 'Résume cette note en trois points au plus, sous forme de liste (une ligne par point, commençant par « - »). Réponds par la liste seule.' },
    continue: { instr: 'Continue cette note de façon cohérente, en quelques phrases, sans répéter ce qui est déjà écrit. Réponds par la suite seule, sans recopier la note.' }
  };
  async function transformNote(n, action) {
    const t = TRANSFORMS[action];
    if (!t) throw new Error('Action inconnue.');
    const text = noteText(n).trim();
    if (!text) throw new Error('La note n\'a pas encore de texte.');
    const r = await ai.call('synth', 'chat', {
      system: 'Tu aides à travailler sur des notes personnelles, en français. Tu n\'inventes aucun fait.',
      prompt: t.instr + '\n\nNote :\n"""\n' + text.slice(0, MAX_CLASSIF_CHARS * 2) + '\n"""',
      maxTokens: 1500,
      json: !!t.json
    });
    if (t.json) {
      const j = parseJsonLoose(r.text);
      const list = [...new Set((Array.isArray(j) ? j : j.taches || []).map((x) => String(x).trim().slice(0, 300)).filter(Boolean))].slice(0, 30);
      return { action, kind: 'todos', todos: list, provider: r.provider };
    }
    return { action, kind: 'text', text: String(r.text).trim(), provider: r.provider };
  }

  // Questions sur les notes : sélection locale des notes proches (sans IA), puis un seul appel.
  const STOP = new Set(['les', 'des', 'une', 'que', 'qui', 'quoi', 'dans', 'pour', 'avec', 'sur', 'par', 'est', 'sont', 'mes', 'mon', 'ton', 'aux', 'ces', 'cet', 'cette', 'quel', 'quelle', 'quels', 'quelles', 'avez', 'ete', 'etre', 'avoir', 'fait', 'notes', 'note', 'dois']);
  const plain = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  async function askNotes(question, userId) {
    const terms = [...new Set(plain(question).split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !STOP.has(w)))];
    if (!terms.length) throw new Error('Posez une question plus précise.');
    const scored = db().notes.filter((n) => access.noteRole(userId, n) && !n.trashedAt && n.type !== 'synthesis' && noteText(n)).map((n) => {
      const body = plain(noteText(n)), title = plain(n.title);
      let score = 0;
      for (const w of terms) { if (title.includes(w)) score += 2; if (body.includes(w)) score += 1; }
      return { n, score };
    }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score || b.n.createdAt - a.n.createdAt).slice(0, 8);
    if (!scored.length) throw new Error('Aucune note ne ressemble à cette question : rien n\'a été envoyé à l\'IA.');
    const body = scored.map((x, i) => `[${i + 1}] ${x.n.title}\n${noteText(x.n).slice(0, 1200)}`).join('\n\n');
    const r = await ai.call('synth', 'chat', {
      system: 'Tu réponds à des questions à partir de notes personnelles, en français, sans rien inventer.',
      prompt: 'Réponds à la question uniquement à partir des notes ci-dessous. Si elles ne permettent pas de répondre, dis-le simplement. Après chaque information, cite la note par son numéro entre crochets, par exemple [2].\n\nQuestion : ' + question + '\n\nNotes :\n' + body,
      maxTokens: 1000
    });
    const answer = String(r.text).trim();
    const cited = [...new Set([...answer.matchAll(/\[(\d+)\]/g)].map((m) => Number(m[1])))].filter((i) => i >= 1 && i <= scored.length);
    return { answer, sources: cited.map((i) => ({ id: scored[i - 1].n.id, title: scored[i - 1].n.title })), considered: scored.length, provider: r.provider };
  }

  // Au démarrage, les analyses interrompues reprennent.
  const retryTimers = {};
  function retryLater(n, opts) {
    clearTimeout(retryTimers[n.id]);
    retryTimers[n.id] = setTimeout(() => {
      delete retryTimers[n.id];
      const cur = store.note(n.id);
      if (cur && !cur.trashedAt && cur.status === 'pending' && cur.pendingReason === 'quota') schedule(cur, { ...(opts || {}), force: true });
    }, Math.max(1000, n.retryAt - Date.now()));
    if (retryTimers[n.id].unref) retryTimers[n.id].unref();
  }

  function resume() {
    db().notes.filter((n) => n.status === 'queued' || n.status === 'analyzing').forEach((n) => schedule(n, { force: true }));
    db().notes.filter((n) => n.status === 'pending' && n.pendingReason === 'quota' && n.retryAt).forEach((n) => retryLater(n, {}));
  }

  // ---------- Re-tri ----------
  function retriTargets(scope, userId) {
    return db().notes.filter((n) => n.ownerId === userId && !n.trashedAt && n.status === 'ready' && n.type !== 'synthesis' && noteText(n) && (scope === 'all' || !n.locked));
  }

  function retriEstimate(scope, userId) {
    const list = retriTargets(scope, userId);
    return { count: list.length, calls: list.length, words: list.reduce((a, n) => a + Math.min(words(noteText(n)), 700), 0) };
  }

  function startRetri(scope, userId) {
    const list = retriTargets(scope, userId);
    const op = { id: uid(), ownerId: userId, date: Date.now(), scope, status: 'running', total: list.length, done: 0, items: [], error: null };
    db().retris.unshift(op);
    db().retris = db().retris.slice(0, 20);
    store.save();
    (async () => {
      for (const n of list) {
        if (n.trashedAt) { op.done++; continue; }
        const from = { notebookId: n.notebookId, tagIds: n.tagIds.slice() };
        try {
          const c = await classify(n, { includeLocked: scope === 'all', noEnrich: true });
          applyLinkDescriptions(n, c);
          // Le re-tri ajoute des tags mais n'en retire jamais : un tag posé à la main reste.
          const to = { notebookId: n.notebookChosen ? n.notebookId : c.notebookId, tagIds: [...new Set(from.tagIds.concat(c.tagIds))] };
          const changed = to.notebookId !== from.notebookId || to.tagIds.slice().sort().join() !== from.tagIds.slice().sort().join();
          if (changed) {
            op.items.push({ noteId: n.id, title: n.title, from, to, undone: false });
            n.notebookId = to.notebookId;
            n.tagIds = to.tagIds;
            n.ai = true;
            n.needsReview = !n.notebookId || c.confidence < 0.4;
            n.confidence = c.confidence;
            touch(n);
          }
        } catch (err) {
          if (err.budget || err.quota) { op.status = 'stopped'; op.error = err.message; break; }
          op.error = String(err.message).slice(0, 300);
        }
        op.done++;
        store.save();
      }
      if (op.status === 'running') op.status = 'done';
      store.save();
    })();
    return op;
  }

  function undoRetri(op, noteId) {
    op.items.filter((it) => !it.undone && (!noteId || it.noteId === noteId)).forEach((it) => {
      const n = store.note(it.noteId);
      if (n) {
        n.notebookId = it.from.notebookId;
        n.tagIds = it.from.tagIds.filter((id) => store.tag(id));
        n.needsReview = !n.notebookId;
        touch(n);
      }
      it.undone = true;
    });
    store.save();
  }

  // ---------- Synthèse ----------
  const MODES = {
    short: { label: 'Synthèse courte', ratio: 0.25, instr: 'Rédige une SYNTHÈSE COURTE : une vue d\'ensemble en 2 ou 3 phrases, puis les points clés regroupés par carnet (titres de niveau 2), puis les tags les plus fréquents, puis une partie « À rappeler » avec les notes marquées « à rappeler » ou qui contiennent une action à faire.' },
    full: { label: 'Document complet', ratio: 1, instr: 'Rédige un DOCUMENT COMPLET qui réorganise tout le contenu des notes : un sommaire, une partie par carnet (titres de niveau 2), et dans chaque partie les notes dans l\'ordre chronologique avec leur titre (niveau 3), leur type, leur date et leurs tags, puis leur contenu. Termine par un index des tags. Ne supprime aucune information.' },
    prose: { label: 'Texte rédigé', ratio: 0.5, instr: 'Rédige un TEXTE SUIVI et structuré : une introduction, une partie par carnet (titres de niveau 2) en phrases enchaînées, et une conclusion qui reprend les points à rappeler.' }
  };

  function synthHash(ids, mode) {
    const notes = ids.map((id) => store.note(id)).filter(Boolean);
    const sig = mode + '|' + notes.map((n) => n.id + ':' + n.updatedAt).sort().join(',');
    return crypto.createHash('sha256').update(sig).digest('hex').slice(0, 24);
  }

  function synthNotes(ids, userId) {
    return ids.map((id) => store.note(id)).filter((n) => n && access.noteRole(userId, n) && !n.trashedAt && n.status === 'ready' && n.type !== 'synthesis');
  }

  function synthEstimate(ids, mode, userId) {
    const notes = synthNotes(ids, userId);
    const w = notes.reduce((a, n) => a + words(n.title) + words(noteText(n)), 0);
    const hash = synthHash(notes.map((n) => n.id), mode);
    const dup = db().syntheses.find((x) => x.ownerId === userId && x.hash === hash);
    return { count: notes.length, excluded: ids.length - notes.length, words: w, produced: Math.round(w * MODES[mode].ratio), calls: 1, provider: db().settings.providers.synth, duplicateId: dup ? dup.id : null };
  }

  async function synthesize(ids, mode, label, userId) {
    const s = db().settings;
    const notes = synthNotes(ids, userId).sort((a, b) => a.createdAt - b.createdAt);
    if (!notes.length) throw new Error('Aucune note analysée à résumer.');
    const est = synthEstimate(ids, mode, userId);
    if (notes.length > s.synthMaxNotes || est.words > s.synthMaxWords) {
      throw new Error(`Trop de contenu pour une synthèse (${notes.length} notes, ${est.words} mots ; limite ${s.synthMaxNotes} notes et ${s.synthMaxWords} mots). Resserrez les filtres ou faites une synthèse par carnet.`);
    }
    const fmt = (ts) => new Date(ts).toLocaleDateString('fr-BE', { day: 'numeric', month: 'long', year: 'numeric' });
    const body = notes.map((n, i) => {
      const nb = store.notebook(n.notebookId);
      const tags = n.tagIds.map((id) => store.tag(id)).filter(Boolean).map((t) => '#' + t.name).join(' ');
      return `[${i + 1}] ${n.title}\nCarnet : ${nb ? nb.name : 'à vérifier'} · ${TYPE_LABEL[n.type]} · ${fmt(n.createdAt)}${tags ? ' · ' + tags : ''}\n${noteText(n)}`;
    }).join('\n\n');
    const m = MODES[mode];
    const prompt = `${m.instr}\n\nRègles : écris en français, en Markdown simple (## et ### pour les titres, « - » pour les listes, **gras** permis). Après chaque point, cite la ou les notes d'origine par leur numéro entre crochets, par exemple [3] ou [2][5]. N'invente rien qui ne figure pas dans les notes.\n\nNotes :\n\n${body}`;
    const maxTokens = Math.min(32000, Math.max(1500, Math.round(est.words * m.ratio * 2.2) + 800));
    const r = await ai.call('synth', 'chat', { system: 'Tu rédiges des synthèses fidèles de notes personnelles.', prompt, maxTokens, long: true });

    const nbNames = [...new Set(notes.map((n) => (store.notebook(n.notebookId) || { name: 'À vérifier' }).name))];
    const tc = {};
    notes.forEach((n) => n.tagIds.forEach((id) => { const t = store.tag(id); if (t) tc[t.name] = (tc[t.name] || 0) + 1; }));
    const topTags = Object.keys(tc).sort((a, b) => tc[b] - tc[a]).slice(0, 6);
    const entry = {
      id: uid(),
      ownerId: userId,
      date: Date.now(),
      mode,
      title: `${m.label} · ${nbNames.slice(0, 2).join(', ')}${nbNames.length > 2 ? ` et ${nbNames.length - 2} autre${nbNames.length > 3 ? 's' : ''}` : ''}`,
      notebooks: nbNames,
      tags: topTags,
      label: String(label || '').slice(0, 300),
      count: notes.length,
      noteIds: notes.map((n) => n.id),
      hash: synthHash(notes.map((n) => n.id), mode),
      text: r.text.trim(),
      provider: r.provider,
      pinned: false
    };
    db().syntheses.unshift(entry);
    purgeHistory(userId);
    store.save();
    return entry;
  }

  // Garde les N dernières synthèses ; les épinglées échappent à la purge (F61).
  function purgeHistory(userId) {
    const max = db().settings.historyMax || 30;
    let kept = 0;
    db().syntheses = db().syntheses.filter((x) => x.ownerId !== userId || x.pinned || ++kept <= max);
  }

  return { schedule, updateLinks, enrichNote, transformNote, askNotes, resume, retriEstimate, startRetri, undoRetri, synthEstimate, synthesize, purgeHistory, noteText, MODES, TYPE_LABEL };
};
