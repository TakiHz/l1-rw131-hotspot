import type { VirtualL1Rw131State } from '../simulator.ts';
import { escapeHtml, lucideIcon } from './icons.ts';

/**
 * Ultra-compact Local Router Admin UI (192.168.1.1) — mirrors the < 6 KB gzipped
 * HTML embedded inside firmware/webui/admin_192_168_1_1.html on the 2 MB 25Q16 SPI Flash.
 */
export function renderRouterLocalAdminHtml(state: VirtualL1Rw131State, authenticated: boolean): string {
  if (!authenticated) {
    return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Link One L1-RW131 — Autenticação (192.168.1.1)</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: #111318;
      color: #f3f4f6;
      min-height: 100dvh;
      display: grid;
      place-items: center;
      padding: 16px;
    }
    .login-card {
      width: 100%;
      max-width: 380px;
      background: #1a1d24;
      border: 1px solid rgba(255,255,255,0.1);
      border-radius: 14px;
      padding: 24px;
      display: flex;
      flex-direction: column;
      gap: 16px;
    }
    h1 { font-size: 1.0625rem; font-weight: 600; }
    p { font-size: 0.8125rem; color: #9ca3af; }
    label { font-size: 0.8125rem; color: #d1d5db; display: block; margin-bottom: 4px; }
    input {
      width: 100%;
      min-height: 40px;
      padding: 8px 12px;
      border-radius: 8px;
      border: 1px solid rgba(255,255,255,0.14);
      background: #111318;
      color: #ffffff;
      font-size: 0.875rem;
    }
    button {
      min-height: 42px;
      border-radius: 8px;
      border: none;
      background: #059669;
      color: #ffffff;
      font-weight: 500;
      font-size: 0.9375rem;
      cursor: pointer;
    }
    .hint { font-size: 0.75rem; color: #9ca3af; font-variant-numeric: tabular-nums; }
  </style>
</head>
<body>
  <main class="login-card">
    <div>
      <h1>Link One L1-RW131 (${escapeHtml(state.lanIp)})</h1>
      <p>Firmware ${escapeHtml(state.fwVersion)} • BCM5356 2MB Flash</p>
    </div>
    <form method="POST" action="/api/router-local/login" style="display:flex; flex-direction:column; gap:12px;">
      <div>
        <label for="r-user">Usuário administrativo</label>
        <input id="r-user" name="username" type="text" required value="admin" autocomplete="username">
      </div>
      <div>
        <label for="r-pass">Senha administrativa</label>
        <input id="r-pass" name="password" type="password" required value="admin131" autocomplete="current-password">
      </div>
      <button type="submit">Acessar equipamento</button>
    </form>
    <p class="hint">Credencial padrão do simulador embarcado: admin / admin131</p>
  </main>
</body>
</html>`;
  }

  const flashPct = Math.min(100, Math.round((state.flashUsedBytes / state.flashTotalBytes) * 100));
  const ramUsed = state.ramTotalBytes - state.ramFreeBytes;
  const ramPct = Math.min(100, Math.round((ramUsed / state.ramTotalBytes) * 100));

  const clientRows =
    state.clients.length === 0
      ? `<tr><td colspan="5">Nenhum cliente conectado ao AP aberto no momento.</td></tr>`
      : state.clients
          .map((c) => {
            const rem = c.authorized ? Math.max(0, c.expiresAtEpoch - Math.floor(Date.now() / 1000)) : 0;
            return `<tr>
              <th>${escapeHtml(c.mac)}</th>
              <td>${escapeHtml(c.ip)}</td>
              <td>${c.authorized ? 'Liberado (Render)' : 'Bloqueado (Captive DNS)'}</td>
              <td>${c.authorized ? `${c.downKbps} kbps` : 'Portal apenas'}</td>
              <td>${c.authorized ? `${rem}s` : '0s'}</td>
            </tr>`;
          })
          .join('');

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Painel Local ${escapeHtml(state.lanIp)} — Link One L1-RW131</title>
  <style>
    :root {
      --bg: #0f1115;
      --surface: #181b22;
      --border: rgba(255,255,255,0.09);
      --text: #f3f4f6;
      --muted: #9ca3af;
      --accent: #10b981;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: var(--bg);
      color: var(--text);
      padding: 16px;
      line-height: 1.45;
    }
    .wrap { max-width: 960px; margin: 0 auto; display: flex; flex-direction: column; gap: 12px; }
    .header {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 16px 20px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 12px;
    }
    .header h1 { font-size: 1.0625rem; font-weight: 600; }
    .header p { font-size: 0.8125rem; color: var(--muted); font-variant-numeric: tabular-nums; }
    .bento {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 6px;
    }
    @media (max-width: 720px) { .bento { grid-template-columns: 1fr; } }
    .card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 20px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .card h2 { font-size: 0.9375rem; font-weight: 600; display: flex; align-items: center; gap: 8px; }
    .meter {
      height: 8px;
      border-radius: 4px;
      background: rgba(255,255,255,0.08);
      overflow: hidden;
    }
    .meter > span { display: block; height: 100%; background: var(--accent); }
    .field { display: flex; flex-direction: column; gap: 4px; }
    .field label { font-size: 0.8125rem; color: var(--muted); }
    .field input, .field select {
      min-height: 38px;
      padding: 8px 10px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--bg);
      color: var(--text);
      font-size: 0.875rem;
    }
    .btn {
      min-height: 38px;
      padding: 8px 14px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: #252a34;
      color: var(--text);
      font-size: 0.875rem;
      font-weight: 500;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 8px;
    }
    .btn-save { background: #059669; border-color: transparent; color: #ffffff; }
    .table-wrapper { overflow-x: auto; container-type: inline-size; }
    table { width: 100%; border-collapse: collapse; font-size: 0.8125rem; font-variant-numeric: tabular-nums; }
    th, td { text-align: left; padding: 10px 8px; border-bottom: 1px solid var(--border); }
    thead th { color: var(--muted); font-weight: 500; }
    .msg { padding: 10px 14px; border-radius: 8px; background: rgba(16,185,129,0.14); color: #6ee7b7; font-size: 0.8125rem; }
    .msg[hidden] { display: none; }
  </style>
</head>
<body>
  <main class="wrap">
    <header class="header">
      <div>
        <h1>Link One L1-RW131 — Administração Local (${escapeHtml(state.lanIp)})</h1>
        <p>${escapeHtml(state.soc)} • Imagem ativa: ${escapeHtml(state.fwVersion)} • Sync Render: ${state.lastSyncOk ? 'Conectado via HTTPS' : 'Aguardando ciclo'}</p>
      </div>
      <div style="display:flex; gap:8px; flex-wrap:wrap;">
        <a class="btn" href="/" style="text-decoration:none;">Portal Cliente</a>
        <a class="btn" href="/admin" style="text-decoration:none;">Console Render</a>
      </div>
    </header>

    <div id="router-feedback" class="msg" role="status" hidden></div>

    <section class="bento" aria-label="Recursos físicos de memória">
      <article class="card">
        <h2>${lucideIcon('hard-drive', 18)} Memória Flash SPI 25Q16 (2 MB)</h2>
        <p style="font-size:0.8125rem; color:var(--muted); font-variant-numeric:tabular-nums;">
          Uso atual: ${(state.flashUsedBytes / 1024).toFixed(0)} KB de ${(state.flashTotalBytes / 1024).toFixed(0)} KB (${flashPct}%)
        </p>
        <div class="meter"><span style="width:${flashPct}%"></span></div>
      </article>
      <article class="card">
        <h2>${lucideIcon('cpu', 18)} Memória SDRAM (16 MB)</h2>
        <p style="font-size:0.8125rem; color:var(--muted); font-variant-numeric:tabular-nums;">
          Livre: ${(state.ramFreeBytes / 1024 / 1024).toFixed(2)} MB de 16.00 MB (${ramPct}% ocupado)
        </p>
        <div class="meter"><span style="width:${ramPct}%"></span></div>
      </article>
    </section>

    <section class="bento" aria-label="Configuração do repetidor e firmware">
      <article class="card">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
          <h2>${lucideIcon('wifi', 18)} Repetidor Wi-Fi (Cliente STA + AP Aberto)</h2>
          <button type="button" id="btn-scan-wifi" class="btn">${lucideIcon('refresh', 16)} Procurar redes</button>
        </div>
        <div class="field">
          <label for="scan-select">Redes 2.4 GHz encontradas no alcance</label>
          <select id="scan-select">
            <option value="${escapeHtml(state.wanSsid)}">${escapeHtml(state.wanSsid)} (conectada)</option>
          </select>
        </div>
        <div class="field">
          <label for="wan-ssid">SSID da rede de origem (com internet)</label>
          <input id="wan-ssid" type="text" value="${escapeHtml(state.wanSsid)}">
        </div>
        <div class="field">
          <label for="wan-pass">Senha WPA2 da rede de origem</label>
          <input id="wan-pass" type="password" placeholder="Manter senha atual">
        </div>
        <div class="field">
          <label for="ap-ssid">Nome da rede Wi-Fi aberta retransmitida (Hotspot)</label>
          <input id="ap-ssid" type="text" value="${escapeHtml(state.apSsid)}">
        </div>
        <div style="display:flex; gap:8px; flex-wrap:wrap; margin-top:4px;">
          <button type="button" id="btn-save-repeater" class="btn btn-save">Salvar configurações</button>
          <button type="button" id="btn-restart-wifi" class="btn">Reiniciar conexão Wi-Fi</button>
        </div>
      </article>

      <article class="card">
        <h2>${lucideIcon('upload', 18)} Atualização Segura de Firmware (.bin)</h2>
        <p style="font-size:0.8125rem; color:var(--muted);">
          Valida cabeçalho OEM/TRX, limite físico de 2 MB da 25Q16 e integridade CRC32 antes de gravar na memória Flash.
        </p>
        <div class="field">
          <label for="fw-file">Selecionar imagem L1RW131_HOTSPOT_V1.bin</label>
          <input id="fw-file" type="file" accept=".bin,.trx">
        </div>
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          <button type="button" id="btn-flash-fw" class="btn btn-save">Validar e atualizar firmware</button>
          <a class="btn" href="/api/firmware/download-reference-bin" style="text-decoration:none;">Baixar L1RW131_HOTSPOT_V1.bin</a>
        </div>
        <pre id="flash-result" style="font-size:0.75rem; color:var(--muted); white-space:pre-wrap; background:var(--bg); padding:10px; border-radius:8px;">Pronto para verificação pré-gravação.</pre>
      </article>
    </section>

    <section class="card" aria-labelledby="local-fw-table">
      <h2 id="local-fw-table">${lucideIcon('shield', 18)} Regras locais aplicadas no Firewall / DNS / QoS</h2>
      <div tabindex="0" role="region" aria-labelledby="local-fw-table" class="table-wrapper">
        <table>
          <thead>
            <tr>
              <th>MAC do dispositivo</th>
              <th>IP DHCP</th>
              <th>Estado Firewall</th>
              <th>Limite de banda</th>
              <th>TTL local</th>
            </tr>
          </thead>
          <tbody>
            ${clientRows}
          </tbody>
        </table>
      </div>
    </section>
  </main>

  <script>
    (() => {
      const fb = document.getElementById('router-feedback');
      function notify(msg) {
        fb.textContent = msg;
        fb.hidden = false;
      }

      document.getElementById('btn-scan-wifi').addEventListener('click', async () => {
        const res = await fetch('/api/router-local/scan');
        const data = await res.json();
        const sel = document.getElementById('scan-select');
        sel.innerHTML = '';
        for (const n of data.networks || []) {
          const opt = document.createElement('option');
          opt.value = n.ssid;
          opt.textContent = n.ssid + ' (' + n.rssi + ' dBm • Canal ' + n.channel + ' • ' + n.security + ')';
          sel.appendChild(opt);
        }
        if (data.networks && data.networks[0]) {
          document.getElementById('wan-ssid').value = data.networks[0].ssid;
        }
        notify('Varredura concluída: ' + (data.networks || []).length + ' redes 2.4 GHz encontradas.');
      });

      document.getElementById('scan-select').addEventListener('change', (e) => {
        document.getElementById('wan-ssid').value = e.target.value;
      });

      document.getElementById('btn-save-repeater').addEventListener('click', async () => {
        const res = await fetch('/api/router-local/config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            wanSsid: document.getElementById('wan-ssid').value,
            wanPassword: document.getElementById('wan-pass').value,
            apSsid: document.getElementById('ap-ssid').value,
            apOpen: true,
          }),
        });
        const data = await res.json();
        if (res.ok) notify('Configurações salvas na NVRAM: repetindo "' + data.state.wanSsid + '" para o SSID aberto "' + data.state.apSsid + '".');
      });

      document.getElementById('btn-restart-wifi').addEventListener('click', async () => {
        const res = await fetch('/api/router-local/restart-wifi', { method: 'POST' });
        if (res.ok) notify('Interface wl0 (Cliente STA) e wl0.1 (AP Aberto) reiniciadas sem reinstalar o firmware.');
      });

      document.getElementById('btn-flash-fw').addEventListener('click', async () => {
        const fileInput = document.getElementById('fw-file');
        const out = document.getElementById('flash-result');
        if (!fileInput.files || !fileInput.files[0]) {
          out.textContent = 'Selecione um arquivo .bin antes de iniciar.';
          return;
        }
        const f = fileInput.files[0];
        const buf = await f.arrayBuffer();
        const res = await fetch('/api/router-local/flash?filename=' + encodeURIComponent(f.name), {
          method: 'POST',
          headers: { 'Content-Type': 'application/octet-stream' },
          body: buf,
        });
        const data = await res.json();
        out.textContent = data.message + '\\nFormato: ' + data.report.oemHeaderType + '\\nSO: ' + data.report.detectedOs + '\\nRisco Brick: ' + data.report.brickRisk;
      });
    })();
  </script>
</body>
</html>`;
}
