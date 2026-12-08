import fs from 'node:fs';
import path from 'node:path';
import { inspectFirmwareBinary } from '../../src/forensics.ts';

const targetPath = process.argv[2];
if (!targetPath) {
  console.error('Uso: npm run fw:inspect -- <caminho-do-arquivo.bin>');
  process.exit(1);
}

const resolved = path.resolve(targetPath);
const buf = fs.readFileSync(resolved);
const report = inspectFirmwareBinary(buf, path.basename(resolved));
console.log(JSON.stringify(report, null, 2));
process.exit(0);
