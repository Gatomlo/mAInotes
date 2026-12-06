// Historique des versions d'une note et épinglage (propre à chaque personne).
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mainotes-ver-'));
process.env.MAINOTES_DATA_DIR = dataDir;
delete process.env.MAINOTES_SETUP_TOKEN;
const app = require('../server');

test('versions et épinglage', async () => {
  const srv = http.createServer(app);
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}/api`;
  let cookie = '';
  const call = async (method, url, body) => {
    const r = await fetch(base + url, { method, headers: { 'content-type': 'application/json', 'X-Mainotes': '1', cookie }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    return { status: r.status, json: await r.json().catch(() => ({})) };
  };
  try {
    assert.equal((await call('POST', '/auth/setup', { name: 'A', login: 'alice', password: 'motdepasse-solide' })).status, 200);
    const n = (await call('POST', '/notes', { type: 'text', content: 'Version 1', title: 'Titre 1' })).json.note;
    assert.equal((await call('GET', `/notes/${n.id}/versions`)).json.versions.length, 0);
    await call('PATCH', `/notes/${n.id}`, { content: 'Version 2' });
    await call('PATCH', `/notes/${n.id}`, { content: 'Version 3' }); // même série : pas de nouvelle version
    const vs = (await call('GET', `/notes/${n.id}/versions`)).json.versions;
    assert.equal(vs.length, 1);
    assert.equal(vs[0].content, 'Version 1');
    const back = await call('POST', `/notes/${n.id}/versions/${vs[0].at}/restore`, {});
    assert.equal(back.json.note.content, 'Version 1');
    assert.equal((await call('GET', `/notes/${n.id}/versions`)).json.versions.length, 2, 'l\'état restauré est gardé');
    assert.equal((await call('POST', `/notes/${n.id}/versions/1/restore`, {})).status, 404);
    const pin = await call('POST', `/notes/${n.id}/pin`, { pinned: true });
    assert.equal(pin.json.note.pins.length, 1);
    assert.equal((await call('POST', `/notes/${n.id}/pin`, { pinned: false })).json.note.pins.length, 0);
  } finally { srv.close(); fs.rmSync(dataDir, { recursive: true, force: true }); setImmediate(() => process.exit(0)); }
});
