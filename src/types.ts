export const FLASH_25Q16_BYTES = 2 * 1024 * 1024; // 2,097,152 bytes (2 MB SPI Flash)
export const RAM_BCM5356_BYTES = 16 * 1024 * 1024; // 16,777,216 bytes (16 MB SDRAM)
export const CFE_RESERVED_BYTES = 192 * 1024; // Typical 128KB-192KB CFE bootloader
export const NVRAM_RESERVED_BYTES = 64 * 1024; // 64KB Broadcom NVRAM + RF calibration
export const MAX_SAFE_FIRMWARE_BYTES = FLASH_25Q16_BYTES - CFE_RESERVED_BYTES - NVRAM_RESERVED_BYTES; // 1,835,008 bytes (~1.75 MB)

export interface PlanRecord {
  id: string;
  slug: string;
  name: string;
  description: string;
  priceCents: number;
  durationSeconds: number;
  downKbps: number;
  upKbps: number;
  isFreeTrial: boolean;
  active: boolean;
  sortOrder: number;
}

export interface RouterRecord {
  id: string;
  name: string;
  hwModel: string;
  soc: string;
  secretKey: string;
  wanSsid: string;
  wanConnected: boolean;
  apSsid: string;
  apOpen: boolean;
  lanIp: string;
  fwVersion: string;
  flashBytes: number;
  ramBytes: number;
  freeRamBytes: number;
  uptimeSeconds: number;
  activeClientsCount: number;
  lastSeenAt: string | null;
  createdAt: string;
}

export interface CustomerRecord {
  id: string;
  macAddress: string;
  deviceHash: string;
  name: string;
  documentOrPhone: string;
  email: string;
  trialUsedAt: string | null;
  createdAt: string;
}

export const PaymentStatus = {
  PENDING: 'pending',
  APPROVED: 'approved',
  EXPIRED: 'expired',
  CANCELLED: 'cancelled',
} as const;
export type PaymentStatusType = (typeof PaymentStatus)[keyof typeof PaymentStatus];

export interface PaymentRecord {
  id: string;
  mpPaymentId: string;
  providerMode: 'mercadopago_live' | 'sandbox_pix';
  routerId: string;
  macAddress: string;
  customerId: string;
  planId: string;
  amountCents: number;
  status: PaymentStatusType;
  qrCodePayload: string;
  qrCodeSvgOrBase64: string;
  webhookVerified: boolean;
  createdAt: string;
  approvedAt: string | null;
}

export const SessionStatus = {
  ACTIVE: 'active',
  EXPIRED: 'expired',
  TERMINATED: 'terminated',
} as const;
export type SessionStatusType = (typeof SessionStatus)[keyof typeof SessionStatus];

export interface SessionRecord {
  id: string;
  routerId: string;
  macAddress: string;
  customerId: string;
  planId: string;
  planName: string;
  paymentId: string | null;
  authToken: string;
  status: SessionStatusType;
  downKbps: number;
  upKbps: number;
  durationSeconds: number;
  startedAt: string;
  expiresAt: string;
  syncedToRouterAt: string | null;
  bytesDown: number;
  bytesUp: number;
}

export interface RouterSyncRequest {
  routerId: string;
  hwModel: string;
  soc: string;
  fwVersion: string;
  wanSsid: string;
  wanConnected: boolean;
  apSsid: string;
  apOpen: boolean;
  lanIp: string;
  uptimeSeconds: number;
  freeRamBytes: number;
  connectedClients: Array<{
    mac: string;
    ip: string;
    rssi: number;
    bytesDown: number;
    bytesUp: number;
  }>;
  expiredMacs?: string[];
}

export interface RouterAuthorizationRule {
  mac: string;
  sessionId: string;
  authToken: string;
  authorized: boolean;
  remainingSeconds: number;
  downKbps: number;
  upKbps: number;
  expiresAtEpoch: number;
}

export interface FirmwarePartitionSegment {
  name: string;
  offsetHex: string;
  offsetBytes: number;
  sizeBytes: number;
  percentOf2Mb: number;
  details: string;
}

export interface FirmwareInspectionReport {
  filename: string;
  sizeBytes: number;
  sha256: string;
  ieeeCrc32Hex: string;
  broadcomTrxFound: boolean;
  trxOffset: number | null;
  trxHeaderLength: number | null;
  trxCrcValid: boolean | null;
  trxOffsets: number[];
  oemHeaderType: string;
  detectedOs: 'Broadcom eCos RTOS' | 'Embedded Linux 2.4 (brcm47xx)' | 'Embedded Linux 2.6+' | 'Unknown / Raw Flash Dump';
  bootloaderDetected: boolean;
  nvramDetected: boolean;
  filesystemType: string;
  compressionType: string;
  fits2MbFlash: boolean;
  freeBytesInPartition: number;
  brickRisk: 'LOW' | 'MEDIUM' | 'CRITICAL_BLOCK';
  recommendedProfile: 'ecos-bcm5356-sdk' | 'openwrt-brcm47xx-2.4' | 'reject-oversized';
  warnings: string[];
  segments: FirmwarePartitionSegment[];
}
