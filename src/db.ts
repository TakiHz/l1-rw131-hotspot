import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import pg from 'pg';
import { hashPassword, normalizeMac, verifyPassword } from './crypto-auth.ts';
import {
  FLASH_25Q16_BYTES,
  PaymentStatus,
  RAM_BCM5356_BYTES,
  SessionStatus,
  type CustomerRecord,
  type FirmwareInspectionReport,
  type PaymentRecord,
  type PlanRecord,
  type RouterAuthorizationRule,
  type RouterRecord,
  type RouterSyncRequest,
  type SessionRecord,
} from './types.ts';

const { Pool } = pg;

export interface HotspotStore {
  engine: 'postgres' | 'sqlite';
  init(): Promise<void>;
  close(): Promise<void>;
  getSetting(key: string): Promise<string | null>;
  setSetting(key: string, value: string): Promise<void>;
  verifyAdminCredentials(username: string, password: string): Promise<boolean>;
  updateAdminPassword(newPassword: string): Promise<void>;
  listPlans(onlyActive?: boolean): Promise<PlanRecord[]>;
  getPlan(id: string): Promise<PlanRecord | null>;
  upsertPlan(input: Partial<PlanRecord> & { name: string; priceCents: number; durationSeconds: number }): Promise<PlanRecord>;
  deletePlan(id: string): Promise<void>;
  listRouters(): Promise<RouterRecord[]>;
  getRouter(id: string): Promise<RouterRecord | null>;
  upsertRouter(input: {
    id: string;
    name?: string;
    secretKey?: string;
    wanSsid?: string;
    apSsid?: string;
    lanIp?: string;
  }): Promise<RouterRecord>;
  recordRouterSync(payload: RouterSyncRequest): Promise<{ router: RouterRecord; rules: RouterAuthorizationRule[] }>;
  findOrCreateCustomer(params: {
    macAddress: string;
    deviceHash: string;
    name?: string;
    documentOrPhone?: string;
    email?: string;
  }): Promise<CustomerRecord>;
  checkTrialEligibility(macAddress: string, deviceHash: string): Promise<{ eligible: boolean; reason?: string }>;
  activateFreeTrial(params: {
    routerId: string;
    macAddress: string;
    deviceHash: string;
    customerName?: string;
  }): Promise<SessionRecord>;
  createPendingPayment(params: {
    id?: string;
    mpPaymentId: string;
    providerMode: 'mercadopago_live' | 'sandbox_pix';
    routerId: string;
    macAddress: string;
    customerId: string;
    planId: string;
    amountCents: number;
    qrCodePayload: string;
    qrCodeSvgOrBase64: string;
  }): Promise<PaymentRecord>;
  getPayment(id: string): Promise<PaymentRecord | null>;
  getPaymentByMpId(mpPaymentId: string): Promise<PaymentRecord | null>;
  approvePaymentAndGrantSession(paymentId: string, webhookVerified: boolean): Promise<{
    payment: PaymentRecord;
    session: SessionRecord;
  }>;
  getActiveSessionForMac(routerId: string, macAddress: string): Promise<SessionRecord | null>;
  terminateSession(sessionId: string): Promise<void>;
  expireOverdueSessions(): Promise<number>;
  listRecentSessions(limit?: number): Promise<SessionRecord[]>;
  listRecentPayments(limit?: number): Promise<PaymentRecord[]>;
  saveFirmwareInspection(report: FirmwareInspectionReport): Promise<string>;
  listFirmwareInspections(limit?: number): Promise<Array<{ id: string; createdAt: string; report: FirmwareInspectionReport }>>;
  getDashboardMetrics(): Promise<{
    activeSessions: number;
    onlineRouters: number;
    totalRouters: number;
    approvedRevenueCents: number;
    approvedPaymentsCount: number;
    trialsUsedCount: number;
    inspectedFirmwaresCount: number;
  }>;
}

interface SqlExecutor {
  engine: 'postgres' | 'sqlite';
  execSchema(sqlPg: string, sqlSqlite: string): Promise<void>;
  queryAll<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  queryOne<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T | null>;
  run(sql: string, params?: unknown[]): Promise<number>;
  close(): Promise<void>;
}

function toPgPlaceholders(sql: string): string {
  let idx = 0;
  return sql.replace(/\?/g, () => `$${++idx}`);
}

function createSqliteExecutor(dbFilePath: string): SqlExecutor {
  if (dbFilePath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbFilePath), { recursive: true });
  }
  const db = new DatabaseSync(dbFilePath);
  if (dbFilePath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
  }
  db.exec('PRAGMA foreign_keys = ON;');

  return {
    engine: 'sqlite',
    async execSchema(_sqlPg: string, sqlSqlite: string) {
      db.exec(sqlSqlite);
    },
    async queryAll<T>(sql: string, params: unknown[] = []): Promise<T[]> {
      const stmt = db.prepare(sql);
      return stmt.all(...(params as Array<string | number | null>)) as unknown as T[];
    },
    async queryOne<T>(sql: string, params: unknown[] = []): Promise<T | null> {
      const stmt = db.prepare(sql);
      const row = stmt.get(...(params as Array<string | number | null>));
      return (row as unknown as T) ?? null;
    },
    async run(sql: string, params: unknown[] = []): Promise<number> {
      const stmt = db.prepare(sql);
      const res = stmt.run(...(params as Array<string | number | null>));
      return Number(res.changes ?? 0);
    },
    async close() {
      db.close();
    },
  };
}

