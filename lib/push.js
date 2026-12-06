// Notifications à la date d'une note ou d'une tâche (Web Push, appli fermée comprise).
// Une seule notification par jour et par personne, à l'heure choisie : un résumé des tâches
// à faire ce jour-là et des notes dont la date limite tombe ce jour-là. Aucun appel IA.
// `web-push` est chargé à la demande : s'il manque (npm install pas relancé), seules les
// notifications sont indisponibles, l'application démarre normalement.
let webpushLib = null;
const webpush = () => webpushLib || (webpushLib = require('web-push'));
const createAccess = require('./access');

const TZ = 'Europe/Brussels';
const MAX_DEVICES = 8;

// Date (AAAA-MM-JJ) et heure en Belgique, pour comparer aux échéances.
function brussels(t) {
  const o = {};
  new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date(t || Date.now())).forEach((x) => { o[x.type] = x.value; });
  return { date: `${o.year}-${o.month}-${o.day}`, hour: Number(o.hour) };
}

// `sender` est remplaçable (tests) ; par défaut, l'envoi réel via web-push.
module.exports = function createPush(store, { sender } = {}) {
  const db = () => store.db;
  const access = createAccess(store);

  // Clés VAPID : créées une fois, gardées dans la base (la clé privée ne quitte jamais le serveur).
  function keys() {
    if (!db().push || !db().push.publicKey) {
      db().push = webpush().generateVAPIDKeys();
      store.save();
    }
    return db().push;
  }
  const send = sender || ((sub, payload) => {
    const k = keys();
    return webpush().sendNotification(sub, payload, {
      vapidDetails: { subject: 'mailto:notifications@mainotes.invalid', publicKey: k.publicKey, privateKey: k.privateKey },
      TTL: 6 * 3600
    });
  });

  const settingsOf = (u) => {
    const n = u.notify || {};
    return { enabled: n.enabled !== false, hour: Number.isInteger(n.hour) && n.hour >= 0 && n.hour <= 23 ? n.hour : 8, lead: [0, 15, 30, 60, 120].includes(n.lead) ? n.lead : 60 };
  };

  // Ce qui est dû ce jour-là pour une personne : ses tâches (assignées à elle, ou non
  // assignées sur une note qu'elle voit) et les notes dont la date limite est ce jour-là.
  function dueFor(userId, date) {
    const tasks = [], notes = [];
    for (const n of access.visibleNotes(userId)) {
      if (n.trashedAt || n.type === 'synthesis') continue;
      for (const t of n.todos || []) {
        const due = t.due || n.due;
        if (t.done || due !== date || t.time || n.dueTime) continue; // avec une heure : rappel à part

        if (t.assignee ? t.assignee === userId : true) tasks.push({ text: t.text, note: n.title });
      }
      const open = (n.todos || []).some((t) => !t.done);
      // Une note dont la date vient de ses tâches ne double pas la liste des tâches.
      if (n.due === date && !n.dueTime && (!(n.todos || []).length || !open)) notes.push(n.title);
    }
    return { tasks, notes };
  }

  function payloadFor(date, due) {
    const parts = [];
    if (due.tasks.length) parts.push(`${due.tasks.length} tâche${due.tasks.length > 1 ? 's' : ''} : ` + due.tasks.slice(0, 3).map((t) => t.text).join(', ') + (due.tasks.length > 3 ? '…' : ''));
    if (due.notes.length) parts.push(`${due.notes.length > 1 ? 'Notes' : 'Note'} : ` + due.notes.slice(0, 2).join(', ') + (due.notes.length > 2 ? '…' : ''));
    return JSON.stringify({ title: 'mAInotes · à faire aujourd\'hui', body: parts.join(' — '), tag: 'due-' + date, tasks: due.tasks.length > 0 });
  }

  // Envoie le résumé du jour aux personnes concernées, une fois par jour, à partir de leur heure.
  async function runDue(now) {
    const { date, hour } = brussels(now);
    let sent = 0;
    for (const u of db().users.slice()) {
      const s = settingsOf(u);
      if (!s.enabled || !(u.pushSubs || []).length || hour < s.hour || u.lastDigest === date) continue;
      const due = dueFor(u.id, date);
      u.lastDigest = date;
      store.save();
      if (!due.tasks.length && !due.notes.length) continue;
      const payload = payloadFor(date, due);
      for (const sub of (u.pushSubs || []).slice()) {
        try {
          await send(sub, payload);
          sent++;
        } catch (err) {
          // Abonnement expiré ou révoqué par le navigateur : on l'oublie.
          if (err && (err.statusCode === 404 || err.statusCode === 410)) { u.pushSubs = u.pushSubs.filter((x) => x.endpoint !== sub.endpoint); store.save(); }
        }
      }
    }
    return sent;
  }

  // Heure belge (AAAA-MM-JJ + HH:MM) vers un instant UTC (ms), horaire d'été compris.
  function brusselsToMs(date, time) {
    const [y, m, d] = date.split('-').map(Number), [h, mi] = time.split(':').map(Number);
    const off = (t) => { const o = {}; new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(t)).forEach((x) => { o[x.type] = x.value; }); return Date.UTC(o.year, o.month - 1, o.day, o.hour, o.minute, o.second) - t; };
    const guess = Date.UTC(y, m - 1, d, h, mi);
    return guess - off(guess - off(guess));
  }

  // Rappels à l'heure : une notification par note et par heure, `lead` minutes avant (60 par défaut), une seule fois.
  async function runReminders(now) {
    const t0 = now || Date.now();
    const { date } = brussels(t0);
    let sent = 0;
    for (const u of db().users.slice()) {
      const s = settingsOf(u);
      if (!s.enabled || !(u.pushSubs || []).length) continue;
      u.sentRem = Object.fromEntries(Object.entries(u.sentRem || {}).filter(([, d]) => d >= date));
      const groups = new Map();
      for (const n of access.visibleNotes(u.id)) {
        if (n.trashedAt || n.type === 'synthesis') continue;
        const open = (n.todos || []).filter((t) => !t.done);
        for (const t of open) {
          const due = t.due || n.due, time = t.time || n.dueTime;
          if (!time || due !== date || (t.assignee && t.assignee !== u.id)) continue;
          const k = n.id + '|' + date + '|' + time;
          if (!groups.has(k)) groups.set(k, { note: n, time, texts: [] });
          groups.get(k).texts.push(t.text);
        }
        if (n.due === date && n.dueTime && !open.length) {
          const k = n.id + '|' + date + '|' + n.dueTime;
          if (!groups.has(k)) groups.set(k, { note: n, time: n.dueTime, texts: [] });
        }
      }
      for (const [k, g] of groups) {
        const dueMs = brusselsToMs(date, g.time);
        if (u.sentRem[k] || t0 < dueMs - s.lead * 60000 || t0 > dueMs + 3600e3) continue;
        u.sentRem[k] = date;
        store.save();
        const payload = JSON.stringify({ title: `À ${g.time.replace(':', ' h ')} · ${g.note.title}`.replace(' h 00', ' h'), body: g.texts.length ? g.texts.slice(0, 4).join(', ') + (g.texts.length > 4 ? '…' : '') : 'Échéance de la note', tag: 'rem-' + k, tasks: true });
        for (const sub of (u.pushSubs || []).slice()) {
          try { await send(sub, payload); sent++; } catch (err) {
            if (err && (err.statusCode === 404 || err.statusCode === 410)) { u.pushSubs = u.pushSubs.filter((x) => x.endpoint !== sub.endpoint); store.save(); }
          }
        }
      }
    }
    return sent;
  }

  function subscribe(u, sub, device) {
    if (!sub || typeof sub.endpoint !== 'string' || !/^https:\/\//.test(sub.endpoint) || !sub.keys || !sub.keys.p256dh || !sub.keys.auth) return false;
    u.pushSubs = (u.pushSubs || []).filter((x) => x.endpoint !== sub.endpoint);
    u.pushSubs.push({ endpoint: sub.endpoint, keys: { p256dh: String(sub.keys.p256dh), auth: String(sub.keys.auth) }, device: String(device || '').slice(0, 60), createdAt: Date.now() });
    u.pushSubs = u.pushSubs.slice(-MAX_DEVICES);
    store.save();
    return true;
  }
  function unsubscribe(u, endpoint) {
    u.pushSubs = (u.pushSubs || []).filter((x) => x.endpoint !== endpoint);
    store.save();
  }
  async function test(u) {
    let ok = 0;
    for (const sub of (u.pushSubs || []).slice()) {
      try { await send(sub, JSON.stringify({ title: 'mAInotes', body: 'Les notifications fonctionnent sur cet appareil.', tag: 'test' })); ok++; } catch (err) {
        if (err && (err.statusCode === 404 || err.statusCode === 410)) u.pushSubs = u.pushSubs.filter((x) => x.endpoint !== sub.endpoint);
      }
    }
    store.save();
    return ok;
  }

  // Une note partagée a été modifiée : les autres personnes sont prévenues, au plus une fois par 10 minutes et par note.
  const lastChange = new Map();
  async function notifyChange(n, byId, now = Date.now()) {
    const by = db().users.find((u) => u.id === byId);
    let sent = 0;
    for (const id of access.participants(n)) {
      if (id === byId) continue;
      const u = db().users.find((x) => x.id === id);
      if (!u || !(u.pushSubs || []).length || !settingsOf(u).enabled) continue;
      const k = n.id + ':' + id;
      if (now - (lastChange.get(k) || 0) < 10 * 60 * 1000) continue;
      lastChange.set(k, now);
      const payload = JSON.stringify({ title: `${(by && (by.name || by.login)) || 'Quelqu\'un'} a modifié une note`, body: n.title || 'Note sans titre', tag: 'chg-' + n.id });
      for (const sub of (u.pushSubs || []).slice()) {
        try { await send(sub, payload); sent++; } catch (err) {
          if (err && (err.statusCode === 404 || err.statusCode === 410)) u.pushSubs = u.pushSubs.filter((x) => x.endpoint !== sub.endpoint);
        }
      }
    }
    store.save();
    return sent;
  }

  let timer = null;
  function start() {
    if (timer) return;
    timer = setInterval(() => Promise.all([runDue(), runReminders()]).catch((e) => console.error('mAInotes notifications :', e.message)), 60 * 1000);
    if (timer.unref) timer.unref();
  }
  return { keys, settingsOf, runDue, runReminders, brusselsToMs, dueFor, subscribe, unsubscribe, test, start, brussels, notifyChange };
};
