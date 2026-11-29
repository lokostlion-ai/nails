const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const KEY_FILE = 'C:/Users/pc/.qwen/bots2-render-api-key.txt';
const REPO = 'https://github.com/lokostlion-ai/nails';
const BUILD_COMMAND = 'npm install && npm --prefix client install --include=dev && npm run build';
const START_COMMAND = 'node server/index.js';

const configFile = process.argv[2];
if (!configFile) {
  console.error('Использование: node scripts/new-client.js clients/имя-клиента.json');
  process.exit(1);
}

const cfg = JSON.parse(fs.readFileSync(configFile, 'utf8'));
const slug = cfg.slug;
if (!slug || !/^[a-z0-9][a-z0-9-]{1,40}$/.test(slug)) {
  console.error('slug: латинские буквы/цифры/дефис, например barber-bro');
  process.exit(1);
}
if (!cfg.business?.name) { console.error('Нужно business.name'); process.exit(1); }
if (!Array.isArray(cfg.services) || cfg.services.length === 0) { console.error('Нужен непустой services[]'); process.exit(1); }
for (const s of cfg.services) {
  if (!s.name || !Number.isInteger(s.price) || s.price < 0) { console.error(`Услуга «${s.name}»: нужна целая цена ≥ 0`); process.exit(1); }
  if (!Number.isInteger(s.duration_min) || s.duration_min < 15 || s.duration_min % 15 !== 0) {
    console.error(`Услуга «${s.name}»: длительность кратна 15 минутам (минимум 15)`); process.exit(1);
  }
}
if (!Array.isArray(cfg.schedule) || cfg.schedule.length !== 7) { console.error('schedule: 7 дней (Пн–Вс)'); process.exit(1); }
for (const h of cfg.schedule) {
  if (!/^\d{2}:\d{2}$/.test(h.open) || !/^\d{2}:\d{2}$/.test(h.close)) { console.error('schedule: время в формате ЧЧ:ММ'); process.exit(1); }
}

const key = fs.readFileSync(KEY_FILE, 'utf8').trim();

async function api(method, apiPath, body) {
  const r = await fetch('https://api.render.com/v1' + apiPath, {
    method,
    headers: { Authorization: `Bearer ${key}`, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${method} ${apiPath} → ${r.status}: ${JSON.stringify(data)}`);
  return data;
}

async function main() {
  const owners = await api('GET', '/owners');
  const ownerId = owners[0].owner.id;

  const password = crypto.randomBytes(6).toString('hex');
  const passwordFile = `C:/Users/pc/.qwen/client-${slug}-password.txt`;
  fs.writeFileSync(passwordFile, password + '\n', 'utf8');

  console.log(`Создаю сервис ${slug}...`);
  const created = await api('POST', '/services', {
    type: 'web_service',
    name: slug,
    ownerId,
    repo: REPO,
    branch: 'main',
    autoDeploy: 'yes',
    serviceDetails: {
      runtime: 'node',
      plan: 'free',
      region: 'oregon',
      envSpecificDetails: { buildCommand: BUILD_COMMAND, startCommand: START_COMMAND }
    }
  });
  const serviceId = created.service.id;

  const clientConfig = { business: cfg.business, services: cfg.services, schedule: cfg.schedule };
  await api('PUT', `/services/${serviceId}/env-vars`, [
    { key: 'NODE_VERSION', value: '24.0.0' },
    { key: 'ADMIN_PASSWORD', value: password },
    { key: 'CLIENT_CONFIG', value: JSON.stringify(clientConfig) }
  ]);

  console.log('Запускаю деплой...');
  const deployResp = await api('POST', `/services/${serviceId}/deploys`, {});
  const deployId = deployResp.id || deployResp.deploy?.id;
  for (let i = 0; i < 40; i++) {
    const d = await api('GET', `/services/${serviceId}/deploys/${deployId}`);
    console.log(new Date().toISOString().slice(11, 19), d.status);
    if (d.status === 'live') {
      const svc = await api('GET', `/services/${serviceId}`);
      console.log('\nГотово!');
      console.log('Сайт:    ' + svc.service.serviceDetails.url);
      console.log('Кабинет: ' + svc.service.serviceDetails.url + '/admin');
      console.log('Пароль кабинета сохранён в: ' + passwordFile);
      return;
    }
    if (['build_failed', 'update_failed', 'canceled', 'deactivated', 'pre_deploy_failed'].includes(d.status)) {
      throw new Error('Деплой завершился со статусом ' + d.status);
    }
    await new Promise((res) => setTimeout(res, 15000));
  }
  throw new Error('Деплой не завершился за 10 минут');
}

main().catch((e) => { console.error('ОШИБКА:', e.message); process.exit(1); });