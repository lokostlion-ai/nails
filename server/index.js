const express = require('express');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const PORT = Number(process.env.PORT || 3000);
const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'data.db');
const PASSWORD_FILE = path.join(path.dirname(DB_PATH), 'ADMIN_PASSWORD.txt');

const db = new DatabaseSync(DB_PATH);
db.exec(`
  CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS services (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    price INTEGER NOT NULL,
    duration_min INTEGER NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    active INTEGER NOT NULL DEFAULT 1,
    sort INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS bookings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    service_id INTEGER NOT NULL,
    service_name TEXT NOT NULL,
    price INTEGER NOT NULL,
    duration_min INTEGER NOT NULL,
    date TEXT NOT NULL,
    time TEXT NOT NULL,
    client_name TEXT NOT NULL,
    phone TEXT NOT NULL,
    comment TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'new',
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, created_at TEXT NOT NULL);
`);

function getSetting(key, fallback) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? JSON.parse(row.value) : fallback;
}
function setSetting(key, value) {
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(key, JSON.stringify(value));
}

const DEFAULT_BUSINESS = {
  name: 'Студия «Нежность»',
  tagline: 'Маникюр и педикюр · мастер Анна',
  phone: '+7 900 000-00-00',
  address: 'ул. Примерная, 10',
  accent: '#d4a0aa'
};
const DEFAULT_SCHEDULE = [
  { open: '10:00', close: '20:00', closed: false },
  { open: '10:00', close: '20:00', closed: false },
  { open: '10:00', close: '20:00', closed: false },
  { open: '10:00', close: '20:00', closed: false },
  { open: '10:00', close: '20:00', closed: false },
  { open: '10:00', close: '18:00', closed: false },
  { open: '10:00', close: '18:00', closed: true }
];

const DEFAULT_SERVICES = [
  { name: 'Маникюр без покрытия', price: 1200, duration_min: 60, description: 'Аппаратный маникюр, придание формы' },
  { name: 'Маникюр + гель-лак', price: 2200, duration_min: 120, description: 'Маникюр с покрытием гель-лаком' },
  { name: 'Педикюр', price: 2500, duration_min: 90, description: 'Аппаратный педикюр' },
  { name: 'Снятие покрытия', price: 400, duration_min: 30, description: 'Снятие гель-лака без последующего покрытия' },
  { name: 'Дизайн ногтей', price: 300, duration_min: 20, description: 'Дизайн на 1–2 ногтях' }
];

let clientConfig = null;
if (process.env.CLIENT_CONFIG) {
  try {
    clientConfig = JSON.parse(process.env.CLIENT_CONFIG);
  } catch {
    console.error('CLIENT_CONFIG: неверный JSON, используются демо-данные');
  }
}
const configSchedule = Array.isArray(clientConfig?.schedule) && clientConfig.schedule.length === 7
  ? clientConfig.schedule : null;
const configServices = Array.isArray(clientConfig?.services) && clientConfig.services.length > 0
  ? clientConfig.services : null;

if (!getSetting('business', null)) setSetting('business', clientConfig?.business || DEFAULT_BUSINESS);
if (!getSetting('schedule', null)) setSetting('schedule', configSchedule || DEFAULT_SCHEDULE);

const serviceCount = db.prepare('SELECT COUNT(*) AS n FROM services').get().n;
if (serviceCount === 0) {
  const seed = db.prepare('INSERT INTO services (name, price, duration_min, description, sort) VALUES (?, ?, ?, ?, ?)');
  (configServices || DEFAULT_SERVICES).forEach((s, i) => {
    seed.run(s.name, s.price, s.duration_min, s.description || '', i + 1);
  });
}

function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 32).toString('hex');
}
if (!getSetting('admin_password', null)) {
  const password = crypto.randomBytes(4).toString('hex');
  const salt = crypto.randomBytes(8).toString('hex');
  setSetting('admin_password', { salt, hash: hashPassword(password, salt) });
  fs.writeFileSync(PASSWORD_FILE, password + '\n', 'utf8');
  console.log(`Пароль кабинета мастера сгенерирован и сохранён в ${PASSWORD_FILE}`);
}
if (process.env.ADMIN_PASSWORD) {
  const salt = crypto.randomBytes(8).toString('hex');
  setSetting('admin_password', { salt, hash: hashPassword(process.env.ADMIN_PASSWORD, salt) });
}

const toMin = (s) => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
const toHHMM = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];

