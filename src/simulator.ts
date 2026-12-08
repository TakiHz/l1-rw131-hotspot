import crypto from 'node:crypto';
import { computeRouterHmac, hashPassword, normalizeMac, verifyPassword } from './crypto-auth.ts';
import { inspectFirmwareBinary } from './forensics.ts';
import type { FirmwareInspectionReport, RouterAuthorizationRule, RouterSyncRequest } from './types.ts';

export interface ScannedWifiNetwork {
  ssid: string;
  bssid: string;
  channel: number;
  rssi: number;
  security: 'WPA2-PSK' | 'WPA/WPA2' | 'OPEN';
}

export interface SimulatedClientState {
  mac: string;
  ip: string;
  rssi: number;
  authorized: boolean;
  sessionId: string | null;
  downKbps: number;
  upKbps: number;
  expiresAtEpoch: number;
  dnsInterceptActive: boolean;
  bytesDown: number;
  bytesUp: number;
}

export interface VirtualL1Rw131State {
  routerId: string;
  hwModel: string;
  soc: string;
  fwVersion: string;
  lanIp: string;
  adminUser: string;
  wanSsid: string;
  wanPasswordMask: string;
  wanConnected: boolean;
  wanIp: string;
  apSsid: string;
  apOpen: boolean;
  renderEndpoint: string;
  flashTotalBytes: number;
  flashUsedBytes: number;
  ramTotalBytes: number;
  ramFreeBytes: number;
  uptimeSeconds: number;
  dnsHijackPort53: boolean;
  blockExternalDot853: boolean;
  lastSyncAt: string | null;
  lastSyncOk: boolean;
  clients: SimulatedClientState[];
  lastFlashedReport: FirmwareInspectionReport | null;
}

const DEFAULT_SCAN_NETWORKS: ScannedWifiNetwork[] = [
  { ssid: 'Fibra_Origem_5G_2G', bssid: 'C8:3A:35:91:40:11', channel: 6, rssi: -47, security: 'WPA2-PSK' },
  { ssid: 'Vivo-Fibra-Comercial', bssid: 'A4:2B:B0:14:88:02', channel: 1, rssi: -58, security: 'WPA2-PSK' },
  { ssid: 'Claro_2G_Loja04', bssid: '70:4F:57:3C:19:E0', channel: 11, rssi: -67, security: 'WPA/WPA2' },
  { ssid: 'Shopping_Visitantes', bssid: 'E8:94:F6:72:09:5A', channel: 9, rssi: -74, security: 'OPEN' },
];

export class VirtualL1Rw131Router {
  private routerId = 'L1-RW131-01';
  private secretKey: string;
  private adminUser = 'admin';
  private adminPassHash = hashPassword('admin131');
  private wanSsid = 'Fibra_Origem_5G_2G';
  private wanPassword = '********';
  private wanConnected = true;
  private apSsid = 'LINKONE_WIFI_GRATIS_PIX';
  private apOpen = true;
  private lanIp = '192.168.1.1';
  private fwVersion = 'L1RW131_HOTSPOT_V1';
  private renderEndpoint = 'http://127.0.0.1:3000';
  private bootEpochMs = Date.now();
  private lastSyncAt: string | null = null;
  private lastSyncOk = false;
  private lastFlashedReport: FirmwareInspectionReport | null = null;
  private clients = new Map<string, SimulatedClientState>();
  private expiredMacQueue = new Set<string>();
  private timer: NodeJS.Timeout | null = null;

  constructor(options?: { routerId?: string; secretKey?: string; renderEndpoint?: string }) {
    if (options?.routerId) this.routerId = options.routerId;
    this.secretKey = options?.secretKey || process.env.ROUTER_DEFAULT_SECRET || 'l1rw131_hmac_key_bcm5356_v1';
    if (options?.renderEndpoint) this.renderEndpoint = options.renderEndpoint;

    // Seed one connected demo smartphone waiting on captive portal
    this.attachClient('AA:BB:CC:11:22:33', '192.168.1.101', -51);
  }

  public setRenderEndpoint(url: string): void {
    this.renderEndpoint = url.replace(/\/$/, '');
  }

  public setSecretKey(secret: string): void {
    this.secretKey = secret;
  }

  public verifyLocalAdmin(user: string, pass: string): boolean {
    return user === this.adminUser && verifyPassword(pass, this.adminPassHash);
  }

  public scanWifi(): ScannedWifiNetwork[] {
    return DEFAULT_SCAN_NETWORKS.map((n) => ({
      ...n,
      rssi: Math.min(-38, Math.max(-85, n.rssi + ((Date.now() % 5) - 2))),
    }));
  }

