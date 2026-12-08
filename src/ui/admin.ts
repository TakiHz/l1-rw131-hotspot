import type { PaymentRecord, PlanRecord, RouterRecord, SessionRecord } from '../types.ts';
import { escapeHtml, formatBrl, formatDurationLabel, lucideIcon } from './icons.ts';

export function renderAdminConsoleHtml(params: {
  authenticated: boolean;
  metrics?: {
    activeSessions: number;
    onlineRouters: number;
    totalRouters: number;
    approvedRevenueCents: number;
    approvedPaymentsCount: number;
    trialsUsedCount: number;
    inspectedFirmwaresCount: number;
  };
  plans?: PlanRecord[];
  routers?: RouterRecord[];
  sessions?: SessionRecord[];
  payments?: PaymentRecord[];
  mpConfigured?: boolean;
  portalTitle?: string;
}): string {
  if (!params.authenticated) {
    return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Console Central Render — Link One Hotspot</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: #f5f5f7;
      color: #111318;
      min-height: 100dvh;
      display: grid;
      place-items: center;
      padding: 16px;
    }
    .card {
      width: 100%;
      max-width: 400px;
      background: #ffffff;
      border: 1px solid rgba(17,19,24,0.08);
      border-radius: 16px;
      padding: 24px;
      display: flex;
      flex-direction: column;
      gap: 16px;
    }
    h1 { font-size: 1.125rem; font-weight: 600; }
    p { font-size: 0.8125rem; color: #4a505c; }
    label { font-size: 0.8125rem; font-weight: 500; color: #4a505c; display: block; margin-bottom: 4px; }
    input {
      width: 100%;
      min-height: 40px;
      padding: 8px 12px;
      border-radius: 8px;
      border: 1px solid rgba(17,19,24,0.12);
      background: #f5f5f7;
      font-size: 0.875rem;
    }
    button {
      min-height: 42px;
      border-radius: 10px;
      border: none;
      background: #111318;
      color: #ffffff;
      font-weight: 500;
      font-size: 0.9375rem;
      cursor: pointer;
    }
  </style>
</head>
<body>
  <main class="card">
    <div>
      <h1>Console Central Render.com</h1>
      <p>Gerenciamento comercial de planos Pix, roteadores L1-RW131 e forense .bin</p>
    </div>
    <form method="POST" action="/api/admin/login" style="display:flex; flex-direction:column; gap:12px;">
      <div>
        <label for="adm-user">Usuário</label>
        <input id="adm-user" name="username" type="text" required value="admin" autocomplete="username">
      </div>
      <div>
        <label for="adm-pass">Senha</label>
        <input id="adm-pass" name="password" type="password" required value="linkone131" autocomplete="current-password">
      </div>
      <button type="submit">Entrar no Console</button>
    </form>
    <p style="font-size:0.75rem; color:#6e7582;">Credencial inicial: admin / linkone131</p>
  </main>
</body>
</html>`;
  }

  const m = params.metrics!;
  const plansRows = (params.plans || [])
    .map(
      (p) => `<tr>
        <th>${escapeHtml(p.name)}</th>
        <td>${escapeHtml(formatBrl(p.priceCents))}</td>
        <td>${escapeHtml(formatDurationLabel(p.durationSeconds))}</td>
        <td>${(p.downKbps / 1000).toFixed(1)} Mbps / ${(p.upKbps / 1000).toFixed(1)} Mbps</td>
        <td>${p.isFreeTrial ? 'Teste 2 min' : 'Pix Pago'}</td>
        <td>
          <button type="button" class="btn-sm" data-edit-plan='${escapeHtml(JSON.stringify(p))}'>Editar</button>
        </td>
      </tr>`,
    )
    .join('');

  const paymentsRows =
    (params.payments || []).length === 0
      ? `<tr><td colspan="6">Nenhuma cobrança Pix registrada até o momento.</td></tr>`
      : (params.payments || [])
          .map(
            (pay) => `<tr>
              <th>${escapeHtml(pay.id.slice(0, 14))}</th>
              <td>${escapeHtml(pay.macAddress)}</td>
              <td>${escapeHtml(formatBrl(pay.amountCents))}</td>
              <td>${pay.status === 'approved' ? 'Aprovado (Webhook)' : 'Aguardando Pix'}</td>
              <td>${pay.providerMode === 'mercadopago_live' ? 'Mercado Pago Live' : 'Sandbox Server'}</td>
              <td>
                ${
                  pay.status === 'pending'
                    ? `<button type="button" class="btn-sm btn-approve" data-approve-pix="${escapeHtml(pay.id)}">Simular Webhook Pix</button>`
                    : 'Confirmado'
                }
              </td>
            </tr>`,
          )
          .join('');

  const sessionsRows =
    (params.sessions || []).length === 0
      ? `<tr><td colspan="6">Nenhuma sessão registrada ainda.</td></tr>`
      : (params.sessions || [])
          .map((s) => {
            const rem = Math.max(0, Math.ceil((Date.parse(s.expiresAt) - Date.now()) / 1000));
            return `<tr>
              <th>${escapeHtml(s.macAddress)}</th>
              <td>${escapeHtml(s.planName)}</td>
              <td>${escapeHtml(s.routerId)}</td>
              <td>${(s.downKbps / 1000).toFixed(1)} Mbps</td>
              <td>${s.status === 'active' && rem > 0 ? `${rem}s restantes` : 'Encerrada'}</td>
              <td>
                ${
                  s.status === 'active' && rem > 0
                    ? `<button type="button" class="btn-sm" data-revoke-session="${escapeHtml(s.id)}">Bloquear agora</button>`
                    : 'Bloqueado'
                }
              </td>
            </tr>`;
          })
          .join('');

  const routersRows = (params.routers || [])
    .map(
      (r) => `<tr>
        <th>${escapeHtml(r.id)}</th>
        <td>${escapeHtml(r.wanSsid)} → ${escapeHtml(r.apSsid)}</td>
        <td>${escapeHtml(r.fwVersion)}</td>
        <td>${(r.freeRamBytes / 1024 / 1024).toFixed(1)} MB / 16 MB</td>
        <td>${r.activeClientsCount} clientes</td>
        <td>${r.lastSeenAt ? escapeHtml(new Date(r.lastSeenAt).toLocaleTimeString('pt-BR')) : 'Nunca'}</td>
      </tr>`,
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Console Render — Link One L1-RW131 Hotspot</title>
  <style>
    :root {
      --bg: #f5f5f7;
      --surface: #ffffff;
      --surface-alt: #eceef2;
      --border: rgba(17, 19, 24, 0.08);
      --text: #111318;
      --text-sec: #4a505c;
      --text-muted: #6e7582;
      --accent: #047857;
      --radius: 16px;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: var(--bg);
      color: var(--text);
      padding: 16px;
      line-height: 1.45;
    }
    .container { max-width: 1160px; margin: 0 auto; display: flex; flex-direction: column; gap: 12px; }
    .header {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 16px 20px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 12px;
    }
    .header h1 { font-size: 1.125rem; font-weight: 600; }
    .header p { font-size: 0.8125rem; color: var(--text-sec); }
    /* Apple Zero-Gap 6px Bento KPI Grid */
    .bento-kpis {
      display: grid;
      grid-template-columns: 1.4fr 1fr 1fr 1fr;
      gap: 6px;
    }
    @media (max-width: 860px) { .bento-kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
    @media (max-width: 520px) { .bento-kpis { grid-template-columns: 1fr; } }
    .kpi-card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 20px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 8px;
    }
    .kpi-dark {
      background: #111318;
      color: #ffffff;
    }
    .kpi-label { font-size: 0.8125rem; color: var(--text-sec); }
    .kpi-dark .kpi-label { color: #9ca3af; }
    .kpi-value { font-size: 1.75rem; font-weight: 600; font-variant-numeric: tabular-nums; letter-spacing: -0.02em; }
    .kpi-context { font-size: 0.75rem; color: var(--text-muted); font-variant-numeric: tabular-nums; }
    .kpi-dark .kpi-context { color: #6ee7b7; }

    /* Modern Web Guidance Accessible Tablist */
    .tablist {
      display: flex;
      overflow-x: auto;
      gap: 4px;
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 4px 12px 0;
    }
    [role="tab"] {
      position: relative;
      flex: none;
      background: transparent;
      border: none;
      padding: 12px 16px;
      font-size: 0.875rem;
      font-weight: 500;
      color: var(--text-sec);
      cursor: pointer;
    }
    [role="tab"][aria-selected="true"] {
      color: var(--accent);
    }
    [role="tab"][aria-selected="true"]::after {
      content: "";
      position: absolute;
      inset: auto 0 0;
      border-block-end: 3px solid var(--accent);
    }
    .panel-grid {
      display: grid;
    }
    .panel-grid > [role="tabpanel"] {
      grid-area: 1 / 1;
    }
    .panel-grid > [role="tabpanel"][hidden] {
      pointer-events: none;
    }
    .panel-inner {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 20px;
      display: flex;
      flex-direction: column;
      gap: 16px;
    }
    .card h2 { font-size: 1rem; font-weight: 600; display: flex; align-items: center; gap: 8px; }
    .form-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 12px;
    }
    @media (max-width: 760px) { .form-grid { grid-template-columns: 1fr; } }
    .field { display: flex; flex-direction: column; gap: 4px; }
    .field label { font-size: 0.8125rem; font-weight: 500; color: var(--text-sec); }
    .field input {
      min-height: 38px;
      padding: 8px 12px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--bg);
      font-size: 0.875rem;
    }
    .btn {
      min-height: 38px;
      padding: 8px 16px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--surface-alt);
      color: var(--text);
      font-size: 0.875rem;
      font-weight: 500;
      cursor: pointer;
      text-decoration: none;
      display: inline-flex;
      align-items: center;
      gap: 8px;
    }
    .btn-primary { background: #111318; color: #ffffff; border-color: transparent; }
    .btn-sm {
      padding: 6px 10px;
      border-radius: 6px;
      border: 1px solid var(--border);
      background: var(--bg);
      font-size: 0.75rem;
      font-weight: 500;
      cursor: pointer;
    }
    .btn-approve { background: #047857; color: #ffffff; border-color: transparent; }
    .table-wrapper { overflow-x: auto; container-type: inline-size; }
    table { width: 100%; border-collapse: collapse; font-size: 0.8125rem; font-variant-numeric: tabular-nums; }
    th, td { text-align: left; padding: 10px 8px; border-bottom: 1px solid var(--border); white-space: nowrap; }
    thead th { color: var(--text-muted); font-weight: 500; position: sticky; inset-block-start: 0; background: var(--surface); }
    .flash-map {
      display: flex;
      width: 100%;
      height: 28px;
      border-radius: 8px;
      overflow: hidden;
      border: 1px solid var(--border);
    }
    .flash-seg {
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 0.6875rem;
      font-weight: 600;
      color: #ffffff;
      overflow: hidden;
    }
    .notice {
      padding: 12px 16px;
      border-radius: 10px;
      background: #ecfdf5;
      color: #065f46;
      border: 1px solid rgba(4,120,87,0.2);
      font-size: 0.875rem;
    }
    .notice[hidden] { display: none; }
  </style>
</head>
<body>
  <main class="container">
    <header class="header">
      <div>
        <h1>Console Central Render.com — Link One L1-RW131</h1>
        <p>Gerenciamento comercial Pix Mercado Pago, autorização de sessões e forense da Flash 25Q16 (2 MB)</p>
      </div>
      <nav style="display:flex; gap:8px; flex-wrap:wrap;" aria-label="Navegação entre módulos">
        <a class="btn" href="/">Abrir Portal Cativo</a>
        <a class="btn" href="/router-ui">Abrir 192.168.1.1</a>
      </nav>
    </header>

    <div id="admin-notice" class="notice" role="status" hidden></div>

    <section class="bento-kpis" aria-label="Indicadores operacionais">
      <article class="kpi-card kpi-dark">
        <span class="kpi-label">Receita Pix aprovada</span>
        <strong class="kpi-value">${escapeHtml(formatBrl(m.approvedRevenueCents))}</strong>
        <span class="kpi-context">${m.approvedPaymentsCount} pagamentos confirmados via servidor</span>
      </article>
      <article class="kpi-card">
        <span class="kpi-label">Sessões ativas agora</span>
        <strong class="kpi-value">${m.activeSessions}</strong>
        <span class="kpi-context">${m.trialsUsedCount} testes grátis de 2 min realizados</span>
      </article>
      <article class="kpi-card">
        <span class="kpi-label">Roteadores L1-RW131</span>
        <strong class="kpi-value">${m.onlineRouters} / ${m.totalRouters}</strong>
        <span class="kpi-context">Sincronizados via HTTPS HMAC-SHA256</span>
      </article>
      <article class="kpi-card">
        <span class="kpi-label">Mercado Pago Pix</span>
        <strong class="kpi-value" style="font-size:1.25rem;">${params.mpConfigured ? 'Produção Live' : 'Sandbox Ativo'}</strong>
        <span class="kpi-context">${m.inspectedFirmwaresCount} imagens .bin auditadas</span>
      </article>
    </section>

    <div class="tablist" role="tablist" aria-label="Seções do console administrativo">
      <button type="button" role="tab" id="tab-plans" aria-selected="true">Planos e Pix Mercado Pago</button>
      <button type="button" role="tab" id="tab-sessions" aria-selected="false">Sessões e Roteadores</button>
      <button type="button" role="tab" id="tab-forensics" aria-selected="false">Forense .bin e Firmware C (2 MB)</button>
    </div>

    <div class="panel-grid">
      <div role="tabpanel" id="panel-plans" aria-labelledby="tab-plans">
        <div class="panel-inner">
          <section class="card" aria-labelledby="plans-table-title">
            <h2 id="plans-table-title">${lucideIcon('sliders', 18)} Planos comerciais exibidos no Portal Cativo</h2>
            <div tabindex="0" role="region" aria-labelledby="plans-table-title" class="table-wrapper">
              <table>
                <thead>
                  <tr>
                    <th>Plano</th>
                    <th>Valor Pix</th>
                    <th>Duração</th>
                    <th>Velocidade (Down / Up)</th>
                    <th>Modalidade</th>
                    <th>Ação</th>
                  </tr>
                </thead>
                <tbody>${plansRows}</tbody>
              </table>
            </div>

            <form id="plan-form" style="display:flex; flex-direction:column; gap:12px; padding-top:8px; border-top:1px solid var(--border);">
              <input type="hidden" id="pf-id" value="">
              <div class="form-grid">
                <div class="field">
                  <label for="pf-name">Nome do plano</label>
                  <input id="pf-name" type="text" required placeholder="Ex.: Acesso 6 Horas">
                </div>
                <div class="field">
                  <label for="pf-price">Valor em R$ (0 = Teste Grátis)</label>
                  <input id="pf-price" type="number" step="0.50" min="0" required placeholder="10.00">
                </div>
                <div class="field">
                  <label for="pf-minutes">Duração em minutos</label>
                  <input id="pf-minutes" type="number" min="1" required placeholder="60">
                </div>
                <div class="field">
                  <label for="pf-down">Limite Download (kbps)</label>
                  <input id="pf-down" type="number" min="256" required value="15000">
                </div>
                <div class="field">
                  <label for="pf-up">Limite Upload (kbps)</label>
                  <input id="pf-up" type="number" min="256" required value="5000">
                </div>
                <div class="field">
                  <label for="pf-desc">Descrição curta</label>
                  <input id="pf-desc" type="text" required placeholder="Liberação automática via Pix">
                </div>
              </div>
              <div style="display:flex; gap:8px;">
                <button type="submit" class="btn btn-primary">Salvar plano no Render</button>
                <button type="button" id="pf-clear" class="btn">Limpar seleção</button>
              </div>
            </form>
          </section>

          <section class="card" aria-labelledby="mp-config-title">
            <h2 id="mp-config-title">${lucideIcon('qr-code', 18)} Credenciais Mercado Pago e Cobranças Pix</h2>
            <div class="form-grid">
              <div class="field">
                <label for="mp-token">Mercado Pago Access Token (APP_USR-...)</label>
                <input id="mp-token" type="password" placeholder="${params.mpConfigured ? 'Token configurado (digite para substituir)' : 'Deixe vazio para Sandbox ou cole APP_USR-...'}">
              </div>
              <div class="field">
                <label for="mp-secret">Assinatura Webhook Secret (x-signature)</label>
                <input id="mp-secret" type="password" placeholder="Segredo opcional do painel Mercado Pago">
              </div>
              <div class="field" style="justify-content:flex-end;">
                <button type="button" id="btn-save-mp" class="btn btn-primary">Salvar integração Mercado Pago</button>
              </div>
            </div>

            <div tabindex="0" role="region" aria-label="Histórico de cobranças Pix" class="table-wrapper">
              <table>
                <thead>
                  <tr>
                    <th>ID Cobrança</th>
                    <th>MAC Cliente</th>
                    <th>Valor</th>
                    <th>Status</th>
                    <th>Modo</th>
                    <th>Confirmação Server-Side</th>
                  </tr>
                </thead>
                <tbody>${paymentsRows}</tbody>
              </table>
            </div>
          </section>
        </div>
      </div>

      <div role="tabpanel" id="panel-sessions" aria-labelledby="tab-sessions" hidden="until-found">
        <div class="panel-inner">
          <section class="card" aria-labelledby="routers-title">
            <h2 id="routers-title">${lucideIcon('wifi', 18)} Roteadores Link One L1-RW131 Registrados</h2>
            <div tabindex="0" role="region" aria-labelledby="routers-title" class="table-wrapper">
              <table>
                <thead>
                  <tr>
                    <th>Router ID</th>
                    <th>Repetidor (Origem → AP Aberto)</th>
                    <th>Firmware</th>
                    <th>RAM Livre</th>
                    <th>Conectados</th>
                    <th>Último Heartbeat</th>
                  </tr>
                </thead>
                <tbody>${routersRows}</tbody>
              </table>
            </div>
          </section>

          <section class="card" aria-labelledby="sessions-title">
            <h2 id="sessions-title">${lucideIcon('activity', 18)} Sessões de Acesso e Controle de Tempo</h2>
            <div tabindex="0" role="region" aria-labelledby="sessions-title" class="table-wrapper">
              <table>
                <thead>
                  <tr>
                    <th>MAC Cliente</th>
                    <th>Plano</th>
                    <th>Roteador</th>
                    <th>Velocidade</th>
                    <th>Estado / Tempo</th>
                    <th>Controle</th>
                  </tr>
                </thead>
                <tbody>${sessionsRows}</tbody>
              </table>
            </div>
          </section>
        </div>
      </div>

      <div role="tabpanel" id="panel-forensics" aria-labelledby="tab-forensics" hidden="until-found">
        <div class="panel-inner">
          <section class="card" aria-labelledby="forensics-title">
            <h2 id="forensics-title">${lucideIcon('hard-drive', 18)} Inspetor Forense de Firmware .bin (Flash SPI 25Q16 — 2.048 KB)</h2>
            <p style="font-size:0.875rem; color:var(--text-sec);">
              Envie o firmware original da Link One (ou dump de 2 MB da 25Q16) para extrair automaticamente cabeçalho OEM/Tenda, partições Broadcom TRX HDR0, sistema operacional (eCos RTOS vs Linux 2.4), CRC32 e risco de brick antes da gravação física.
            </p>
            <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
              <input id="inspect-file" type="file" accept=".bin,.trx,.rom,.img" style="font-size:0.875rem;">
              <button type="button" id="btn-inspect-upload" class="btn btn-primary">${lucideIcon('upload', 16)} Auditar arquivo .bin</button>
              <button type="button" id="btn-inspect-ref" class="btn">Auditar imagem de referência L1RW131_HOTSPOT_V1.bin</button>
              <a class="btn" href="/api/firmware/download-reference-bin">Baixar L1RW131_HOTSPOT_V1.bin</a>
            </div>

            <div id="forensics-visual" hidden style="display:flex; flex-direction:column; gap:12px; padding-top:8px;">
              <div style="font-size:0.8125rem; font-weight:600;">Mapa físico de ocupação na SPI Flash 25Q16 (2.048 KB):</div>
              <div id="flash-bar" class="flash-map"></div>
              <pre id="forensics-json" style="background:var(--bg); padding:14px; border-radius:10px; font-size:0.75rem; overflow-x:auto; line-height:1.5;"></pre>
            </div>
          </section>
        </div>
      </div>
    </div>
  </main>

  <script>
    (() => {
      const tabs = Array.from(document.querySelectorAll('[role="tab"]'));
      const panels = [
        document.getElementById('panel-plans'),
        document.getElementById('panel-sessions'),
        document.getElementById('panel-forensics'),
      ];
      function selectTab(idx) {
        tabs.forEach((t, i) => {
          const active = i === idx;
          t.setAttribute('aria-selected', String(active));
          if (active) {
            panels[i].removeAttribute('hidden');
          } else {
            panels[i].setAttribute('hidden', 'until-found');
          }
        });
      }
      tabs.forEach((t, idx) => t.addEventListener('click', () => selectTab(idx)));

      function flashNotice(text) {
        const el = document.getElementById('admin-notice');
        el.textContent = text;
        el.hidden = false;
      }

      document.querySelectorAll('[data-edit-plan]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const p = JSON.parse(btn.getAttribute('data-edit-plan'));
          document.getElementById('pf-id').value = p.id;
          document.getElementById('pf-name').value = p.name;
          document.getElementById('pf-price').value = (p.priceCents / 100).toFixed(2);
          document.getElementById('pf-minutes').value = Math.round(p.durationSeconds / 60);
          document.getElementById('pf-down').value = p.downKbps;
          document.getElementById('pf-up').value = p.upKbps;
          document.getElementById('pf-desc').value = p.description;
          flashNotice('Editando plano "' + p.name + '". Altere os campos e clique em Salvar plano no Render.');
        });
      });

      document.getElementById('pf-clear').addEventListener('click', () => {
        document.getElementById('pf-id').value = '';
        document.getElementById('plan-form').reset();
      });

      document.getElementById('plan-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const priceFloat = Number.parseFloat(document.getElementById('pf-price').value || '0');
        const minutes = Number.parseInt(document.getElementById('pf-minutes').value || '60', 10);
        const res = await fetch('/api/admin/plans', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: document.getElementById('pf-id').value || undefined,
            name: document.getElementById('pf-name').value,
            priceCents: Math.round(priceFloat * 100),
            durationSeconds: minutes * 60,
            downKbps: Number.parseInt(document.getElementById('pf-down').value, 10),
            upKbps: Number.parseInt(document.getElementById('pf-up').value, 10),
            description: document.getElementById('pf-desc').value,
          }),
        });
        if (res.ok) window.location.reload();
      });

      document.getElementById('btn-save-mp').addEventListener('click', async () => {
        const res = await fetch('/api/admin/mercadopago-config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mpAccessToken: document.getElementById('mp-token').value.trim(),
            mpWebhookSecret: document.getElementById('mp-secret').value.trim(),
          }),
        });
        if (res.ok) {
          flashNotice('Configuração do Mercado Pago atualizada no servidor Render.');
          setTimeout(() => window.location.reload(), 900);
        }
      });

      document.querySelectorAll('[data-approve-pix]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const paymentId = btn.getAttribute('data-approve-pix');
          btn.disabled = true;
          const res = await fetch('/api/admin/payments/' + encodeURIComponent(paymentId) + '/simulate-webhook', {
            method: 'POST',
          });
          if (res.ok) window.location.reload();
        });
      });

      document.querySelectorAll('[data-revoke-session]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const sid = btn.getAttribute('data-revoke-session');
          const res = await fetch('/api/admin/sessions/' + encodeURIComponent(sid) + '/terminate', {
            method: 'POST',
          });
          if (res.ok) window.location.reload();
        });
      });

      function renderForensicsReport(report) {
        const wrap = document.getElementById('forensics-visual');
        const bar = document.getElementById('flash-bar');
        const pre = document.getElementById('forensics-json');
        wrap.hidden = false;
        const palette = ['#374151', '#047857', '#10b981', '#6b7280'];
        bar.innerHTML = (report.segments || [])
          .map((seg, i) => {
            const w = Math.max(4, seg.percentOf2Mb);
            return '<div class="flash-seg" style="width:' + w + '%; background:' + palette[i % palette.length] + ';" title="' + seg.name + ' (' + (seg.sizeBytes / 1024).toFixed(1) + ' KB)">' + seg.percentOf2Mb + '%</div>';
          })
          .join('');
        pre.textContent = JSON.stringify(report, null, 2);
      }

      document.getElementById('btn-inspect-upload').addEventListener('click', async () => {
        const input = document.getElementById('inspect-file');
        if (!input.files || !input.files[0]) {
          flashNotice('Selecione um arquivo .bin primeiro.');
          return;
        }
        const f = input.files[0];
        const buf = await f.arrayBuffer();
        const res = await fetch('/api/admin/forensics/inspect?filename=' + encodeURIComponent(f.name), {
          method: 'POST',
          headers: { 'Content-Type': 'application/octet-stream' },
          body: buf,
        });
        const data = await res.json();
        renderForensicsReport(data.report);
      });

      document.getElementById('btn-inspect-ref').addEventListener('click', async () => {
        const res = await fetch('/api/admin/forensics/inspect-reference', { method: 'POST' });
        const data = await res.json();
        renderForensicsReport(data.report);
      });
    })();
  </script>
</body>
</html>`;
}
