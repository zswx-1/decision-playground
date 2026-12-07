const fs = require('node:fs');
const base = process.argv[2];
const rel = process.argv[3];
const lines = Number(process.argv[4] || 200);
const text = fs.readFileSync(base + '/' + rel, 'utf8').split('\n');
console.log(text.slice(0, lines).join('\n'));
