const test = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'beauty-test-'));
process.env.DB_PATH = path.join(TMP_DIR, 'data.db');
process.env.TELEGRAM_BOT_TOKEN = 'test-token';
process.env.TELEGRAM_CHAT_ID = '1';
process.env.TELEGRAM_API_BASE = 'http://127.0.0.1:9';
const { app, db, PASSWORD_FILE } = require('../server/index.js');

let server;
let base;
let token;

async function req(method, url, body, tok) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (tok) headers.Authorization = `Bearer ${tok}`;
  const resp = await fetch(base + url, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  return { status: resp.status, data: await resp.json().catch(() => ({})) };
}

function nextOpenDate(schedule) {
  const now = new Date();
  for (let i = 1; i <= 7; i++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
    const wd = (d.getDay() + 6) % 7;
    if (!schedule[wd].closed) {
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }
  }
  throw new Error('Нет открытых дней в ближайшую неделю');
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

test('публичный конфиг: услуги и график', async () => {
  const { status, data } = await req('GET', '/api/public/config');
  assert.equal(status, 200);
  assert.ok(data.business.name);
  assert.ok(data.services.length >= 5);
  assert.equal(data.schedule.length, 7);
});

test('запись: слоты, создание, защита от двойной брони', async () => {
  const config = (await req('GET', '/api/public/config')).data;
  const date = nextOpenDate(config.schedule);
  const serviceId = config.services[0].id;

  const avail = (await req('GET', `/api/public/availability?date=${date}&service_id=${serviceId}`)).data;
  assert.ok(avail.slots.length > 0, 'должны быть свободные слоты');
  const slot = avail.slots[0];

  const created = await req('POST', '/api/public/bookings', {
    service_id: serviceId, date, time: slot, client_name: 'Тест', phone: '+7 900 123-45-67', comment: 'проверка'
  });
  assert.equal(created.status, 201);
  assert.ok(created.data.id);

  const after = (await req('GET', `/api/public/availability?date=${date}&service_id=${serviceId}`)).data;
  assert.ok(!after.slots.includes(slot), 'занятый слот должен исчезнуть');

  const dup = await req('POST', '/api/public/bookings', {
    service_id: serviceId, date, time: slot, client_name: 'Дубль', phone: '+7 900 000-00-00'
  });
  assert.equal(dup.status, 409);

  const bad = await req('POST', '/api/public/bookings', { service_id: serviceId, date, time: slot, client_name: '', phone: '' });
  assert.equal(bad.status, 400);
});

test('админ: вход и список заявок', async () => {
  const wrong = await req('POST', '/api/admin/login', { password: 'не-тот-пароль' });
  assert.equal(wrong.status, 401);

  const password = fs.readFileSync(PASSWORD_FILE, 'utf8').trim();
  const ok = await req('POST', '/api/admin/login', { password });
  assert.equal(ok.status, 200);
  token = ok.data.token;
  assert.ok(token);

  const noAuth = await req('GET', '/api/admin/bookings');
  assert.equal(noAuth.status, 401);

  const list = await req('GET', '/api/admin/bookings', undefined, token);
  assert.equal(list.status, 200);
  assert.ok(list.data.some((b) => b.client_name === 'Тест'));
});

test('отмена заявки освобождает слот', async () => {
  const list = (await req('GET', '/api/admin/bookings', undefined, token)).data;
  const booking = list.find((b) => b.client_name === 'Тест');
  const patch = await req('PATCH', `/api/admin/bookings/${booking.id}`, { status: 'cancelled' }, token);
  assert.equal(patch.status, 200);

  const avail = (await req('GET', `/api/public/availability?date=${booking.date}&service_id=${booking.service_id}`)).data;
  assert.ok(avail.slots.includes(booking.time), 'после отмены слот снова свободен');
});

test('админ: CRUD услуг и валидация', async () => {
  const created = await req('POST', '/api/admin/services', { name: 'Тест-услуга', price: 500, duration_min: 30 }, token);
  assert.equal(created.status, 201);
  const id = created.data.id;

  const bad = await req('POST', '/api/admin/services', { name: 'Плохая', price: 100, duration_min: 20 }, token);
  assert.equal(bad.status, 400);

  const patched = await req('PATCH', `/api/admin/services/${id}`, { price: 700, active: false }, token);
  assert.equal(patched.status, 200);
  const list = (await req('GET', '/api/admin/services', undefined, token)).data;
  const svc = list.find((s) => s.id === id);
  assert.equal(svc.price, 700);
  assert.equal(svc.active, 0);

  const publicCfg = (await req('GET', '/api/public/config')).data;
  assert.ok(!publicCfg.services.some((s) => s.id === id), 'скрытая услуга не видна клиентам');

  const del = await req('DELETE', `/api/admin/services/${id}`, undefined, token);
  assert.equal(del.status, 200);
});

test('админ: настройки витрины', async () => {
  const put = await req('PUT', '/api/admin/settings', { business: { name: 'Новое название' } }, token);
  assert.equal(put.status, 200);
  const cfg = (await req('GET', '/api/public/config')).data;
  assert.equal(cfg.business.name, 'Новое название');
});