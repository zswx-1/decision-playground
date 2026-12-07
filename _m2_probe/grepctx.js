const fs = require('node:fs');
const path = require('node:path');
const base = process.argv[2];
const term = process.argv[3];
const after = Number(process.argv[4] || 30);
function walk(dir, depth, out) {
  if (depth > 5) return;
  let names;
  try { names = fs.readdirSync(dir); } catch { return; }
  for (const name of names) {
    const p = path.join(dir, name);
    let st;
    try { st = fs.statSync(p); } catch { continue; }
    if (st.isDirectory()) { walk(p, depth + 1, out); continue; }
    if (!/\.(ts|tsx|d\.ts|js)$/.test(name) || st.size > 400000) continue;
    let text;
    try { text = fs.readFileSync(p, 'utf8'); } catch { continue; }
    const lines = text.split('\n');
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].includes(term)) {
        out.push('--- ' + path.relative(base, p) + ':' + (i + 1));
        out.push(lines.slice(i, i + after).join('\n'));
        break;
      }
    }
  }
}
const out = [];
walk(base, 0, out);
console.log(out.join('\n'));
