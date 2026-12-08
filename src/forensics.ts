import crypto from 'node:crypto';
import {
  CFE_RESERVED_BYTES,
  FLASH_25Q16_BYTES,
  MAX_SAFE_FIRMWARE_BYTES,
  NVRAM_RESERVED_BYTES,
  type FirmwareInspectionReport,
  type FirmwarePartitionSegment,
} from './types.ts';

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function computeIeeeCrc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC32_TABLE[(crc ^ buf[i]!) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** Broadcom TRX header uses un-inverted CRC32 over bytes [12..trxLength-1] initialized to 0xFFFFFFFF */
export function computeBroadcomTrxCrc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC32_TABLE[(crc ^ buf[i]!) & 0xff]! ^ (crc >>> 8);
  }
  return crc >>> 0;
}

function findAscii(buf: Buffer, needle: string): number {
  return buf.indexOf(Buffer.from(needle, 'ascii'));
}

export function inspectFirmwareBinary(buf: Buffer, filename = 'firmware.bin'): FirmwareInspectionReport {
  const sizeBytes = buf.length;
  const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
  const ieeeCrc32Hex = `0x${computeIeeeCrc32(buf).toString(16).toUpperCase().padStart(8, '0')}`;
  const warnings: string[] = [];
  const segments: FirmwarePartitionSegment[] = [];

  const trxMagic = Buffer.from('HDR0', 'ascii');
  const trxOffset = buf.indexOf(trxMagic);
  const broadcomTrxFound = trxOffset >= 0 && trxOffset + 28 <= sizeBytes;

  let trxHeaderLength: number | null = null;
  let trxCrcValid: boolean | null = null;
  const trxOffsets: number[] = [];

  if (broadcomTrxFound) {
    trxHeaderLength = buf.readUInt32LE(trxOffset + 4);
    const storedCrc = buf.readUInt32LE(trxOffset + 8);
    const o0 = buf.readUInt32LE(trxOffset + 16);
    const o1 = buf.readUInt32LE(trxOffset + 20);
    const o2 = buf.readUInt32LE(trxOffset + 24);
    trxOffsets.push(o0, o1, o2);

    if (trxOffset + trxHeaderLength <= sizeBytes && trxHeaderLength >= 28) {
      const payloadSlice = buf.subarray(trxOffset + 12, trxOffset + trxHeaderLength);
      const bcmCrc = computeBroadcomTrxCrc32(payloadSlice);
      const stdCrc = computeIeeeCrc32(payloadSlice);
      trxCrcValid = storedCrc === bcmCrc || storedCrc === stdCrc;
      if (!trxCrcValid) {
        warnings.push(
          `CRC32 do bloco TRX diverge (esperado 0x${storedCrc.toString(16)}, calculado BCM 0x${bcmCrc.toString(16)}).`,
        );
      }
    } else {
      trxCrcValid = false;
      warnings.push('Comprimento declarado no cabeçalho TRX HDR0 excede o tamanho físico do arquivo.');
    }
  } else {
    warnings.push('Assinatura Broadcom TRX (HDR0) não encontrada — verifique se o arquivo está criptografado ou corrompido.');
  }

  // Detect OEM Outer Header before TRX (Tenda / Link One L1-RW131)
  let oemHeaderType = 'Nenhum (TRX puro ou Dump)';
  if (findAscii(buf.subarray(0, 128), 'L1-RW131') >= 0 || findAscii(buf.subarray(0, 128), 'LINKONE') >= 0) {
    oemHeaderType = 'Cabeçalho OEM Link One L1-RW131 Verificado';
  } else if (
    findAscii(buf.subarray(0, 128), 'W311R') >= 0 ||
    findAscii(buf.subarray(0, 128), 'Tenda') >= 0 ||
    findAscii(buf.subarray(0, 128), 'N3') >= 0
  ) {
    oemHeaderType = 'Cabeçalho OEM Shenzhen Tenda (Compatível Família W311R+/N3 BCM5356)';
  } else if (trxOffset > 0 && trxOffset <= 256) {
    oemHeaderType = `Cabeçalho Proprietário OEM (${trxOffset} bytes antes de HDR0)`;
  }

  const cfeIdx = findAscii(buf, 'CFE1CFE1');
  const nvramIdx = findAscii(buf, 'FLSH');
  const bootloaderDetected = cfeIdx >= 0 || findAscii(buf, ' Broadcom CFE ') >= 0;
  const nvramDetected = nvramIdx >= 0 || findAscii(buf, 'boardflags=') >= 0;

  // Detect OS fingerprint
  const hasEcos =
    findAscii(buf, 'eCos') >= 0 ||
    findAscii(buf, 'ecos_') >= 0 ||
    findAscii(buf, 'cyg_user_start') >= 0 ||
    findAscii(buf, 'tenda_ecos') >= 0;
  const hasLinux24 = findAscii(buf, 'Linux version 2.4') >= 0 || findAscii(buf, 'brcm47xx') >= 0;
  const hasLinux26 = findAscii(buf, 'Linux version 2.6') >= 0 || findAscii(buf, 'Linux version 3.') >= 0;

  let detectedOs: FirmwareInspectionReport['detectedOs'] = 'Unknown / Raw Flash Dump';
  if (hasEcos) detectedOs = 'Broadcom eCos RTOS';
  else if (hasLinux24) detectedOs = 'Embedded Linux 2.4 (brcm47xx)';
  else if (hasLinux26) detectedOs = 'Embedded Linux 2.6+';

  // Filesystem & Compression
  const sqshIdx = Math.max(findAscii(buf, 'hsqs'), findAscii(buf, 'sqsh'), findAscii(buf, 'shsq'));
  const filesystemType = sqshIdx >= 0 ? `SquashFS @ 0x${sqshIdx.toString(16).toUpperCase()}` : hasEcos ? 'eCos ROMFS / Monolithic Image' : 'Raw / Custom FS';
  const hasLzma = buf.includes(Buffer.from([0x5d, 0x00, 0x00, 0x80])) || buf.includes(Buffer.from([0x5d, 0x00, 0x00, 0x01]));
  const hasGzip = buf.includes(Buffer.from([0x1f, 0x8b, 0x08]));
  const compressionType = hasLzma ? 'LZMA Dictionary Stream' : hasGzip ? 'GZIP Deflate' : 'Uncompressed / Custom';

  // Full SPI Dump vs Upgrade Image classification
  const isFull2MbSpiDump = sizeBytes === FLASH_25Q16_BYTES && bootloaderDetected;
  const fits2MbFlash = isFull2MbSpiDump || (sizeBytes > 0 && sizeBytes <= MAX_SAFE_FIRMWARE_BYTES);
  const freeBytesInPartition = isFull2MbSpiDump ? 0 : MAX_SAFE_FIRMWARE_BYTES - sizeBytes;

  if (!fits2MbFlash) {
    warnings.push(
      `BLOQUEIO CRÍTICO DE FLASH: Imagem possui ${(sizeBytes / 1024).toFixed(1)} KB, excedendo o teto seguro de ${(MAX_SAFE_FIRMWARE_BYTES / 1024).toFixed(1)} KB da SPI 25Q16 (2 MB).`,
    );
  }

  // Build visual partition map of the 2 MB 25Q16 SPI Flash
  if (isFull2MbSpiDump) {
    segments.push(
      {
        name: 'CFE Bootloader (Dump Completo)',
        offsetHex: '0x000000',
        offsetBytes: 0,
        sizeBytes: trxOffset > 0 ? trxOffset : CFE_RESERVED_BYTES,
        percentOf2Mb: Number((((trxOffset > 0 ? trxOffset : CFE_RESERVED_BYTES) / FLASH_25Q16_BYTES) * 100).toFixed(1)),
        details: 'Bootloader Broadcom MIPS detectado no dump de 2 MB',
      },
      {
        name: 'Firmware TRX (RTOS/Kernel + FS)',
        offsetHex: `0x${(trxOffset > 0 ? trxOffset : CFE_RESERVED_BYTES).toString(16).padStart(6, '0')}`,
        offsetBytes: trxOffset > 0 ? trxOffset : CFE_RESERVED_BYTES,
        sizeBytes: trxHeaderLength || MAX_SAFE_FIRMWARE_BYTES,
        percentOf2Mb: Number((((trxHeaderLength || MAX_SAFE_FIRMWARE_BYTES) / FLASH_25Q16_BYTES) * 100).toFixed(1)),
        details: `${detectedOs} (${compressionType})`,
      },
      {
        name: 'NVRAM + RF Calibration',
        offsetHex: '0x1F0000',
        offsetBytes: FLASH_25Q16_BYTES - NVRAM_RESERVED_BYTES,
        sizeBytes: NVRAM_RESERVED_BYTES,
        percentOf2Mb: Number(((NVRAM_RESERVED_BYTES / FLASH_25Q16_BYTES) * 100).toFixed(1)),
        details: 'Parâmetros Wi-Fi Broadcom BCM5356',
      },
    );
  } else {
    segments.push(
      {
        name: 'CFE Bootloader (Preservado na Placa)',
        offsetHex: '0x000000',
        offsetBytes: 0,
        sizeBytes: CFE_RESERVED_BYTES,
        percentOf2Mb: Number(((CFE_RESERVED_BYTES / FLASH_25Q16_BYTES) * 100).toFixed(1)),
        details: 'Intocado durante atualização via navegador',
      },
      {
        name: 'Imagem de Atualização (.bin)',
        offsetHex: '0x030000',
        offsetBytes: CFE_RESERVED_BYTES,
        sizeBytes: Math.min(sizeBytes, MAX_SAFE_FIRMWARE_BYTES),
        percentOf2Mb: Number(((Math.min(sizeBytes, FLASH_25Q16_BYTES) / FLASH_25Q16_BYTES) * 100).toFixed(1)),
        details: `${oemHeaderType} • ${detectedOs}`,
      },
      {
        name: 'Margem Livre na Partição 25Q16',
        offsetHex: `0x${(CFE_RESERVED_BYTES + Math.min(sizeBytes, MAX_SAFE_FIRMWARE_BYTES)).toString(16).padStart(6, '0')}`,
        offsetBytes: CFE_RESERVED_BYTES + Math.min(sizeBytes, MAX_SAFE_FIRMWARE_BYTES),
        sizeBytes: Math.max(0, freeBytesInPartition),
        percentOf2Mb: Number(((Math.max(0, freeBytesInPartition) / FLASH_25Q16_BYTES) * 100).toFixed(1)),
        details: freeBytesInPartition >= 0 ? `${(freeBytesInPartition / 1024).toFixed(1)} KB livres` : 'ESTOURO DE PARTIÇÃO',
      },
      {
        name: 'NVRAM + Calibração RF (Preservada)',
        offsetHex: '0x1F0000',
        offsetBytes: FLASH_25Q16_BYTES - NVRAM_RESERVED_BYTES,
        sizeBytes: NVRAM_RESERVED_BYTES,
        percentOf2Mb: Number(((NVRAM_RESERVED_BYTES / FLASH_25Q16_BYTES) * 100).toFixed(1)),
        details: '64 KB finais da Flash 25Q16',
      },
    );
  }

  let brickRisk: FirmwareInspectionReport['brickRisk'] = 'LOW';
  if (!fits2MbFlash || trxCrcValid === false || sizeBytes < 64) {
    brickRisk = 'CRITICAL_BLOCK';
  } else if (!broadcomTrxFound || oemHeaderType.startsWith('Nenhum')) {
    brickRisk = 'MEDIUM';
  }

  let recommendedProfile: FirmwareInspectionReport['recommendedProfile'] = 'ecos-bcm5356-sdk';
  if (!fits2MbFlash) recommendedProfile = 'reject-oversized';
  else if (detectedOs === 'Embedded Linux 2.4 (brcm47xx)') recommendedProfile = 'openwrt-brcm47xx-2.4';

  return {
    filename,
    sizeBytes,
    sha256,
    ieeeCrc32Hex,
    broadcomTrxFound,
    trxOffset: broadcomTrxFound ? trxOffset : null,
    trxHeaderLength,
    trxCrcValid,
    trxOffsets,
    oemHeaderType,
    detectedOs,
    bootloaderDetected,
    nvramDetected,
    filesystemType,
    compressionType,
    fits2MbFlash,
    freeBytesInPartition,
    brickRisk,
    recommendedProfile,
    warnings,
    segments,
  };
}

