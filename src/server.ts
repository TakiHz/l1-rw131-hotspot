import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import { URL } from 'node:url';
import zlib from 'node:zlib';
import {
  createSignedAdminToken,
  normalizeMac,
  verifyMercadoPagoWebhookSignature,
  verifyRouterHmacRequest,
  verifySignedAdminToken,
} from './crypto-auth.ts';
import { createHotspotStore, type HotspotStore } from './db.ts';
import { buildL1Rw131TrxImage, inspectFirmwareBinary } from './forensics.ts';
import { createPixCharge, fetchMercadoPagoPaymentStatus } from './mercadopago.ts';
import { VirtualL1Rw131Router } from './simulator.ts';
import type { RouterSyncRequest } from './types.ts';
import { renderAdminConsoleHtml } from './ui/admin.ts';
import { renderCaptivePortalHtml } from './ui/portal.ts';
import { renderRouterLocalAdminHtml } from './ui/router-local.ts';

const ADMIN_SESSION_SECRET = process.env.ADMIN_SESSION_SECRET || 'l1rw131_admin_session_secret_2026';
const ROUTER_LOCAL_SECRET = process.env.ROUTER_LOCAL_SECRET || 'l1rw131_local_192_168_1_1_secret';

function parseCookies(req: IncomingMessage): Record<string, string> {
  const header = req.headers.cookie || '';
  const out: Record<string, string> = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return out;
}

