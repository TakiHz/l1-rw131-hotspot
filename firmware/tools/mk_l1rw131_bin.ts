import fs from 'node:fs';
import path from 'node:path';
import { inspectFirmwareBinary } from '../../src/forensics.ts';
import { buildReferenceHotspotFirmwareBin } from '../../src/server.ts';

const outFile = path.resolve(process.argv[2] || path.join(process.cwd(), 'data', 'L1RW131_HOTSPOT_V1.bin'));
fs.mkdirSync(path.dirname(outFile), { recursive: true });

const bin = buildReferenceHotspotFirmwareBin();
const report = inspectFirmwareBinary(bin, path.basename(outFile));

if (!report.fits2MbFlash || report.brickRisk === 'CRITICAL_BLOCK' || !report.trxCrcValid) {
  console.error('ERRO DE EMPACOTAMENTO: A imagem gerada falhou na validação anti-brick!', report);
  process.exit(1);
}

fs.writeFileSync(outFile, bin);
console.log(
  JSON.stringify(
    {
      output: outFile,
      sizeBytes: report.sizeBytes,
      sizeKb: Number((report.sizeBytes / 1024).toFixed(1)),
      freeKbIn25Q16: Number((report.freeBytesInPartition / 1024).toFixed(1)),
      sha256: report.sha256,
      crc32: report.ieeeCrc32Hex,
      trxCrcValid: report.trxCrcValid,
      brickRisk: report.brickRisk,
    },
    null,
    2,
  ),
);
process.exit(0);