  public attachClient(rawMac: string, ip?: string, rssi = -54): SimulatedClientState {
    const mac = normalizeMac(rawMac);
    if (!mac) throw new Error('MAC inválido para cliente Wi-Fi.');
    const existing = this.clients.get(mac);
    if (existing) return existing;
    const hostOctet = 100 + (this.clients.size % 140);
    const client: SimulatedClientState = {
      mac,
      ip: ip || `192.168.1.${hostOctet}`,
      rssi,
      authorized: false,
      sessionId: null,
      downKbps: 0,
      upKbps: 0,
      expiresAtEpoch: 0,
      dnsInterceptActive: true,
      bytesDown: 14_200,
      bytesUp: 4_800,
    };
    this.clients.set(mac, client);
    return client;
  }

  public updateRepeaterConfig(input: {
    wanSsid?: string;
    wanPassword?: string;
    apSsid?: string;
    apOpen?: boolean;
    lanIp?: string;
    adminPassword?: string;
    secretKey?: string;
  }): VirtualL1Rw131State {
    if (input.wanSsid && input.wanSsid.trim()) {
      this.wanSsid = input.wanSsid.trim();
      this.wanConnected = true;
    }
    if (input.wanPassword && input.wanPassword.trim()) {
      this.wanPassword = input.wanPassword.trim();
    }
    if (input.apSsid && input.apSsid.trim()) {
      this.apSsid = input.apSsid.trim();
    }
    if (typeof input.apOpen === 'boolean') {
      this.apOpen = input.apOpen;
    }
    if (input.lanIp && /^\d+\.\d+\.\d+\.\d+$/.test(input.lanIp.trim())) {
      this.lanIp = input.lanIp.trim();
    }
    if (input.adminPassword && input.adminPassword.length >= 4) {
      this.adminPassHash = hashPassword(input.adminPassword);
    }
    if (input.secretKey && input.secretKey.trim().length >= 8) {
      this.secretKey = input.secretKey.trim();
    }
    return this.getState();
  }

  public softRestartWireless(): VirtualL1Rw131State {
    // Re-associates STA + virtual AP without reflashing SPI 25Q16
    this.wanConnected = Boolean(this.wanSsid);
    for (const c of this.clients.values()) {
      c.dnsInterceptActive = !c.authorized;
    }
    return this.getState();
  }

  public validateAndSimulateFlash(buf: Buffer, filename: string): {
    accepted: boolean;
    message: string;
    report: FirmwareInspectionReport;
  } {
    const report = inspectFirmwareBinary(buf, filename);
    if (!report.fits2MbFlash) {
      return {
        accepted: false,
        message: ' Atualização bloqueada: imagem excede o limite físico de 2 MB da SPI Flash 25Q16.',
        report,
      };
    }
    if (!report.broadcomTrxFound || report.trxCrcValid === false) {
      return {
        accepted: false,
        message: 'Atualização bloqueada: assinatura TRX HDR0 ausente ou CRC32 inválido.',
        report,
      };
    }
    if (report.brickRisk === 'CRITICAL_BLOCK') {
      return {
        accepted: false,
        message: 'Atualização bloqueada pela trava anti-brick do bootloader/web updater.',
        report,
      };
    }
    this.lastFlashedReport = report;
    this.fwVersion = filename.replace(/\.bin$/i, '').slice(0, 28) || 'L1RW131_HOTSPOT_V1';
    this.bootEpochMs = Date.now();
    return {
      accepted: true,
      message: 'Imagem validada (Modelo + Tamanho 25Q16 + CRC32) e aplicada no simulador sem perda de calibração RF.',
      report,
    };
  }

  public applyAuthorizationRules(rules: RouterAuthorizationRule[]): void {
    const nowSec = Math.floor(Date.now() / 1000);
    const activeByMac = new Map<string, RouterAuthorizationRule>();
    for (const r of rules) {
      const mac = normalizeMac(r.mac);
      if (mac && r.authorized && r.expiresAtEpoch > nowSec) {
        activeByMac.set(mac, r);
        if (!this.clients.has(mac)) {
          this.attachClient(mac);
        }
      }
    }

    for (const [mac, client] of this.clients) {
      const rule = activeByMac.get(mac);
      if (rule) {
        client.authorized = true;
        client.sessionId = rule.sessionId;
        client.downKbps = rule.downKbps;
        client.upKbps = rule.upKbps;
        client.expiresAtEpoch = rule.expiresAtEpoch;
        client.dnsInterceptActive = false;
        // Simulate traffic bounded by configured rate limit
        client.bytesDown += Math.round((rule.downKbps * 1024) / 32);
        client.bytesUp += Math.round((rule.upKbps * 1024) / 64);
      } else {
        if (client.authorized) {
          this.expiredMacQueue.add(mac);
        }
        client.authorized = false;
        client.sessionId = null;
        client.downKbps = 0;
        client.upKbps = 0;
        client.expiresAtEpoch = 0;
        client.dnsInterceptActive = true;
      }
    }
  }

