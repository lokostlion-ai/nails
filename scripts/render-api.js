const fs = require('node:fs');

const KEY_FILE = 'C:/Users/pc/.qwen/bots2-render-api-key.txt';
const key = fs.readFileSync(KEY_FILE, 'utf8').trim();
const [method, apiPath, bodyFile] = process.argv.slice(2);
if (!method || !apiPath) {
  console.error('usage: node render-api.js METHOD /path [body.json]');
  process.exit(1);
}
const body = bodyFile ? fs.readFileSync(bodyFile, 'utf8') : undefined;

fetch('https://api.render.com/v1' + apiPath, {
  method,
  headers: {
    Authorization: `Bearer ${key}`,
    Accept: 'application/json',
    ...(body ? { 'Content-Type': 'application/json' } : {})
  },
  body
})
  .then(async (r) => {
    console.log('HTTP', r.status);
    console.log(await r.text());
  })
  .catch((e) => { console.error('ERR', e.message); process.exit(1); });