async function readRawBody(req: IncomingMessage, maxBytes = 4 * 1024 * 1024): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > maxBytes) {
      throw new Error('PAYLOAD_TOO_LARGE');
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks);
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function sendHtml(res: ServerResponse, status: number, html: string): void {
  res.writeHead(status, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(html);
}

export function buildReferenceHotspotFirmwareBin(): Buffer {
  // Represents the compiled MIPS32 eCos + BearSSL + Hotspot C module + gzipped 192.168.1.1 UI (~1.26 MB realistic footprint)
  const embeddedUiCompressed = zlib.gzipSync(
    Buffer.from('<!doctype html><title>L1-RW131 192.168.1.1</title><main>Hotspot Admin</main>', 'utf8'),
  );
  const kernelStub = Buffer.alloc(780 * 1024, 0x42);
  kernelStub.write('BCM5356_MIPS74K_WL_STA_AP_DRIVER_BEARSSL_TLS12_HMAC_SHA256', 0, 'ascii');
  const rootfsStub = Buffer.concat([
    embeddedUiCompressed,
    Buffer.from('L1RW131_HOTSPOT_AGENT_V1_RENDER_HTTPS_SYNC', 'ascii'),
    Buffer.alloc(480 * 1024, 0x55),
  ]);
  return buildL1Rw131TrxImage({
    hwId: 'L1-RW131-V1',
    fwVersion: 'HOTSPOT_V1.0.0',
    osSignature: 'eCos',
    kernelPayload: kernelStub,
    rootfsPayload: rootfsStub,
  });
}

export interface AppServerInstance {
  server: http.Server;
  store: HotspotStore;
  simulator: VirtualL1Rw131Router;
  close(): Promise<void>;
}

export async function createHotspotAppServer(options?: {
  databaseUrl?: string;
  sqlitePath?: string;
  enableSimulatorLoop?: boolean;
}): Promise<AppServerInstance> {
  const store = createHotspotStore({
    databaseUrl: options?.databaseUrl,
    sqlitePath: options?.sqlitePath,
  });
  await store.init();

  const defaultRouter = (await store.getRouter('L1-RW131-01'))!;
  const simulator = new VirtualL1Rw131Router({
    routerId: defaultRouter.id,
    secretKey: defaultRouter.secretKey,
  });

  const isAdminAuth = (req: IncomingMessage): boolean => {
    const cookies = parseCookies(req);
    if (cookies.l1_admin_token && verifySignedAdminToken(ADMIN_SESSION_SECRET, cookies.l1_admin_token).valid) {
      return true;
    }
    const auth = req.headers.authorization || '';
    if (auth.startsWith('Bearer ')) {
      return verifySignedAdminToken(ADMIN_SESSION_SECRET, auth.slice(7).trim()).valid;
    }
    return false;
  };

  const isLocalRouterAuth = (req: IncomingMessage): boolean => {
    const cookies = parseCookies(req);
    return Boolean(
      cookies.l1_router_local && verifySignedAdminToken(ROUTER_LOCAL_SECRET, cookies.l1_router_local).valid,
    );
  };

  const getPublicBaseUrl = (req: IncomingMessage): string => {
    if (process.env.RENDER_EXTERNAL_URL) return process.env.RENDER_EXTERNAL_URL.replace(/\/$/, '');
    const proto = (req.headers['x-forwarded-proto'] as string) || 'http';
    const host = req.headers.host || '127.0.0.1:3000';
    return `${proto}://${host}`;
  };

  const server = http.createServer(async (req, res) => {
    try {
      const base = getPublicBaseUrl(req);
      const url = new URL(req.url || '/', base);
      const pathName = url.pathname;
      const method = (req.method || 'GET').toUpperCase();

      // OS Captive Portal Detection endpoints (Android, iOS/macOS, Windows NCSI)
      if (
        pathName === '/generate_204' ||
        pathName === '/gen_204' ||
        pathName === '/hotspot-detect.html' ||
        pathName === '/ncsi.txt' ||
        pathName === '/connecttest.txt'
      ) {
        const mac = normalizeMac(url.searchParams.get('mac') || 'AA:BB:CC:11:22:33') || 'AA:BB:CC:11:22:33';
        res.writeHead(302, { Location: `${base}/?router_id=L1-RW131-01&mac=${encodeURIComponent(mac)}` });
        res.end();
        return;
      }

      // Crisp inline SVG favicon so browsers log 0 console 404 errors
      if (pathName === '/favicon.ico' && method === 'GET') {
        const svg =
          '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#047857" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h.01"/><path d="M2 8.82a15 15 0 0 1 20 0"/><path d="M5 12.859a10 10 0 0 1 14 0"/><path d="M8.5 16.429a5 5 0 0 1 7 0"/></svg>';
        res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'public, max-age=86400' });
        res.end(svg);
        return;
      }

      // Healthcheck for Render.com
      if (pathName === '/api/health' && method === 'GET') {
        const metrics = await store.getDashboardMetrics();
        sendJson(res, 200, {
          status: 'ok',
          service: 'l1-rw131-hotspot',
          storageEngine: store.engine,
          targetHardware: 'Link One L1-RW131 (Broadcom BCM5356 / 2MB 25Q16 / 16MB RAM)',
          metrics,
          timestamp: new Date().toISOString(),
        });
        return;
      }

      // Captive Portal Main View
      if (pathName === '/' && method === 'GET') {
        const routerId = url.searchParams.get('router_id') || 'L1-RW131-01';
        const mac = normalizeMac(url.searchParams.get('mac') || 'AA:BB:CC:11:22:33') || 'AA:BB:CC:11:22:33';
        const router = (await store.getRouter(routerId)) || (await store.getRouter('L1-RW131-01'))!;
        simulator.attachClient(mac);

        const plans = await store.listPlans(true);
        const activeSession = await store.getActiveSessionForMac(router.id, mac);
        const eligibility = await store.checkTrialEligibility(mac, '');
        const portalTitle = (await store.getSetting('portal_title')) || 'Link One Wi-Fi Express';
        const mpToken = (await store.getSetting('mp_access_token')) || process.env.MP_ACCESS_TOKEN || '';

        sendHtml(
          res,
          200,
          renderCaptivePortalHtml({
            portalTitle,
            router,
            clientMac: mac,
            plans,
            activeSession,
            trialEligible: eligibility.eligible,
            sandboxMode: !mpToken,
          }),
        );
        return;
      }

      // Portal Live Session Status
      if (pathName === '/api/portal/status' && method === 'GET') {
        const routerId = url.searchParams.get('router_id') || 'L1-RW131-01';
        const mac = normalizeMac(url.searchParams.get('mac') || '') || 'AA:BB:CC:11:22:33';
        const activeSession = await store.getActiveSessionForMac(routerId, mac);
        sendJson(res, 200, { routerId, mac, activeSession });
        return;
      }

      // Portal Free 2-Minute Trial Activation
      if (pathName === '/api/portal/trial' && method === 'POST') {
        const raw = await readRawBody(req);
        const body = JSON.parse(raw.toString('utf8') || '{}') as {
          routerId?: string;
          macAddress?: string;
          deviceHash?: string;
          name?: string;
        };
        const routerId = body.routerId || 'L1-RW131-01';
        const mac = normalizeMac(body.macAddress || '');
        if (!mac) {
          sendJson(res, 400, { error: 'Endereço MAC do cliente inválido.' });
          return;
        }
        try {
          const session = await store.activateFreeTrial({
            routerId,
            macAddress: mac,
            deviceHash: body.deviceHash || 'unknown',
            customerName: body.name,
          });
          await simulator.syncOnceWithRender();
          sendJson(res, 201, { session });
        } catch (err) {
          sendJson(res, 409, { error: (err as Error).message });
        }
        return;
      }

      // Portal Create Pix Charge
      if (pathName === '/api/portal/checkout-pix' && method === 'POST') {
        const raw = await readRawBody(req);
        const body = JSON.parse(raw.toString('utf8') || '{}') as {
          routerId?: string;
          macAddress?: string;
          planId?: string;
          deviceHash?: string;
          name?: string;
          email?: string;
        };
        const routerId = body.routerId || 'L1-RW131-01';
        const mac = normalizeMac(body.macAddress || '');
        if (!mac || !body.planId) {
          sendJson(res, 400, { error: 'Informe MAC válido e plano selecionado.' });
          return;
        }
        const plan = await store.getPlan(body.planId);
        if (!plan || !plan.active || plan.isFreeTrial) {
          sendJson(res, 400, { error: 'Plano comercial inválido para cobrança Pix.' });
          return;
        }
        const customer = await store.findOrCreateCustomer({
          macAddress: mac,
          deviceHash: body.deviceHash || 'unknown',
          name: body.name,
          email: body.email,
        });

        const paymentInternalId = `pay_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
        const mpToken = (await store.getSetting('mp_access_token')) || process.env.MP_ACCESS_TOKEN || '';
        const pix = await createPixCharge({
          paymentInternalId,
          amountCents: plan.priceCents,
          description: `Wi-Fi ${plan.name} (${mac})`,
          payerEmail: customer.email,
          payerName: customer.name,
          notificationUrl: `${base}/api/webhooks/mercadopago`,
          mpAccessToken: mpToken,
        });

        const payment = await store.createPendingPayment({
          id: paymentInternalId,
          mpPaymentId: pix.mpPaymentId,
          providerMode: pix.providerMode,
          routerId,
          macAddress: mac,
          customerId: customer.id,
          planId: plan.id,
          amountCents: plan.priceCents,
          qrCodePayload: pix.qrCodePayload,
          qrCodeSvgOrBase64: pix.qrCodeSvgOrBase64,
        });

        sendJson(res, 201, { payment });
        return;
      }

      // Portal Check Payment Status (Read-only! Never approves payment from client browser!)
      if (pathName.startsWith('/api/portal/payment/') && method === 'GET') {
        const paymentId = decodeURIComponent(pathName.slice('/api/portal/payment/'.length));
        const payment = await store.getPayment(paymentId);
        if (!payment) {
          sendJson(res, 404, { error: 'Cobrança não encontrada.' });
          return;
        }
        const session =
          payment.status === 'approved' ? await store.getActiveSessionForMac(payment.routerId, payment.macAddress) : null;
        sendJson(res, 200, { payment, session });
        return;
      }

      // Mercado Pago Server-to-Server Webhook
      if (pathName === '/api/webhooks/mercadopago' && method === 'POST') {
        const raw = await readRawBody(req);
        const body = JSON.parse(raw.toString('utf8') || '{}') as {
          type?: string;
          action?: string;
          data?: { id?: string | number };
        };
        const mpId = String(body.data?.id || url.searchParams.get('data.id') || '');
        if (!mpId) {
          sendJson(res, 400, { error: 'Missing Mercado Pago data.id' });
          return;
        }

        const webhookSecret = (await store.getSetting('mp_webhook_secret')) || process.env.MP_WEBHOOK_SECRET || '';
        if (webhookSecret) {
          const validSig = verifyMercadoPagoWebhookSignature({
            webhookSecret,
            xSignatureHeader: String(req.headers['x-signature'] || ''),
            xRequestIdHeader: String(req.headers['x-request-id'] || ''),
            dataId: mpId,
          });
          if (!validSig) {
            sendJson(res, 401, { error: 'Assinatura x-signature do webhook Mercado Pago inválida.' });
            return;
          }
        }

        const mpToken = (await store.getSetting('mp_access_token')) || process.env.MP_ACCESS_TOKEN || '';
        if (!mpToken) {
          sendJson(res, 503, { error: 'MP_ACCESS_TOKEN não configurado para consulta oficial de pagamento.' });
          return;
        }

        const verified = await fetchMercadoPagoPaymentStatus(mpId, mpToken);
        if (verified.approved) {
          const payment =
            (await store.getPaymentByMpId(mpId)) ||
            (verified.externalReference ? await store.getPayment(verified.externalReference) : null);
          if (payment) {
            await store.approvePaymentAndGrantSession(payment.id, true);
            await simulator.syncOnceWithRender();
          }
        }
        sendJson(res, 200, { received: true, mpStatus: verified.status });
        return;
      }

      // Router <-> Render Cryptographic HTTPS Sync Endpoint (BearSSL + HMAC-SHA256)
      if (pathName === '/api/v1/router/sync' && method === 'POST') {
        const rawBuf = await readRawBody(req);
        const rawStr = rawBuf.toString('utf8');
        const routerId = String(req.headers['x-router-id'] || '');
        const router = await store.getRouter(routerId);
        if (!router) {
          sendJson(res, 401, { error: 'UNKNOWN_ROUTER_ID' });
          return;
        }

        const authCheck = verifyRouterHmacRequest({
          secretKey: router.secretKey,
          routerId,
          timestampHeader: String(req.headers['x-router-timestamp'] || ''),
          nonceHeader: String(req.headers['x-router-nonce'] || ''),
          signatureHeader: String(req.headers['x-router-signature'] || ''),
          method: 'POST',
          pathName,
          rawBody: rawStr,
        });
        if (!authCheck.ok) {
          sendJson(res, 401, { error: 'ROUTER_AUTH_FAILED', reason: authCheck.reason });
          return;
        }

        const payload = JSON.parse(rawStr) as RouterSyncRequest;
        const result = await store.recordRouterSync({ ...payload, routerId });
        sendJson(res, 200, {
          ok: true,
          serverEpoch: Math.floor(Date.now() / 1000),
          routerId: result.router.id,
          rules: result.rules,
        });
        return;
      }

      // Download Reference L1RW131_HOTSPOT_V1.bin Image
      if (pathName === '/api/firmware/download-reference-bin' && method === 'GET') {
        const bin = buildReferenceHotspotFirmwareBin();
        res.writeHead(200, {
          'Content-Type': 'application/octet-stream',
          'Content-Disposition': 'attachment; filename="L1RW131_HOTSPOT_V1.bin"',
          'Content-Length': String(bin.length),
        });
        res.end(bin);
        return;
      }

      // Render Central Admin Console UI
      if (pathName === '/admin' && method === 'GET') {
        if (!isAdminAuth(req)) {
          sendHtml(res, 200, renderAdminConsoleHtml({ authenticated: false }));
          return;
        }
        const [metrics, plans, routers, sessions, payments, mpToken, portalTitle] = await Promise.all([
          store.getDashboardMetrics(),
          store.listPlans(false),
          store.listRouters(),
          store.listRecentSessions(25),
          store.listRecentPayments(25),
          store.getSetting('mp_access_token'),
          store.getSetting('portal_title'),
        ]);
        sendHtml(
          res,
          200,
          renderAdminConsoleHtml({
            authenticated: true,
            metrics,
            plans,
            routers,
            sessions,
            payments,
            mpConfigured: Boolean(mpToken || process.env.MP_ACCESS_TOKEN),
            portalTitle: portalTitle || 'Link One Wi-Fi Express',
          }),
        );
        return;
      }

      // Admin Login
      if (pathName === '/api/admin/login' && method === 'POST') {
        const raw = (await readRawBody(req)).toString('utf8');
        let username = '';
        let password = '';
        if ((req.headers['content-type'] || '').includes('application/json')) {
          const parsed = JSON.parse(raw || '{}') as { username?: string; password?: string };
          username = parsed.username || '';
          password = parsed.password || '';
        } else {
          const params = new URLSearchParams(raw);
          username = params.get('username') || '';
          password = params.get('password') || '';
        }

        const valid = await store.verifyAdminCredentials(username, password);
        if (!valid) {
          sendHtml(res, 401, renderAdminConsoleHtml({ authenticated: false }));
          return;
        }
        const token = createSignedAdminToken(ADMIN_SESSION_SECRET, username);
        res.writeHead(303, {
          'Set-Cookie': `l1_admin_token=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=43200`,
          Location: '/admin',
        });
        res.end();
        return;
      }

      // Protected Admin REST Endpoints
      if (pathName.startsWith('/api/admin/')) {
        if (!isAdminAuth(req)) {
          sendJson(res, 401, { error: 'ADMIN_AUTH_REQUIRED' });
          return;
        }

        if (pathName === '/api/admin/plans' && method === 'POST') {
          const body = JSON.parse((await readRawBody(req)).toString('utf8') || '{}') as {
            id?: string;
            name: string;
            priceCents: number;
            durationSeconds: number;
            downKbps?: number;
            upKbps?: number;
            description?: string;
          };
          const saved = await store.upsertPlan(body);
          sendJson(res, 200, { plan: saved });
          return;
        }

        if (pathName === '/api/admin/mercadopago-config' && method === 'POST') {
          const body = JSON.parse((await readRawBody(req)).toString('utf8') || '{}') as {
            mpAccessToken?: string;
            mpWebhookSecret?: string;
          };
          if (typeof body.mpAccessToken === 'string') {
            await store.setSetting('mp_access_token', body.mpAccessToken);
          }
          if (typeof body.mpWebhookSecret === 'string') {
            await store.setSetting('mp_webhook_secret', body.mpWebhookSecret);
          }
          sendJson(res, 200, { updated: true });
          return;
        }

        if (pathName.startsWith('/api/admin/payments/') && pathName.endsWith('/simulate-webhook') && method === 'POST') {
          const id = decodeURIComponent(
            pathName.slice('/api/admin/payments/'.length, pathName.length - '/simulate-webhook'.length),
          );
          const result = await store.approvePaymentAndGrantSession(id, true);
          await simulator.syncOnceWithRender();
          sendJson(res, 200, result);
          return;
        }

        if (pathName.startsWith('/api/admin/sessions/') && pathName.endsWith('/terminate') && method === 'POST') {
          const sid = decodeURIComponent(
            pathName.slice('/api/admin/sessions/'.length, pathName.length - '/terminate'.length),
          );
          await store.terminateSession(sid);
          await simulator.syncOnceWithRender();
          sendJson(res, 200, { terminated: true });
          return;
        }

        if (pathName === '/api/admin/forensics/inspect' && method === 'POST') {
          const filename = url.searchParams.get('filename') || 'uploaded_firmware.bin';
          const buf = await readRawBody(req, 8 * 1024 * 1024);
          const report = inspectFirmwareBinary(buf, filename);
          const inspectionId = await store.saveFirmwareInspection(report);
          sendJson(res, 200, { inspectionId, report });
          return;
        }

        if (pathName === '/api/admin/forensics/inspect-reference' && method === 'POST') {
          const refBin = buildReferenceHotspotFirmwareBin();
          const report = inspectFirmwareBinary(refBin, 'L1RW131_HOTSPOT_V1.bin');
          const inspectionId = await store.saveFirmwareInspection(report);
          sendJson(res, 200, { inspectionId, report });
          return;
        }
      }

      // Local Router 192.168.1.1 Panel Preview & Simulator Endpoints
      if (pathName === '/router-ui' && method === 'GET') {
        sendHtml(res, 200, renderRouterLocalAdminHtml(simulator.getState(), isLocalRouterAuth(req)));
        return;
      }

      if (pathName === '/api/router-local/login' && method === 'POST') {
        const raw = (await readRawBody(req)).toString('utf8');
        const params = new URLSearchParams(raw);
        const u = params.get('username') || '';
        const p = params.get('password') || '';
        if (!simulator.verifyLocalAdmin(u, p)) {
          sendHtml(res, 401, renderRouterLocalAdminHtml(simulator.getState(), false));
          return;
        }
        const token = createSignedAdminToken(ROUTER_LOCAL_SECRET, u);
        res.writeHead(303, {
          'Set-Cookie': `l1_router_local=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=21600`,
          Location: '/router-ui',
        });
        res.end();
        return;
      }

      if (pathName.startsWith('/api/router-local/')) {
        if (!isLocalRouterAuth(req)) {
          sendJson(res, 401, { error: 'LOCAL_ROUTER_AUTH_REQUIRED' });
          return;
        }

        if (pathName === '/api/router-local/scan' && method === 'GET') {
          sendJson(res, 200, { networks: simulator.scanWifi() });
          return;
        }

        if (pathName === '/api/router-local/config' && method === 'POST') {
          const body = JSON.parse((await readRawBody(req)).toString('utf8') || '{}') as {
            wanSsid?: string;
            wanPassword?: string;
            apSsid?: string;
            apOpen?: boolean;
          };
          const state = simulator.updateRepeaterConfig(body);
          await store.upsertRouter({
            id: state.routerId,
            wanSsid: state.wanSsid,
            apSsid: state.apSsid,
            lanIp: state.lanIp,
          });
          await simulator.syncOnceWithRender();
          sendJson(res, 200, { state });
          return;
        }

        if (pathName === '/api/router-local/restart-wifi' && method === 'POST') {
          const state = simulator.softRestartWireless();
          await simulator.syncOnceWithRender();
          sendJson(res, 200, { state });
          return;
        }

        if (pathName === '/api/router-local/flash' && method === 'POST') {
          const filename = url.searchParams.get('filename') || 'L1RW131_HOTSPOT_V1.bin';
          const buf = await readRawBody(req, 8 * 1024 * 1024);
          const outcome = simulator.validateAndSimulateFlash(buf, filename);
          await store.saveFirmwareInspection(outcome.report);
          await simulator.syncOnceWithRender();
          sendJson(res, outcome.accepted ? 200 : 422, outcome);
          return;
        }
      }

      sendJson(res, 404, { error: 'NOT_FOUND', path: pathName });
    } catch (err) {
      const msg = (err as Error).message || 'INTERNAL_ERROR';
      const code = msg === 'PAYLOAD_TOO_LARGE' ? 413 : 500;
      sendJson(res, code, { error: msg });
    }
  });

  if (options?.enableSimulatorLoop !== false) {
    server.on('listening', () => {
      const addr = server.address();
      if (addr && typeof addr === 'object') {
        simulator.setRenderEndpoint(`http://127.0.0.1:${addr.port}`);
        void simulator.syncOnceWithRender();
        simulator.startBackgroundLoop(4500);
      }
    });
  }

  return {
    server,
    store,
    simulator,
    async close() {
      simulator.stopBackgroundLoop();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await store.close();
    },
  };
}

// Entrypoint when executed directly (`npm start`)
if (import.meta.url === `file:///${process.argv[1]?.replace(/\\/g, '/')}` || process.argv[1]?.endsWith('server.ts')) {
  const port = Number.parseInt(process.env.PORT || '3000', 10);
  createHotspotAppServer().then((app) => {
    app.server.listen(port, '0.0.0.0', () => {
      console.log(`[l1-rw131-hotspot] Listening on http://0.0.0.0:${port} (storage=${app.store.engine})`);
    });

    const shutdown = async () => {
      await app.close();
      process.exit(0);
    };
    process.on('SIGTERM', () => void shutdown());
    process.on('SIGINT', () => void shutdown());
  });
}