  public async syncOnceWithRender(): Promise<boolean> {
    const nowSec = Math.floor(Date.now() / 1000);
    // Enforce local monotonic timer cut-off even before server responds
    for (const [mac, client] of this.clients) {
      if (client.authorized && client.expiresAtEpoch > 0 && client.expiresAtEpoch <= nowSec) {
        client.authorized = false;
        client.sessionId = null;
        client.downKbps = 0;
        client.upKbps = 0;
        client.dnsInterceptActive = true;
        this.expiredMacQueue.add(mac);
      }
    }

    const payload: RouterSyncRequest = {
      routerId: this.routerId,
      hwModel: 'Link One L1-RW131',
      soc: 'Broadcom BCM5356 (MIPS 74K)',
      fwVersion: this.fwVersion,
      wanSsid: this.wanSsid,
      wanConnected: this.wanConnected,
      apSsid: this.apSsid,
      apOpen: this.apOpen,
      lanIp: this.lanIp,
      uptimeSeconds: Math.max(1, Math.floor((Date.now() - this.bootEpochMs) / 1000)),
      freeRamBytes: 9_175_040 - this.clients.size * 2048,
      connectedClients: Array.from(this.clients.values()).map((c) => ({
        mac: c.mac,
        ip: c.ip,
        rssi: c.rssi,
        bytesDown: c.bytesDown,
        bytesUp: c.bytesUp,
      })),
      expiredMacs: Array.from(this.expiredMacQueue),
    };

    const rawBody = JSON.stringify(payload);
    const ts = String(nowSec);
    const nonce = crypto.randomBytes(12).toString('hex');
    const pathName = '/api/v1/router/sync';
    const sig = computeRouterHmac(this.secretKey, this.routerId, ts, nonce, 'POST', pathName, rawBody);

    try {
      const res = await fetch(`${this.renderEndpoint}${pathName}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Router-Id': this.routerId,
          'X-Router-Timestamp': ts,
          'X-Router-Nonce': nonce,
          'X-Router-Signature': sig,
        },
        body: rawBody,
      });

      if (!res.ok) {
        this.lastSyncOk = false;
        return false;
      }
      const data = (await res.json()) as { rules?: RouterAuthorizationRule[] };
      this.expiredMacQueue.clear();
      this.applyAuthorizationRules(data.rules || []);
      this.lastSyncAt = new Date().toISOString();
      this.lastSyncOk = true;
      return true;
    } catch {
      this.lastSyncOk = false;
      return false;
    }
  }

  public startBackgroundLoop(intervalMs = 4000): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.syncOnceWithRender();
    }, intervalMs);
    this.timer.unref();
  }

  public stopBackgroundLoop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  public getState(): VirtualL1Rw131State {
    return {
      routerId: this.routerId,
      hwModel: 'Link One L1-RW131',
      soc: 'Broadcom BCM5356 (MIPS 74K @ 333 MHz)',
      fwVersion: this.fwVersion,
      lanIp: this.lanIp,
      adminUser: this.adminUser,
      wanSsid: this.wanSsid,
      wanPasswordMask: this.wanPassword ? '••••••••' : '(sem senha)',
      wanConnected: this.wanConnected,
      wanIp: this.wanConnected ? '10.0.0.48' : '0.0.0.0',
      apSsid: this.apSsid,
      apOpen: this.apOpen,
      renderEndpoint: this.renderEndpoint,
      flashTotalBytes: 2_097_152,
      flashUsedBytes: this.lastFlashedReport?.sizeBytes || 1_318_912,
      ramTotalBytes: 16_777_216,
      ramFreeBytes: 9_175_040 - this.clients.size * 2048,
      uptimeSeconds: Math.max(1, Math.floor((Date.now() - this.bootEpochMs) / 1000)),
      dnsHijackPort53: true,
      blockExternalDot853: true,
      lastSyncAt: this.lastSyncAt,
      lastSyncOk: this.lastSyncOk,
      clients: Array.from(this.clients.values()),
      lastFlashedReport: this.lastFlashedReport,
    };
  }
}
