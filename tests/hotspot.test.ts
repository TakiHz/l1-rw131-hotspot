import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import { computeRouterHmac } from '../src/crypto-auth.ts';
import { inspectFirmwareBinary } from '../src/forensics.ts';
import { buildReferenceHotspotFirmwareBin, createHotspotAppServer } from '../src/server.ts';
import { MAX_SAFE_FIRMWARE_BYTES } from '../src/types.ts';

test('Link One L1-RW131 Hotspot — End-to-End Cloud, Security, Pix & 25Q16 Forensics Suite', async (t) => {
  const app = await createHotspotAppServer({
    databaseUrl: '',
    sqlitePath: ':memory:',
    enableSimulatorLoop: false,
  });

  await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', () => resolve()));
  const port = (app.server.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}`;
  app.simulator.setRenderEndpoint(baseUrl);

  t.after(async () => {
    await app.close();
  });

  await t.test('1. OS Captive Portal probes redirect (HTTP 302) to Render Captive Portal', async () => {
    const res = await fetch(`${baseUrl}/generate_204?mac=aa-bb-cc-44-55-66`, { redirect: 'manual' });
    assert.equal(res.status, 302);
    const loc = res.headers.get('location') || '';
    assert.match(loc, /router_id=L1-RW131-01/);
    assert.match(loc, /AA%3ABB%3ACC%3A44%3A55%3A66/);
  });

  await t.test('2. Free 2-minute trial enforces 120s TTL, rate limit (1024 kbps) and blocks reuse', async () => {
    const mac = '10:20:30:40:50:60';
    const r1 = await fetch(`${baseUrl}/api/portal/trial`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        routerId: 'L1-RW131-01',
        macAddress: mac,
        deviceHash: 'fp_test_device_001',
        name: 'Cliente Teste',
      }),
    });
    assert.equal(r1.status, 201);
    const d1 = (await r1.json()) as { session: { durationSeconds: number; downKbps: number } };
    assert.equal(d1.session.durationSeconds, 120);
    assert.equal(d1.session.downKbps, 1024);

    // Second attempt with same MAC must be rejected (409)
    const r2 = await fetch(`${baseUrl}/api/portal/trial`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        routerId: 'L1-RW131-01',
        macAddress: mac,
        deviceHash: 'fp_other_hash_999',
      }),
    });
    assert.equal(r2.status, 409);

    // Attempt with different MAC but same device fingerprint must also be rejected (409)
    const r3 = await fetch(`${baseUrl}/api/portal/trial`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        routerId: 'L1-RW131-01',
        macAddress: '10:20:30:40:50:99',
        deviceHash: 'fp_test_device_001',
      }),
    });
    assert.equal(r3.status, 409);
  });

  await t.test('3. Paid Pix checkout (R$ 10 / 1h) stays pending until server-side webhook approval & syncs to router', async () => {
    const mac = 'AA:BB:CC:77:88:99';
    const checkoutRes = await fetch(`${baseUrl}/api/portal/checkout-pix`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        routerId: 'L1-RW131-01',
        macAddress: mac,
        planId: 'plan_1h_10brl',
        deviceHash: 'fp_paid_customer',
        name: 'Cliente Pix',
        email: 'pix@cliente.com.br',
      }),
    });
    assert.equal(checkoutRes.status, 201);
    const { payment } = (await checkoutRes.json()) as {
      payment: { id: string; amountCents: number; status: string; qrCodePayload: string };
    };
    assert.equal(payment.amountCents, 1000);
    assert.equal(payment.status, 'pending');
    assert.match(payment.qrCodePayload, /^000201/);

    // Browser polling before server confirmation must NEVER grant a session
    const pollBefore = await fetch(`${baseUrl}/api/portal/payment/${payment.id}`);
    const pollBeforeData = (await pollBefore.json()) as { payment: { status: string }; session: unknown };
    assert.equal(pollBeforeData.payment.status, 'pending');
    assert.equal(pollBeforeData.session, null);

    // Authenticate as admin on Render server and confirm server-side webhook
    const loginRes = await fetch(`${baseUrl}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'linkone131' }),
      redirect: 'manual',
    });
    assert.equal(loginRes.status, 303);
    const cookie = (loginRes.headers.get('set-cookie') || '').split(';')[0]!;

    const approveRes = await fetch(`${baseUrl}/api/admin/payments/${payment.id}/simulate-webhook`, {
      method: 'POST',
      headers: { Cookie: cookie },
    });
    assert.equal(approveRes.status, 200);

    // Verify Virtual L1-RW131 Router received the authorization via HMAC-SHA256 sync
    const routerState = app.simulator.getState();
    const syncedClient = routerState.clients.find((c) => c.mac === mac);
    assert.ok(syncedClient, 'Client must be present on L1-RW131 state table');
    assert.equal(syncedClient.authorized, true);
    assert.equal(syncedClient.dnsInterceptActive, false);
    assert.equal(syncedClient.downKbps, 15000);
  });

  await t.test('4. Router /api/v1/router/sync enforces HMAC-SHA256 integrity and blocks replay attacks', async () => {
    const router = (await app.store.getRouter('L1-RW131-01'))!;
    const bodyStr = JSON.stringify({
      routerId: router.id,
      hwModel: 'Link One L1-RW131',
      soc: 'Broadcom BCM5356',
      fwVersion: 'L1RW131_HOTSPOT_V1',
      wanSsid: 'Origem',
      wanConnected: true,
      apSsid: 'Hotspot',
      apOpen: true,
      lanIp: '192.168.1.1',
      uptimeSeconds: 120,
      freeRamBytes: 9000000,
      connectedClients: [],
    });
    const ts = String(Math.floor(Date.now() / 1000));
    const nonce = crypto.randomBytes(12).toString('hex');
    const validSig = computeRouterHmac(router.secretKey, router.id, ts, nonce, 'POST', '/api/v1/router/sync', bodyStr);

    // First call succeeds
    const okRes = await fetch(`${baseUrl}/api/v1/router/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Router-Id': router.id,
        'X-Router-Timestamp': ts,
        'X-Router-Nonce': nonce,
        'X-Router-Signature': validSig,
      },
      body: bodyStr,
    });
    assert.equal(okRes.status, 200);

    // Replay with identical nonce must be blocked (401 REPLAY_DETECTED)
    const replayRes = await fetch(`${baseUrl}/api/v1/router/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Router-Id': router.id,
        'X-Router-Timestamp': ts,
        'X-Router-Nonce': nonce,
        'X-Router-Signature': validSig,
      },
      body: bodyStr,
    });
    assert.equal(replayRes.status, 401);
    const replayBody = (await replayRes.json()) as { reason: string };
    assert.equal(replayBody.reason, 'REPLAY_DETECTED');
  });

  await t.test('5. Firmware Forensics & 2 MB 25Q16 Flash Guard accepts valid L1RW131_HOTSPOT_V1.bin and blocks >2MB or corrupt images', async () => {
    const validBin = buildReferenceHotspotFirmwareBin();
    const validReport = inspectFirmwareBinary(validBin, 'L1RW131_HOTSPOT_V1.bin');
    assert.equal(validReport.fits2MbFlash, true);
    assert.equal(validReport.broadcomTrxFound, true);
    assert.equal(validReport.trxCrcValid, true);
    assert.equal(validReport.detectedOs, 'Broadcom eCos RTOS');
    assert.equal(validReport.brickRisk, 'LOW');

    const flashValid = app.simulator.validateAndSimulateFlash(validBin, 'L1RW131_HOTSPOT_V1.bin');
    assert.equal(flashValid.accepted, true);

    // Corrupt a byte inside the TRX payload -> must fail CRC32 and trigger CRITICAL_BLOCK
    const corrupted = Buffer.from(validBin);
    corrupted[200] ^= 0xff;
    const corruptOutcome = app.simulator.validateAndSimulateFlash(corrupted, 'CORRUPT.bin');
    assert.equal(corruptOutcome.accepted, false);
    assert.equal(corruptOutcome.report.trxCrcValid, false);
    assert.equal(corruptOutcome.report.brickRisk, 'CRITICAL_BLOCK');

    // Oversized > 1.75 MB usable partition -> must block flash write
    const oversized = Buffer.alloc(MAX_SAFE_FIRMWARE_BYTES + 4096, 0xaa);
    const overOutcome = app.simulator.validateAndSimulateFlash(oversized, 'OVERSIZED.bin');
    assert.equal(overOutcome.accepted, false);
    assert.equal(overOutcome.report.fits2MbFlash, false);
    assert.equal(overOutcome.report.brickRisk, 'CRITICAL_BLOCK');
  });
});
