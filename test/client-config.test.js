const test = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'beauty-cc-'));
process.env.DB_PATH = path.join(TMP_DIR, 'data.db');
const CLIENT = {
  business: { name: 'Barber Test', tagline: 'барбершоп', phone: '+7 900 000-00-00', address: 'ул. Тестовая, 1', accent: '#d4a373' },
  services: [{ name: 'Мужская стрижка', price: 1500, duration_min: 60, description: 'тест' }],
  schedule: [
    { open: '10:00', close: '20:00', closed: true },
    { open: '10:00', close: '20:00', closed: false },
    { open: '10:00', close: '20:00', closed: false },
    { open: '10:00', close: '20:00', closed: false },
    { open: '10:00', close: '20:00', closed: false },
    { open: '10:00', close: '20:00', closed: false },
    { open: '10:00', close: '18:00', closed: false }
  ]
};
process.env.CLIENT_CONFIG = JSON.stringify(CLIENT);
const { app, db, PASSWORD_FILE } = require('../server/index.js');

let server;
let base;

async function req(url) {
  const resp = await fetch(base + url);
  return { status: resp.status, data: await resp.json().catch(() => ({})) };
}

test.before(async () => {
  await new Promise((resolve) => { server = app.listen(0, resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(() => {
  server.close();
  db.close();
  fs.rmSync(TMP_DIR, { recursive: true, force: true });
});

test('CLIENT_CONFIG засеивает витрину, услуги и график', async () => {
  const { status, data } = await req('/api/public/config');
  assert.equal(status, 200);
  assert.equal(data.business.name, 'Barber Test');
  assert.equal(data.business.accent, '#d4a373');
  assert.equal(data.services.length, 1);
  assert.equal(data.services[0].name, 'Мужская стрижка');
  assert.equal(data.services[0].price, 1500);
  assert.equal(data.schedule[0].closed, true);
});

test('график из CLIENT_CONFIG учитывается в слотах', async () => {
  const config = (await req('/api/public/config')).data;
  const serviceId = config.services[0].id;
  const now = new Date();
  let monday = null;
  let openDay = null;
  for (let i = 1; i <= 7; i++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    if (d.getDay() === 1 && !monday) monday = iso;
    if (d.getDay() !== 1 && !openDay) openDay = iso;
  }
  const closed = (await req(`/api/public/availability?date=${monday}&service_id=${serviceId}`)).data;
  assert.deepEqual(closed.slots, [], 'понедельник — выходной');
  const open = (await req(`/api/public/availability?date=${openDay}&service_id=${serviceId}`)).data;
  assert.ok(open.slots.length > 0, 'в открытый день есть слоты');
});