function slotsFor(dateStr, serviceId) {
  const svc = db.prepare('SELECT * FROM services WHERE id = ? AND active = 1').get(serviceId);
  if (!svc) return [];
  const day = new Date(dateStr + 'T00:00:00');
  if (Number.isNaN(day.getTime())) return [];
  const schedule = getSetting('schedule', DEFAULT_SCHEDULE);
  const wd = (day.getDay() + 6) % 7;
  const hours = schedule[wd];
  if (!hours || hours.closed) return [];
  const open = toMin(hours.open);
  const close = toMin(hours.close);
  const booked = db.prepare("SELECT time, duration_min FROM bookings WHERE date = ? AND status != 'cancelled'")
    .all(dateStr)
    .map((b) => [toMin(b.time), toMin(b.time) + b.duration_min]);
  const now = new Date();
  const isToday = dateStr === `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const out = [];
  for (let t = open; t + svc.duration_min <= close; t += 30) {
    if (isToday && t <= nowMin) continue;
    const end = t + svc.duration_min;
    if (!booked.some(([bs, be]) => t < be && bs < end)) out.push(toHHMM(t));
  }
  return out;
}

const app = express();
app.use(express.json());

app.get('/api/public/config', (req, res) => {
  const business = getSetting('business', DEFAULT_BUSINESS);
  const services = db.prepare('SELECT id, name, price, duration_min, description FROM services WHERE active = 1 ORDER BY sort, id').all();
  const schedule = getSetting('schedule', DEFAULT_SCHEDULE).map((h, i) => ({ weekday: WEEKDAYS[i], ...h }));
  res.json({ business, services, schedule });
});

app.get('/api/public/availability', (req, res) => {
  const { date, service_id } = req.query;
  if (!date || !service_id) return res.status(400).json({ error: 'Нужны date и service_id' });
  res.json({ date, slots: slotsFor(String(date), Number(service_id)) });
});

function notifyTelegram(booking) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chatId) return;
  const base = process.env.TELEGRAM_API_BASE || 'https://api.telegram.org';
  const adminUrl = process.env.RENDER_EXTERNAL_URL ? `${process.env.RENDER_EXTERNAL_URL}/admin` : '';
  const lines = [
    '🔔 Новая заявка!',
    `Услуга: ${booking.service_name} (${booking.price} ₽)`,
    `Когда: ${booking.date.split('-').reverse().join('.')} в ${booking.time}`,
    `Клиент: ${booking.client_name}`,
    `Телефон: ${booking.phone}`
  ];
  if (booking.comment) lines.push(`Комментарий: ${booking.comment}`);
  if (adminUrl) lines.push(`Кабинет: ${adminUrl}`);
  fetch(`${base}/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text: lines.join('\n') }),
    signal: AbortSignal.timeout(8000)
  }).catch((e) => console.error('Telegram уведомление не отправлено:', e.message));
}

app.post('/api/public/bookings', (req, res) => {
  const { service_id, date, time, client_name, phone, comment } = req.body || {};
  if (!client_name || !String(client_name).trim()) return res.status(400).json({ error: 'Укажите имя' });
  if (!phone || !String(phone).trim()) return res.status(400).json({ error: 'Укажите телефон' });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date))) return res.status(400).json({ error: 'Неверная дата' });
  const svc = db.prepare('SELECT * FROM services WHERE id = ? AND active = 1').get(Number(service_id));
  if (!svc) return res.status(400).json({ error: 'Услуга не найдена' });
  if (!slotsFor(String(date), svc.id).includes(String(time))) {
    return res.status(409).json({ error: 'Это время уже занято, выберите другое' });
  }
  const info = db.prepare(`INSERT INTO bookings
    (service_id, service_name, price, duration_min, date, time, client_name, phone, comment, status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', ?)`)
    .run(svc.id, svc.name, svc.price, svc.duration_min, String(date), String(time),
      String(client_name).trim(), String(phone).trim(), String(comment || '').trim(), new Date().toISOString());
  const booking = {
    service_name: svc.name, price: svc.price, date: String(date), time: String(time),
    client_name: String(client_name).trim(), phone: String(phone).trim(), comment: String(comment || '').trim()
  };
  notifyTelegram(booking);
  res.status(201).json({ id: Number(info.lastInsertRowid), service_name: svc.name, date, time, price: svc.price });
});

app.post('/api/admin/login', (req, res) => {
  const { password } = req.body || {};
  const stored = getSetting('admin_password', null);
  if (!stored || !password) return res.status(401).json({ error: 'Неверный пароль' });
  const candidate = Buffer.from(hashPassword(String(password), stored.salt), 'hex');
  const expected = Buffer.from(stored.hash, 'hex');
  if (candidate.length !== expected.length || !crypto.timingSafeEqual(candidate, expected)) {
    return res.status(401).json({ error: 'Неверный пароль' });
  }
  const token = crypto.randomBytes(24).toString('hex');
  db.prepare('INSERT INTO sessions (token, created_at) VALUES (?, ?)').run(token, new Date().toISOString());
  res.json({ token });
});

function adminAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  const session = token && db.prepare('SELECT token FROM sessions WHERE token = ?').get(token);
  if (!session) return res.status(401).json({ error: 'Требуется вход' });
  next();
}

app.get('/api/admin/bookings', adminAuth, (req, res) => {
  const rows = db.prepare('SELECT * FROM bookings ORDER BY date, time').all();
  res.json(rows);
});

app.patch('/api/admin/bookings/:id', adminAuth, (req, res) => {
  const allowed = ['new', 'confirmed', 'done', 'cancelled'];
  const { status } = req.body || {};
  if (!allowed.includes(status)) return res.status(400).json({ error: 'Неверный статус' });
  const info = db.prepare('UPDATE bookings SET status = ? WHERE id = ?').run(status, Number(req.params.id));
  if (info.changes === 0) return res.status(404).json({ error: 'Заявка не найдена' });
  res.json({ ok: true });
});