function createPostgresExecutor(connectionString: string): SqlExecutor {
  const needsSsl = !connectionString.includes('localhost') && !connectionString.includes('127.0.0.1');
  const pool = new Pool({
    connectionString,
    max: 5,
    ssl: needsSsl ? { rejectUnauthorized: false } : undefined,
  });

  const withSchema = async <R>(fn: (client: pg.PoolClient) => Promise<R>): Promise<R> => {
    const client = await pool.connect();
    try {
      await client.query('SET search_path TO l1_rw131_hotspot, public;');
      return await fn(client);
    } finally {
      client.release();
    }
  };

  return {
    engine: 'postgres',
    async execSchema(sqlPg: string) {
      const client = await pool.connect();
      try {
        await client.query('CREATE SCHEMA IF NOT EXISTS l1_rw131_hotspot;');
        await client.query('SET search_path TO l1_rw131_hotspot, public;');
        await client.query(sqlPg);
      } finally {
        client.release();
      }
    },
    async queryAll<T>(sql: string, params: unknown[] = []): Promise<T[]> {
      return withSchema(async (client) => {
        const res = await client.query(toPgPlaceholders(sql), params);
        return res.rows as T[];
      });
    },
    async queryOne<T>(sql: string, params: unknown[] = []): Promise<T | null> {
      return withSchema(async (client) => {
        const res = await client.query(toPgPlaceholders(sql), params);
        return (res.rows[0] as T) ?? null;
      });
    },
    async run(sql: string, params: unknown[] = []): Promise<number> {
      return withSchema(async (client) => {
        const res = await client.query(toPgPlaceholders(sql), params);
        return res.rowCount ?? 0;
      });
    },
    async close() {
      await pool.end();
    },
  };
}

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS plans (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  price_cents INTEGER NOT NULL,
  duration_seconds INTEGER NOT NULL,
  down_kbps INTEGER NOT NULL,
  up_kbps INTEGER NOT NULL,
  is_free_trial INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 10
);

