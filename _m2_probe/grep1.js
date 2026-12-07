const fs = require('node:fs');
const path = require('node:path');
const root = process.argv[2];
const terms = process.argv.slice(3);
const out = [];
function walk(dir, depth) {
  if (depth > 4) return;
  let names;
  try { names = fs.readdirSync(dir); } catch { return; }
  for (const name of names.slice(0, 400)) {
    const p = path.join(dir, name);
    let st;
    try { st = fs.statSync(p); } catch { continue; }
    if (st.isDirectory()) { walk(p, depth + 1); continue; }
    if (st.size > 1048576) continue;
    let text;
    try { text = fs.readFileSync(p, 'utf8'); } catch { continue; }
    const lines = text.split('\n');
    lines.forEach((line, i) => {
      for (const term of terms) {
        if (line.includes(term)) { out.push(path.relative(root, p) + ':' + (i + 1) + ': ' + line.trim().slice(0, 220)); break; }
      }
    });
  }
}
walk(root, 0);
console.log(out.slice(0, 60).join('\n'));
console.log('---matches=' + out.length);
