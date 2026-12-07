const fs = require('node:fs');
const path = require('node:path');
const base = process.argv[2];
function read(rel) {
  try { return fs.readFileSync(path.join(base, rel), 'utf8'); } catch (e) { return 'ERR ' + e.message; }
}
for (const n of ['dsh-credentials', 'dsh-api-settings-controller', 'dsh-client-connection']) {
  let pj = {};
  try { pj = JSON.parse(read(n + '/package.json')); } catch {}
  console.log('=== ' + n + ' exports=' + JSON.stringify(pj.exports));
  let files = [];
  try { files = fs.readdirSync(path.join(base, n, 'src')); } catch {}
  console.log('   src: ' + files.slice(0, 40).join(' '));
  const remote = pj.exports && (pj.exports['./remote'] || pj.exports['./client']);
  console.log('   remoteExport=' + JSON.stringify(remote));
}