app.get('/api/admin/services', adminAuth, (req, res) => {
  res.json(db.prepare('SELECT * FROM services ORDER BY sort, id').all());
});

app.post('/api/admin/services', adminAuth, (req, res) => {
  const { name, price, duration_min, description } = req.body || {};
  if (!name || !String(name).trim()) return res.status(400).json({ error: 'Укажите название' });
  if (!Number.isInteger(price) || price < 0) return res.status(400).json({ error: 'Цена должна быть целым числом ≥ 0' });
  if (!Number.isInteger(duration_min) || duration_min < 15 || duration_min % 15 !== 0) {
    return res.status(400).json({ error: 'Длительность — кратна 15 минутам, минимум 15' });
  }
  const maxSort = db.prepare('SELECT COALESCE(MAX(sort), 0) AS s FROM services').get().s;
  const info = db.prepare('INSERT INTO services (name, price, duration_min, description, sort) VALUES (?, ?, ?, ?, ?)')
    .run(String(name).trim(), price, duration_min, String(description || ''), maxSort + 1);
  res.status(201).json({ id: Number(info.lastInsertRowid) });
});

app.patch('/api/admin/services/:id', adminAuth, (req, res) => {
  const svc = db.prepare('SELECT * FROM services WHERE id = ?').get(Number(req.params.id));
  if (!svc) return res.status(404).json({ error: 'Услуга не найдена' });
  const { name, price, duration_min, description, active, sort } = req.body || {};
  const next = {
    name: name !== undefined ? String(name).trim() : svc.name,
    price: price !== undefined ? price : svc.price,
    duration_min: duration_min !== undefined ? duration_min : svc.duration_min,
    description: description !== undefined ? String(description) : svc.description,
    active: active !== undefined ? (active ? 1 : 0) : svc.active,
    sort: sort !== undefined ? sort : svc.sort
  };
  if (!next.name) return res.status(400).json({ error: 'Укажите название' });
  if (!Number.isInteger(next.price) || next.price < 0) return res.status(400).json({ error: 'Неверная цена' });
  if (!Number.isInteger(next.duration_min) || next.duration_min < 15 || next.duration_min % 15 !== 0) {
    return res.status(400).json({ error: 'Длительность — кратна 15 минутам, минимум 15' });
  }
  db.prepare('UPDATE services SET name = ?, price = ?, duration_min = ?, description = ?, active = ?, sort = ? WHERE id = ?')
    .run(next.name, next.price, next.duration_min, next.description, next.active, next.sort, svc.id);
  res.json({ ok: true });
});

app.delete('/api/admin/services/:id', adminAuth, (req, res) => {
  const info = db.prepare('DELETE FROM services WHERE id = ?').run(Number(req.params.id));
  if (info.changes === 0) return res.status(404).json({ error: 'Услуга не найдена' });
  res.json({ ok: true });
});

app.get('/api/admin/settings', adminAuth, (req, res) => {
  res.json({ business: getSetting('business', DEFAULT_BUSINESS), schedule: getSetting('schedule', DEFAULT_SCHEDULE) });
});

app.put('/api/admin/settings', adminAuth, (req, res) => {
  const { business, schedule, new_password } = req.body || {};
  if (business) {
    const current = getSetting('business', DEFAULT_BUSINESS);
    setSetting('business', { ...current, ...business, name: String(business.name || current.name).trim() });
  }
  if (schedule) {
    if (!Array.isArray(schedule) || schedule.length !== 7) return res.status(400).json({ error: 'График — 7 дней' });
    for (const h of schedule) {
      if (!/^\d{2}:\d{2}$/.test(h.open) || !/^\d{2}:\d{2}$/.test(h.close)) {
        return res.status(400).json({ error: 'Время в формате ЧЧ:ММ' });
      }
    }
    setSetting('schedule', schedule.map((h) => ({ open: h.open, close: h.close, closed: !!h.closed })));
  }
  if (new_password) {
    if (String(new_password).length < 6) return res.status(400).json({ error: 'Пароль — минимум 6 символов' });
    const salt = crypto.randomBytes(8).toString('hex');
    setSetting('admin_password', { salt, hash: hashPassword(String(new_password), salt) });
    db.exec('DELETE FROM sessions');
    return res.json({ ok: true, relogin: true });
  }
  res.json({ ok: true });
});

const DIST = path.join(__dirname, '..', 'client', 'dist');
app.use(express.static(DIST));
app.use((req, res, next) => {
  if (req.method !== 'GET' || req.path.startsWith('/api/')) return next();
  res.sendFile(path.join(DIST, 'index.html'), (err) => { if (err) next(); });
});

if (require.main === module) {
  app.listen(PORT, () => console.log(`Сервер запущен: http://localhost:${PORT}`));
}

module.exports = { app, db, PASSWORD_FILE };