CREATE TABLE IF NOT EXISTS routers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  hw_model TEXT NOT NULL,
  soc TEXT NOT NULL,
  secret_key TEXT NOT NULL,
  wan_ssid TEXT NOT NULL,
  wan_connected INTEGER NOT NULL DEFAULT 0,
  ap_ssid TEXT NOT NULL,
  ap_open INTEGER NOT NULL DEFAULT 1,
  lan_ip TEXT NOT NULL,
  fw_version TEXT NOT NULL,
  flash_bytes INTEGER NOT NULL,
  ram_bytes INTEGER NOT NULL,
  free_ram_bytes INTEGER NOT NULL,
  uptime_seconds INTEGER NOT NULL DEFAULT 0,
  active_clients_count INTEGER NOT NULL DEFAULT 0,
  last_seen_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS customers (
  id TEXT PRIMARY KEY,
  mac_address TEXT NOT NULL,
  device_hash TEXT NOT NULL,
  name TEXT NOT NULL,
  document_or_phone TEXT NOT NULL,
  email TEXT NOT NULL,
  trial_used_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  mp_payment_id TEXT NOT NULL,
  provider_mode TEXT NOT NULL,
  router_id TEXT NOT NULL,
  mac_address TEXT NOT NULL,
  customer_id TEXT NOT NULL,
  plan_id TEXT NOT NULL,
  amount_cents INTEGER NOT NULL,
  status TEXT NOT NULL,
  qr_code_payload TEXT NOT NULL,
  qr_code_media TEXT NOT NULL,
  webhook_verified INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  approved_at TEXT
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  router_id TEXT NOT NULL,
  mac_address TEXT NOT NULL,
  customer_id TEXT NOT NULL,
  plan_id TEXT NOT NULL,
  plan_name TEXT NOT NULL,
  payment_id TEXT,
  auth_token TEXT NOT NULL,
  status TEXT NOT NULL,
  down_kbps INTEGER NOT NULL,
  up_kbps INTEGER NOT NULL,
  duration_seconds INTEGER NOT NULL,
  started_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  synced_to_router_at TEXT,
  bytes_down INTEGER NOT NULL DEFAULT 0,
  bytes_up INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS firmware_inspections (
  id TEXT PRIMARY KEY,
  filename TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  brick_risk TEXT NOT NULL,
  report_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);
`;

function mapPlan(row: Record<string, unknown>): PlanRecord {
  return {
    id: String(row.id),
    slug: String(row.slug),
    name: String(row.name),
    description: String(row.description),
    priceCents: Number(row.price_cents),
    durationSeconds: Number(row.duration_seconds),
    downKbps: Number(row.down_kbps),
    upKbps: Number(row.up_kbps),
    isFreeTrial: Number(row.is_free_trial) === 1,
    active: Number(row.active) === 1,
    sortOrder: Number(row.sort_order),
  };
}

function mapRouter(row: Record<string, unknown>): RouterRecord {
  return {
    id: String(row.id),
    name: String(row.name),
    hwModel: String(row.hw_model),
    soc: String(row.soc),
    secretKey: String(row.secret_key),
    wanSsid: String(row.wan_ssid),
    wanConnected: Number(row.wan_connected) === 1,
    apSsid: String(row.ap_ssid),
    apOpen: Number(row.ap_open) === 1,
    lanIp: String(row.lan_ip),
    fwVersion: String(row.fw_version),
    flashBytes: Number(row.flash_bytes),
    ramBytes: Number(row.ram_bytes),
    freeRamBytes: Number(row.free_ram_bytes),
    uptimeSeconds: Number(row.uptime_seconds),
    activeClientsCount: Number(row.active_clients_count),
    lastSeenAt: row.last_seen_at ? String(row.last_seen_at) : null,
    createdAt: String(row.created_at),
  };
}

function mapCustomer(row: Record<string, unknown>): CustomerRecord {
  return {
    id: String(row.id),
    macAddress: String(row.mac_address),
    deviceHash: String(row.device_hash),
    name: String(row.name),
    documentOrPhone: String(row.document_or_phone),
    email: String(row.email),
    trialUsedAt: row.trial_used_at ? String(row.trial_used_at) : null,
    createdAt: String(row.created_at),
  };
}

function mapPayment(row: Record<string, unknown>): PaymentRecord {
  return {
    id: String(row.id),
    mpPaymentId: String(row.mp_payment_id),
    providerMode: row.provider_mode === 'mercadopago_live' ? 'mercadopago_live' : 'sandbox_pix',
    routerId: String(row.router_id),
    macAddress: String(row.mac_address),
    customerId: String(row.customer_id),
    planId: String(row.plan_id),
    amountCents: Number(row.amount_cents),
    status: String(row.status) as PaymentRecord['status'],
    qrCodePayload: String(row.qr_code_payload),
    qrCodeSvgOrBase64: String(row.qr_code_media),
    webhookVerified: Number(row.webhook_verified) === 1,
    createdAt: String(row.created_at),
    approvedAt: row.approved_at ? String(row.approved_at) : null,
  };
}

function mapSession(row: Record<string, unknown>): SessionRecord {
  return {
    id: String(row.id),
    routerId: String(row.router_id),
    macAddress: String(row.mac_address),
    customerId: String(row.customer_id),
    planId: String(row.plan_id),
    planName: String(row.plan_name),
    paymentId: row.payment_id ? String(row.payment_id) : null,
    authToken: String(row.auth_token),
    status: String(row.status) as SessionRecord['status'],
    downKbps: Number(row.down_kbps),
    upKbps: Number(row.up_kbps),
    durationSeconds: Number(row.duration_seconds),
    startedAt: String(row.started_at),
    expiresAt: String(row.expires_at),
    syncedToRouterAt: row.synced_to_router_at ? String(row.synced_to_router_at) : null,
    bytesDown: Number(row.bytes_down),
    bytesUp: Number(row.bytes_up),
  };
}

export function createHotspotStore(options?: { databaseUrl?: string; sqlitePath?: string }): HotspotStore {
  const databaseUrl = options?.databaseUrl ?? process.env.DATABASE_URL ?? '';
  const sqlitePath = options?.sqlitePath ?? path.join(process.cwd(), 'data', 'l1-rw131-hotspot.sqlite');
  let sql: SqlExecutor = databaseUrl ? createPostgresExecutor(databaseUrl) : createSqliteExecutor(sqlitePath);

  return {
    get engine() {
      return sql.engine;
    },

    async init() {
      try {
        await sql.execSchema(SCHEMA_SQL, SCHEMA_SQL);
      } catch (err) {
        if (sql.engine === 'postgres') {
          console.warn('[l1-rw131-hotspot] Postgres indisponível, ativando fallback resiliente node:sqlite:', (err as Error).message);
          await sql.close().catch(() => {});
          sql = createSqliteExecutor(sqlitePath);
          await sql.execSchema(SCHEMA_SQL, SCHEMA_SQL);
        } else {
          throw err;
        }
      }

      const adminUser = await this.getSetting('admin_username');
      if (!adminUser) {
        await this.setSetting('admin_username', process.env.ADMIN_USERNAME || 'admin');
      }
      const adminHash = await this.getSetting('admin_password_hash');
      if (!adminHash) {
        await this.setSetting('admin_password_hash', hashPassword(process.env.ADMIN_PASSWORD || 'linkone131'));
      }
      const brandName = await this.getSetting('portal_title');
      if (!brandName) {
        await this.setSetting('portal_title', 'Link One Wi-Fi Express');
      }

      const existingPlans = await sql.queryAll('SELECT id FROM plans LIMIT 1');
      if (existingPlans.length === 0) {
        const seedPlans: PlanRecord[] = [
          {
            id: 'plan_trial_2m',
            slug: 'teste-2min',
            name: 'Teste Gratuito — 2 Minutos',
            description: 'Validação rápida de sinal com velocidade controlada (1 por aparelho)',
            priceCents: 0,
            durationSeconds: 120,
            downKbps: 1024,
            upKbps: 512,
            isFreeTrial: true,
            active: true,
            sortOrder: 1,
          },
          {
            id: 'plan_1h_10brl',
            slug: 'acesso-1h',
            name: 'Acesso 1 Hora',
            description: 'Liberação imediata via Pix com velocidade total do repetidor',
            priceCents: 1000,
            durationSeconds: 3600,
            downKbps: 15000,
            upKbps: 5000,
            isFreeTrial: false,
            active: true,
            sortOrder: 2,
          },
          {
            id: 'plan_3h_20brl',
            slug: 'acesso-3h',
            name: 'Acesso 3 Horas',
            description: 'Conexão estendida via Pix para trabalho, vídeos e downloads',
            priceCents: 2000,
            durationSeconds: 10800,
            downKbps: 25000,
            upKbps: 10000,
            isFreeTrial: false,
            active: true,
            sortOrder: 3,
          },
        ];

        for (const p of seedPlans) {
          await sql.run(
            `INSERT INTO plans (id, slug, name, description, price_cents, duration_seconds, down_kbps, up_kbps, is_free_trial, active, sort_order)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              p.id,
              p.slug,
              p.name,
              p.description,
              p.priceCents,
              p.durationSeconds,
              p.downKbps,
              p.upKbps,
              p.isFreeTrial ? 1 : 0,
              p.active ? 1 : 0,
              p.sortOrder,
            ],
          );
        }
      }

      const defaultRouter = await this.getRouter('L1-RW131-01');
      if (!defaultRouter) {
        const defaultSecret = process.env.ROUTER_DEFAULT_SECRET || 'l1rw131_hmac_key_bcm5356_v1';
        await sql.run(
          `INSERT INTO routers (id, name, hw_model, soc, secret_key, wan_ssid, wan_connected, ap_ssid, ap_open, lan_ip, fw_version, flash_bytes, ram_bytes, free_ram_bytes, uptime_seconds, active_clients_count, last_seen_at, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            'L1-RW131-01',
            'Link One L1-RW131 Principal',
            'Link One L1-RW131',
            'Broadcom BCM5356 (MIPS 74K)',
            defaultSecret,
            'Fibra_Origem_5G_2G',
            1,
            'LINKONE_WIFI_GRATIS_PIX',
            1,
            '192.168.1.1',
            'L1RW131_HOTSPOT_V1',
            FLASH_25Q16_BYTES,
            RAM_BCM5356_BYTES,
            8912896,
            0,
            0,
            null,
            new Date().toISOString(),
          ],
        );
      }
    },

    async close() {
      await sql.close();
    },

    async getSetting(key: string): Promise<string | null> {
      const row = await sql.queryOne<{ value: string }>('SELECT value FROM settings WHERE key = ?', [key]);
      return row ? String(row.value) : null;
    },

    async setSetting(key: string, value: string): Promise<void> {
      const existing = await this.getSetting(key);
      if (existing === null) {
        await sql.run('INSERT INTO settings (key, value) VALUES (?, ?)', [key, value]);
      } else {
        await sql.run('UPDATE settings SET value = ? WHERE key = ?', [value, key]);
      }
    },

    async verifyAdminCredentials(username: string, password: string): Promise<boolean> {
      const expectedUser = (await this.getSetting('admin_username')) || 'admin';
      const storedHash = await this.getSetting('admin_password_hash');
      if (!storedHash || username !== expectedUser) return false;
      return verifyPassword(password, storedHash);
    },

    async updateAdminPassword(newPassword: string): Promise<void> {
      await this.setSetting('admin_password_hash', hashPassword(newPassword));
    },

    async listPlans(onlyActive = false): Promise<PlanRecord[]> {
      const rows = onlyActive
        ? await sql.queryAll('SELECT * FROM plans WHERE active = 1 ORDER BY sort_order ASC, price_cents ASC')
        : await sql.queryAll('SELECT * FROM plans ORDER BY sort_order ASC, price_cents ASC');
      return rows.map(mapPlan);
    },

    async getPlan(id: string): Promise<PlanRecord | null> {
      const row = await sql.queryOne('SELECT * FROM plans WHERE id = ?', [id]);
      return row ? mapPlan(row) : null;
    },

    async upsertPlan(input): Promise<PlanRecord> {
      const id = input.id || `plan_${crypto.randomBytes(5).toString('hex')}`;
      const existing = await this.getPlan(id);
      const slug =
        input.slug ||
        input.name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '');
      const record: PlanRecord = {
        id,
        slug: slug || id,
        name: input.name.trim(),
        description: (input.description ?? existing?.description ?? 'Plano Wi-Fi Hotspot').trim(),
        priceCents: Math.max(0, Math.round(input.priceCents)),
        durationSeconds: Math.max(30, Math.round(input.durationSeconds)),
        downKbps: Math.max(128, Math.round(input.downKbps ?? existing?.downKbps ?? 10000)),
        upKbps: Math.max(128, Math.round(input.upKbps ?? existing?.upKbps ?? 4000)),
        isFreeTrial: input.isFreeTrial ?? existing?.isFreeTrial ?? input.priceCents === 0,
        active: input.active ?? existing?.active ?? true,
        sortOrder: input.sortOrder ?? existing?.sortOrder ?? 10,
      };

      if (!existing) {
        await sql.run(
          `INSERT INTO plans (id, slug, name, description, price_cents, duration_seconds, down_kbps, up_kbps, is_free_trial, active, sort_order)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            record.id,
            record.slug,
            record.name,
            record.description,
            record.priceCents,
            record.durationSeconds,
            record.downKbps,
            record.upKbps,
            record.isFreeTrial ? 1 : 0,
            record.active ? 1 : 0,
            record.sortOrder,
          ],
        );
      } else {
        await sql.run(
          `UPDATE plans
           SET slug = ?, name = ?, description = ?, price_cents = ?, duration_seconds = ?, down_kbps = ?, up_kbps = ?, is_free_trial = ?, active = ?, sort_order = ?
           WHERE id = ?`,
          [
            record.slug,
            record.name,
            record.description,
            record.priceCents,
            record.durationSeconds,
            record.downKbps,
            record.upKbps,
            record.isFreeTrial ? 1 : 0,
            record.active ? 1 : 0,
            record.sortOrder,
            record.id,
          ],
        );
      }
      return record;
    },

    async deletePlan(id: string): Promise<void> {
      await sql.run('DELETE FROM plans WHERE id = ?', [id]);
    },

    async listRouters(): Promise<RouterRecord[]> {
      const rows = await sql.queryAll('SELECT * FROM routers ORDER BY created_at ASC');
      return rows.map(mapRouter);
    },

    async getRouter(id: string): Promise<RouterRecord | null> {
      const row = await sql.queryOne('SELECT * FROM routers WHERE id = ?', [id]);
      return row ? mapRouter(row) : null;
    },

    async upsertRouter(input): Promise<RouterRecord> {
      const existing = await this.getRouter(input.id);
      const secretKey = input.secretKey || existing?.secretKey || `l1key_${crypto.randomBytes(16).toString('hex')}`;
      if (!existing) {
        const now = new Date().toISOString();
        await sql.run(
          `INSERT INTO routers (id, name, hw_model, soc, secret_key, wan_ssid, wan_connected, ap_ssid, ap_open, lan_ip, fw_version, flash_bytes, ram_bytes, free_ram_bytes, uptime_seconds, active_clients_count, last_seen_at, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            input.id,
            input.name || input.id,
            'Link One L1-RW131',
            'Broadcom BCM5356',
            secretKey,
            input.wanSsid || 'Rede_Origem',
            0,
            input.apSsid || 'LINKONE_HOTSPOT',
            1,
            input.lanIp || '192.168.1.1',
            'L1RW131_HOTSPOT_V1',
            FLASH_25Q16_BYTES,
            RAM_BCM5356_BYTES,
            8388608,
            0,
            0,
            null,
            now,
          ],
        );
      } else {
        await sql.run(
          `UPDATE routers SET name = ?, secret_key = ?, wan_ssid = ?, ap_ssid = ?, lan_ip = ? WHERE id = ?`,
          [
            input.name || existing.name,
            secretKey,
            input.wanSsid || existing.wanSsid,
            input.apSsid || existing.apSsid,
            input.lanIp || existing.lanIp,
            input.id,
          ],
        );
      }
      return (await this.getRouter(input.id))!;
    },

    async recordRouterSync(payload: RouterSyncRequest) {
      await this.expireOverdueSessions();
      const nowIso = new Date().toISOString();
      const nowMs = Date.now();

      if (Array.isArray(payload.expiredMacs)) {
        for (const rawMac of payload.expiredMacs) {
          const mac = normalizeMac(rawMac);
          if (mac) {
            await sql.run(
              `UPDATE sessions SET status = ? WHERE router_id = ? AND mac_address = ? AND status = ? AND expires_at <= ?`,
              [SessionStatus.EXPIRED, payload.routerId, mac, SessionStatus.ACTIVE, nowIso],
            );
          }
        }
      }

      for (const client of payload.connectedClients || []) {
        const mac = normalizeMac(client.mac);
        if (!mac) continue;
        await sql.run(
          `UPDATE sessions SET bytes_down = ?, bytes_up = ?, synced_to_router_at = ?
           WHERE router_id = ? AND mac_address = ? AND status = ?`,
          [
            Math.max(0, Math.round(client.bytesDown || 0)),
            Math.max(0, Math.round(client.bytesUp || 0)),
            nowIso,
            payload.routerId,
            mac,
            SessionStatus.ACTIVE,
          ],
        );
      }

      await sql.run(
        `UPDATE routers
         SET hw_model = ?, soc = ?, fw_version = ?, wan_ssid = ?, wan_connected = ?, ap_ssid = ?, ap_open = ?, lan_ip = ?,
             uptime_seconds = ?, free_ram_bytes = ?, active_clients_count = ?, last_seen_at = ?
         WHERE id = ?`,
        [
          payload.hwModel || 'Link One L1-RW131',
          payload.soc || 'Broadcom BCM5356',
          payload.fwVersion || 'L1RW131_HOTSPOT_V1',
          payload.wanSsid || '',
          payload.wanConnected ? 1 : 0,
          payload.apSsid || 'LINKONE_HOTSPOT',
          payload.apOpen ? 1 : 0,
          payload.lanIp || '192.168.1.1',
          Math.max(0, Math.round(payload.uptimeSeconds || 0)),
          Math.max(0, Math.round(payload.freeRamBytes || 0)),
          Array.isArray(payload.connectedClients) ? payload.connectedClients.length : 0,
          nowIso,
          payload.routerId,
        ],
      );

      const activeRows = await sql.queryAll(
        `SELECT * FROM sessions WHERE router_id = ? AND status = ? AND expires_at > ? ORDER BY expires_at DESC`,
        [payload.routerId, SessionStatus.ACTIVE, nowIso],
      );

      const seenMacs = new Set<string>();
      const rules: RouterAuthorizationRule[] = [];
      for (const r of activeRows) {
        const s = mapSession(r);
        if (seenMacs.has(s.macAddress)) continue;
        seenMacs.add(s.macAddress);
        const expMs = Date.parse(s.expiresAt);
        const remainingSeconds = Math.max(0, Math.ceil((expMs - nowMs) / 1000));
        if (remainingSeconds <= 0) continue;
        if (!s.syncedToRouterAt) {
          await sql.run('UPDATE sessions SET synced_to_router_at = ? WHERE id = ?', [nowIso, s.id]);
        }
        rules.push({
          mac: s.macAddress,
          sessionId: s.id,
          authToken: s.authToken,
          authorized: true,
          remainingSeconds,
          downKbps: s.downKbps,
          upKbps: s.upKbps,
          expiresAtEpoch: Math.floor(expMs / 1000),
        });
      }

      const updatedRouter = (await this.getRouter(payload.routerId))!;
      return { router: updatedRouter, rules };
    },

    async findOrCreateCustomer(params): Promise<CustomerRecord> {
      const mac = normalizeMac(params.macAddress);
      if (!mac) throw new Error('Endereço MAC inválido.');
      const existing = await sql.queryOne('SELECT * FROM customers WHERE mac_address = ?', [mac]);
      if (existing) {
        const mapped = mapCustomer(existing);
        const nextName = params.name?.trim() || mapped.name;
        const nextDoc = params.documentOrPhone?.trim() || mapped.documentOrPhone;
        const nextEmail = params.email?.trim() || mapped.email;
        await sql.run(
          'UPDATE customers SET device_hash = ?, name = ?, document_or_phone = ?, email = ? WHERE id = ?',
          [params.deviceHash || mapped.deviceHash, nextName, nextDoc, nextEmail, mapped.id],
        );
        return (await sql.queryOne('SELECT * FROM customers WHERE id = ?', [mapped.id]).then((r) => mapCustomer(r!)))!;
      }

      const id = `cust_${crypto.randomBytes(6).toString('hex')}`;
      const now = new Date().toISOString();
      await sql.run(
        `INSERT INTO customers (id, mac_address, device_hash, name, document_or_phone, email, trial_used_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          mac,
          params.deviceHash || 'unknown',
          params.name?.trim() || `Dispositivo ${mac.slice(-5)}`,
          params.documentOrPhone?.trim() || '',
          params.email?.trim() || 'cliente@hotspot-linkone.com.br',
          null,
          now,
        ],
      );
      return (await sql.queryOne('SELECT * FROM customers WHERE id = ?', [id]).then((r) => mapCustomer(r!)))!;
    },

    async checkTrialEligibility(macAddress: string, deviceHash: string): Promise<{ eligible: boolean; reason?: string }> {
      const mac = normalizeMac(macAddress);
      if (!mac) return { eligible: false, reason: 'MAC inválido.' };
      const byMac = await sql.queryOne<{ trial_used_at: string | null }>(
        'SELECT trial_used_at FROM customers WHERE mac_address = ? AND trial_used_at IS NOT NULL',
        [mac],
      );
      if (byMac?.trial_used_at) {
        return { eligible: false, reason: 'Este dispositivo (MAC) já utilizou o teste gratuito de 2 minutos.' };
      }
      if (deviceHash && deviceHash !== 'unknown' && deviceHash.length >= 8) {
        const byHash = await sql.queryOne<{ trial_used_at: string | null }>(
          'SELECT trial_used_at FROM customers WHERE device_hash = ? AND trial_used_at IS NOT NULL',
          [deviceHash],
        );
        if (byHash?.trial_used_at) {
          return { eligible: false, reason: 'Este navegador/aparelho já utilizou o teste gratuito.' };
        }
      }
      return { eligible: true };
    },

    async activateFreeTrial(params): Promise<SessionRecord> {
      const mac = normalizeMac(params.macAddress);
      const check = await this.checkTrialEligibility(mac, params.deviceHash);
      if (!check.eligible) {
        throw new Error(check.reason || 'Teste gratuito indisponível para este dispositivo.');
      }

      const plans = await this.listPlans(true);
      const trialPlan = plans.find((p) => p.isFreeTrial) || {
        id: 'plan_trial_2m',
        name: 'Teste Gratuito — 2 Minutos',
        durationSeconds: 120,
        downKbps: 1024,
        upKbps: 512,
      };

      const customer = await this.findOrCreateCustomer({
        macAddress: mac,
        deviceHash: params.deviceHash,
        name: params.customerName,
      });

      const now = new Date();
      const nowIso = now.toISOString();
      const expIso = new Date(now.getTime() + trialPlan.durationSeconds * 1000).toISOString();
      await sql.run('UPDATE customers SET trial_used_at = ? WHERE id = ?', [nowIso, customer.id]);

      const sessionId = `sess_${crypto.randomBytes(8).toString('hex')}`;
      const authToken = crypto.randomBytes(16).toString('hex');
      await sql.run(
        `INSERT INTO sessions (id, router_id, mac_address, customer_id, plan_id, plan_name, payment_id, auth_token, status, down_kbps, up_kbps, duration_seconds, started_at, expires_at, synced_to_router_at, bytes_down, bytes_up)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0)`,
        [
          sessionId,
          params.routerId,
          mac,
          customer.id,
          trialPlan.id,
          trialPlan.name,
          null,
          authToken,
          SessionStatus.ACTIVE,
          trialPlan.downKbps,
          trialPlan.upKbps,
          trialPlan.durationSeconds,
          nowIso,
          expIso,
          null,
        ],
      );

      const row = await sql.queryOne('SELECT * FROM sessions WHERE id = ?', [sessionId]);
      return mapSession(row!);
    },

    async createPendingPayment(params): Promise<PaymentRecord> {
      const id = params.id || `pay_${crypto.randomBytes(8).toString('hex')}`;
      const now = new Date().toISOString();
      await sql.run(
        `INSERT INTO payments (id, mp_payment_id, provider_mode, router_id, mac_address, customer_id, plan_id, amount_cents, status, qr_code_payload, qr_code_media, webhook_verified, created_at, approved_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, NULL)`,
        [
          id,
          params.mpPaymentId,
          params.providerMode,
          params.routerId,
          normalizeMac(params.macAddress),
          params.customerId,
          params.planId,
          params.amountCents,
          PaymentStatus.PENDING,
          params.qrCodePayload,
          params.qrCodeSvgOrBase64,
          now,
        ],
      );
      return (await this.getPayment(id))!;
    },

    async getPayment(id: string): Promise<PaymentRecord | null> {
      const row = await sql.queryOne('SELECT * FROM payments WHERE id = ?', [id]);
      return row ? mapPayment(row) : null;
    },

    async getPaymentByMpId(mpPaymentId: string): Promise<PaymentRecord | null> {
      const row = await sql.queryOne('SELECT * FROM payments WHERE mp_payment_id = ?', [mpPaymentId]);
      return row ? mapPayment(row) : null;
    },

    async approvePaymentAndGrantSession(paymentId: string, webhookVerified: boolean) {
      const payment = await this.getPayment(paymentId);
      if (!payment) throw new Error('Cobrança Pix não encontrada.');

      if (payment.status === PaymentStatus.APPROVED) {
        const existingSess = await sql.queryOne('SELECT * FROM sessions WHERE payment_id = ?', [payment.id]);
        if (existingSess) {
          return { payment, session: mapSession(existingSess) };
        }
      }

      const plan = await this.getPlan(payment.planId);
      if (!plan) throw new Error('Plano associado à cobrança não encontrado.');

      const now = new Date();
      const nowIso = now.toISOString();
      await sql.run('UPDATE payments SET status = ?, webhook_verified = ?, approved_at = ? WHERE id = ?', [
        PaymentStatus.APPROVED,
        webhookVerified ? 1 : 0,
        nowIso,
        payment.id,
      ]);

      // Extend existing active session for this MAC or create a fresh one
      const currentActive = await this.getActiveSessionForMac(payment.routerId, payment.macAddress);
      if (currentActive) {
        await sql.run('UPDATE sessions SET status = ? WHERE id = ?', [SessionStatus.TERMINATED, currentActive.id]);
      }

      const baseStartMs =
        currentActive && Date.parse(currentActive.expiresAt) > now.getTime() && currentActive.paymentId !== null
          ? Date.parse(currentActive.expiresAt)
          : now.getTime();
      const totalSeconds =
        Math.max(0, Math.round((baseStartMs - now.getTime()) / 1000)) + plan.durationSeconds;
      const expIso = new Date(now.getTime() + totalSeconds * 1000).toISOString();

      const sessionId = `sess_${crypto.randomBytes(8).toString('hex')}`;
      const authToken = crypto.randomBytes(16).toString('hex');
      await sql.run(
        `INSERT INTO sessions (id, router_id, mac_address, customer_id, plan_id, plan_name, payment_id, auth_token, status, down_kbps, up_kbps, duration_seconds, started_at, expires_at, synced_to_router_at, bytes_down, bytes_up)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 0, 0)`,
        [
          sessionId,
          payment.routerId,
          payment.macAddress,
          payment.customerId,
          plan.id,
          plan.name,
          payment.id,
          authToken,
          SessionStatus.ACTIVE,
          plan.downKbps,
          plan.upKbps,
          totalSeconds,
          nowIso,
          expIso,
        ],
      );

      const updatedPayment = (await this.getPayment(payment.id))!;
      const sessionRow = await sql.queryOne('SELECT * FROM sessions WHERE id = ?', [sessionId]);
      return { payment: updatedPayment, session: mapSession(sessionRow!) };
    },

    async getActiveSessionForMac(routerId: string, macAddress: string): Promise<SessionRecord | null> {
      await this.expireOverdueSessions();
      const mac = normalizeMac(macAddress);
      if (!mac) return null;
      const nowIso = new Date().toISOString();
      const row = await sql.queryOne(
        'SELECT * FROM sessions WHERE router_id = ? AND mac_address = ? AND status = ? AND expires_at > ? ORDER BY expires_at DESC LIMIT 1',
        [routerId, mac, SessionStatus.ACTIVE, nowIso],
      );
      return row ? mapSession(row) : null;
    },

    async terminateSession(sessionId: string): Promise<void> {
      await sql.run('UPDATE sessions SET status = ? WHERE id = ?', [SessionStatus.TERMINATED, sessionId]);
    },

    async expireOverdueSessions(): Promise<number> {
      const nowIso = new Date().toISOString();
      return sql.run('UPDATE sessions SET status = ? WHERE status = ? AND expires_at <= ?', [
        SessionStatus.EXPIRED,
        SessionStatus.ACTIVE,
        nowIso,
      ]);
    },

    async listRecentSessions(limit = 30): Promise<SessionRecord[]> {
      await this.expireOverdueSessions();
      const rows = await sql.queryAll('SELECT * FROM sessions ORDER BY started_at DESC LIMIT ?', [limit]);
      return rows.map(mapSession);
    },

    async listRecentPayments(limit = 30): Promise<PaymentRecord[]> {
      const rows = await sql.queryAll('SELECT * FROM payments ORDER BY created_at DESC LIMIT ?', [limit]);
      return rows.map(mapPayment);
    },

    async saveFirmwareInspection(report: FirmwareInspectionReport): Promise<string> {
      const id = `fw_${crypto.randomBytes(6).toString('hex')}`;
      await sql.run(
        `INSERT INTO firmware_inspections (id, filename, size_bytes, sha256, brick_risk, report_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [id, report.filename, report.sizeBytes, report.sha256, report.brickRisk, JSON.stringify(report), new Date().toISOString()],
      );
      return id;
    },

    async listFirmwareInspections(limit = 15) {
      const rows = await sql.queryAll<{ id: string; created_at: string; report_json: string }>(
        'SELECT id, created_at, report_json FROM firmware_inspections ORDER BY created_at DESC LIMIT ?',
        [limit],
      );
      return rows.map((r) => ({
        id: String(r.id),
        createdAt: String(r.created_at),
        report: JSON.parse(String(r.report_json)) as FirmwareInspectionReport,
      }));
    },

    async getDashboardMetrics() {
      await this.expireOverdueSessions();
      const nowIso = new Date().toISOString();
      const onlineThreshold = new Date(Date.now() - 120_000).toISOString();

      const activeRow = await sql.queryOne<{ cnt: number }>(
        'SELECT COUNT(*) AS cnt FROM sessions WHERE status = ? AND expires_at > ?',
        [SessionStatus.ACTIVE, nowIso],
      );
      const totalRoutersRow = await sql.queryOne<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM routers');
      const onlineRoutersRow = await sql.queryOne<{ cnt: number }>(
        'SELECT COUNT(*) AS cnt FROM routers WHERE last_seen_at IS NOT NULL AND last_seen_at >= ?',
        [onlineThreshold],
      );
      const revRow = await sql.queryOne<{ total: number | null; cnt: number }>(
        'SELECT COALESCE(SUM(amount_cents), 0) AS total, COUNT(*) AS cnt FROM payments WHERE status = ?',
        [PaymentStatus.APPROVED],
      );
      const trialsRow = await sql.queryOne<{ cnt: number }>(
        'SELECT COUNT(*) AS cnt FROM customers WHERE trial_used_at IS NOT NULL',
      );
      const fwRow = await sql.queryOne<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM firmware_inspections');

      return {
        activeSessions: Number(activeRow?.cnt ?? 0),
        onlineRouters: Number(onlineRoutersRow?.cnt ?? 0),
        totalRouters: Number(totalRoutersRow?.cnt ?? 0),
        approvedRevenueCents: Number(revRow?.total ?? 0),
        approvedPaymentsCount: Number(revRow?.cnt ?? 0),
        trialsUsedCount: Number(trialsRow?.cnt ?? 0),
        inspectedFirmwaresCount: Number(fwRow?.cnt ?? 0),
      };
    },
  };
}
