const { readFileSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
require('../jif.js');

const source = process.argv[2];
const tree = JSON.parse(readFileSync(join(source, 'showjcr.json'), 'utf8')).tree;
const release = JSON.parse(readFileSync(join(source, 'jcr-corrections.json'), 'utf8')).article;
const file = ScholarJif.latestFile(tree);
const csv = readFileSync(join(source, 'JCR' + file.year + '-UTF8.csv'), 'utf8');
const snapshot = ScholarJif.makeSnapshot(csv, file, release);
if (snapshot.rows.length < 15000 || snapshot.correctedCount < 300) {
  throw new Error('The JCR snapshot or Clarivate correction table is incomplete');
}
writeFileSync(join(__dirname, '../data/jif.js'), 'globalThis.ScholarJifSnapshot = ' + JSON.stringify(snapshot) + ';\n');
console.log(snapshot.year + ' JIF: ' + snapshot.rows.length + ' values, ' + snapshot.correctedCount + ' Clarivate corrections');