/**
 * Builds a valid Broadcom TRX + Link One L1-RW131 OEM .bin image (used both by the
 * L1RW131_HOTSPOT_V1.bin packer and automated forensics regression tests).
 */
export function buildL1Rw131TrxImage(options: {
  hwId?: string;
  fwVersion?: string;
  osSignature?: 'eCos' | 'Linux24';
  kernelPayload: Buffer;
  rootfsPayload: Buffer;
}): Buffer {
  const hwId = (options.hwId || 'L1-RW131-V1').slice(0, 15);
  const fwVer = (options.fwVersion || 'HOTSPOT_V1.0.0').slice(0, 15);

  // 64-byte OEM Link One / Tenda-compatible outer guard header
  const oemHeader = Buffer.alloc(64, 0);
  oemHeader.write('LINKONE-OEM1', 0, 'ascii');
  oemHeader.write(hwId, 16, 'ascii');
  oemHeader.write(fwVer, 32, 'ascii');

  const osTag =
    options.osSignature === 'Linux24'
      ? Buffer.from('Linux version 2.4.37-brcm47xx\x00\x5d\x00\x00\x80', 'binary')
      : Buffer.from('Broadcom BCM5356 eCos RTOS cyg_user_start\x00\x5d\x00\x00\x80', 'binary');

  const loaderStub = Buffer.from('BCM5356_LZMA_LOADER_ENTRY\x00', 'ascii');
  const pad4 = (n: number) => (4 - (n % 4)) % 4;

  const kernelBlock = Buffer.concat([osTag, options.kernelPayload]);
  const kernelPad = Buffer.alloc(pad4(kernelBlock.length), 0);
  const loaderPad = Buffer.alloc(pad4(loaderStub.length), 0);

  const fsMagic = options.osSignature === 'Linux24' ? Buffer.from('hsqs', 'ascii') : Buffer.from('ROMF', 'ascii');
  const rootfsBlock = Buffer.concat([fsMagic, options.rootfsPayload]);
  const rootfsPad = Buffer.alloc(pad4(rootfsBlock.length), 0);

  const offset0 = 28;
  const offset1 = offset0 + loaderStub.length + loaderPad.length;
  const offset2 = offset1 + kernelBlock.length + kernelPad.length;
  const trxTotalLen = offset2 + rootfsBlock.length + rootfsPad.length;

  const trxHeader = Buffer.alloc(28, 0);
  trxHeader.write('HDR0', 0, 'ascii');
  trxHeader.writeUInt32LE(trxTotalLen, 4);
  trxHeader.writeUInt32LE(0x00010000, 12); // TRX version 1, flags 0
  trxHeader.writeUInt32LE(offset0, 16);
  trxHeader.writeUInt32LE(offset1, 20);
  trxHeader.writeUInt32LE(offset2, 24);

  const trxBodyFrom12 = Buffer.concat([
    trxHeader.subarray(12),
    loaderStub,
    loaderPad,
    kernelBlock,
    kernelPad,
    rootfsBlock,
    rootfsPad,
  ]);
  const trxCrc = computeBroadcomTrxCrc32(trxBodyFrom12);
  trxHeader.writeUInt32LE(trxCrc, 8);

  const trxImage = Buffer.concat([trxHeader.subarray(0, 12), trxBodyFrom12]);
  oemHeader.writeUInt32LE(trxImage.length, 48);
  oemHeader.writeUInt32LE(computeIeeeCrc32(trxImage), 52);

  const finalImage = Buffer.concat([oemHeader, trxImage]);
  if (finalImage.length > MAX_SAFE_FIRMWARE_BYTES) {
    throw new Error(
      `FLASH_OVERFLOW: Generated image (${finalImage.length} bytes) exceeds 25Q16 safe limit (${MAX_SAFE_FIRMWARE_BYTES} bytes).`,
    );
  }
  return finalImage;
}
