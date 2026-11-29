const fs = require('node:fs');
const key = fs.readFileSync('C:/Users/pc/.qwen/bots2-render-api-key.txt', 'utf8').trim();
const [serviceId, deployId] = process.argv.slice(2);

async function main() {
  for (let i = 0; i < 38; i++) {
    const r = await fetch(`https://api.render.com/v1/services/${serviceId}/deploys/${deployId}`, {
      headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' }
    });
    const d = await r.json();
    console.log(new Date().toISOString().slice(11, 19), d.status);
    if (d.status === 'live') process.exit(0);
    if (['build_failed', 'update_failed', 'canceled', 'deactivated', 'pre_deploy_failed'].includes(d.status)) process.exit(1);
    await new Promise((res) => setTimeout(res, 15000));
  }
  console.log('timeout');
  process.exit(2);
}
main().catch((e) => { console.error(e.message); process.exit(1); });