import { createRequire } from 'node:module';
import fs from 'node:fs';

const req = createRequire('file:///C:/Users/c7353/.dsh/profiles/desktop/x.js');
const yaml = req('js-yaml');

const m = await import('file:///C:/Users/c7353/.dsh/profiles/test/node_modules/@local/decision-playground/index.js');
console.log('exports:', Object.keys(m));
console.log('inject:', JSON.stringify(m.inject));
console.log('apply type:', typeof m.apply);

const patch = yaml.load(fs.readFileSync('C:/Users/c7353/Documents/Codex/decision-playground/cordis.patch.yml', 'utf8'));
const cfg = patch[0].insert[0].config;
const S = m.Config;
console.log('Config ctor:', S?.constructor?.name, 'typeof:', typeof S);

const attempt = (label, fn) => {
  try {
    const out = fn(cfg);
    console.log(label, 'OK ->', JSON.stringify(out).slice(0, 220));
    return true;
  } catch (e) {
    console.log(label, 'FAIL ->', String(e && e.message || e).slice(0, 400));
    return false;
  }
};

if (typeof S?.parse === 'function') attempt('Config.parse', v => S.parse(v));
else if (typeof S === 'function') attempt('Config(fn)', v => S(v));
if (typeof S?.assert === 'function') attempt('Config.assert', v => S.assert(v));

const bad = JSON.parse(JSON.stringify(cfg));
bad.providers[0].kind = 'nope';
if (typeof S?.parse === 'function') attempt('bad-config(parse)', v => S.parse(v));
else if (typeof S === 'function') attempt('bad-config(fn)', v => S(v));
