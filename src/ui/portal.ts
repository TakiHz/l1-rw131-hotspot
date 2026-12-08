import type { PlanRecord, RouterRecord, SessionRecord } from '../types.ts';
import { escapeHtml, formatBrl, formatDurationLabel, lucideIcon } from './icons.ts';

export function renderCaptivePortalHtml(params: {
  portalTitle: string;
  router: RouterRecord;
  clientMac: string;
  plans: PlanRecord[];
  activeSession: SessionRecord | null;
  trialEligible: boolean;
  sandboxMode: boolean;
}): string {
  const trialPlan = params.plans.find((p) => p.isFreeTrial);
  const paidPlans = params.plans.filter((p) => !p.isFreeTrial);

  const plansCardsHtml = paidPlans
    .map(
      (plan, idx) => `
      <article class="bento-card plan-card ${idx === 0 ? 'plan-featured' : ''}" data-plan-id="${escapeHtml(plan.id)}">
        <div class="plan-top">
          <div>
            <h2 class="plan-name">${escapeHtml(plan.name)}</h2>
            <p class="plan-meta">${escapeHtml(formatDurationLabel(plan.durationSeconds))} • Até ${Math.round(plan.downKbps / 1000)} Mbps</p>
          </div>
          <div class="plan-price">${escapeHtml(formatBrl(plan.priceCents))}</div>
        </div>
        <p class="plan-desc">${escapeHtml(plan.description)}</p>
        <button type="button" class="btn btn-primary" data-buy-plan="${escapeHtml(plan.id)}" data-plan-title="${escapeHtml(plan.name)}" data-plan-price="${escapeHtml(formatBrl(plan.priceCents))}">
          ${lucideIcon('qr-code', 18)}
          <span>Pagar com Pix (${escapeHtml(formatBrl(plan.priceCents))})</span>
        </button>
      </article>`,
    )
    .join('\n');

  const trialSectionHtml = trialPlan
    ? `
      <section class="bento-card trial-card" aria-labelledby="trial-heading">
        <div class="trial-row">
          <div class="trial-copy">
            <h2 id="trial-heading" class="card-title">${escapeHtml(trialPlan.name)}</h2>
            <p class="card-desc">Velocidade limitada a ${Math.round(trialPlan.downKbps / 1024 * 10) / 10} Mbps por ${formatDurationLabel(trialPlan.durationSeconds)} para validar o sinal antes de comprar.</p>
          </div>
          <button type="button" id="btn-start-trial" class="btn btn-secondary" ${params.trialEligible ? '' : 'disabled'}>
            ${lucideIcon('clock', 18)}
            <span>${params.trialEligible ? 'Ativar 2 minutos grátis' : 'Teste já utilizado neste aparelho'}</span>
          </button>
        </div>
      </section>`
    : '';

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(params.portalTitle)} — Acesso Wi-Fi</title>
  <style>
    :root {
      --bg: #f5f5f7;
      --surface: #ffffff;
      --surface-alt: #eceef2;
      --border: rgba(17, 19, 24, 0.08);
      --text: #111318;
      --text-secondary: #4a505c;
      --text-muted: #6e7582;
      --accent: #047857;
      --accent-ink: #ffffff;
      --danger: #b91c1c;
      --radius: 16px;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: var(--bg);
      color: var(--text);
      line-height: 1.45;
      padding: 16px;
      min-height: 100dvh;
    }
    .shell {
      max-width: 760px;
      margin: 0 auto;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .topbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 16px 20px;
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 12px;
    }
    .brand-icon {
      width: 40px;
      height: 40px;
      border-radius: 12px;
      background: var(--surface-alt);
      color: var(--accent);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex: none;
    }
    .brand h1 {
      font-size: 1.125rem;
      font-weight: 600;
      letter-spacing: -0.01em;
    }
    .brand p {
      font-size: 0.8125rem;
      color: var(--text-secondary);
      font-variant-numeric: tabular-nums;
    }
    .nav-links {
      display: flex;
      gap: 8px;
      flex-wrap: wrap;
    }
    .link-quiet {
      font-size: 0.8125rem;
      color: var(--text-secondary);
      text-decoration: none;
      padding: 8px 12px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--bg);
    }
    .link-quiet:hover { color: var(--text); }
    .bento-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 6px;
    }
    @media (max-width: 640px) {
      .bento-grid { grid-template-columns: 1fr; }
      .topbar { flex-direction: column; align-items: flex-start; }
    }
    .bento-card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 20px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 16px;
    }
    .plan-featured {
      border-color: rgba(4, 120, 87, 0.36);
    }
    .plan-top {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 12px;
    }
    .plan-name, .card-title {
      font-size: 1.0625rem;
      font-weight: 600;
      letter-spacing: -0.01em;
    }
    .plan-meta {
      font-size: 0.8125rem;
      color: var(--text-secondary);
      margin-top: 4px;
      font-variant-numeric: tabular-nums;
    }
    .plan-price {
      font-size: 1.25rem;
      font-weight: 600;
      color: var(--text);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .plan-desc, .card-desc {
      font-size: 0.875rem;
      color: var(--text-secondary);
    }
    .trial-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
    }
    @media (max-width: 640px) {
      .trial-row { flex-direction: column; align-items: stretch; }
    }
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      min-height: 44px;
      padding: 10px 16px;
      border-radius: 10px;
      font-size: 0.9375rem;
      font-weight: 500;
      cursor: pointer;
      border: 1px solid transparent;
      transition: background-color 150ms ease-out, opacity 150ms ease-out;
    }
    .btn:disabled {
      opacity: 0.52;
      cursor: not-allowed;
    }
    .btn-primary {
      background: var(--text);
      color: #ffffff;
    }
    .btn-primary:hover:not(:disabled) { background: #262a33; }
    .btn-accent {
      background: var(--accent);
      color: var(--accent-ink);
    }
    .btn-secondary {
      background: var(--surface-alt);
      color: var(--text);
      border-color: var(--border);
    }
    .btn-secondary:hover:not(:disabled) { background: #e1e4ea; }
    .session-banner {
      background: var(--surface);
      border: 1px solid rgba(4, 120, 87, 0.35);
      border-radius: var(--radius);
      padding: 20px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .session-banner[hidden] { display: none; }
    .session-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 8px;
    }
    @media (max-width: 560px) {
      .session-grid { grid-template-columns: 1fr; }
    }
    .stat-box {
      background: var(--bg);
      border-radius: 10px;
      padding: 12px;
    }
    .stat-label {
      font-size: 0.75rem;
      color: var(--text-muted);
    }
    .stat-val {
      font-size: 1.125rem;
      font-weight: 600;
      margin-top: 2px;
      font-variant-numeric: tabular-nums;
    }
    .device-form {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 12px;
    }
    @media (max-width: 560px) {
      .device-form { grid-template-columns: 1fr; }
    }
    .field {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .field label {
      font-size: 0.8125rem;
      font-weight: 500;
      color: var(--text-secondary);
    }
    .field input {
      min-height: 40px;
      padding: 8px 12px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--bg);
      color: var(--text);
      font-size: 0.875rem;
    }
    .alert-box {
      padding: 12px 16px;
      border-radius: 10px;
      font-size: 0.875rem;
      background: #fef2f2;
      color: var(--danger);
      border: 1px solid rgba(185, 28, 28, 0.2);
    }
    .alert-box[hidden] { display: none; }
    dialog {
      margin: auto;
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 24px;
      max-width: 420px;
      width: calc(100% - 32px);
      background: var(--surface);
      color: var(--text);
    }
    dialog::backdrop {
      background: rgba(17, 19, 24, 0.48);
    }
    .pix-modal-body {
      display: flex;
      flex-direction: column;
      gap: 16px;
      align-items: center;
      text-align: center;
    }
    .qr-frame {
      width: 216px;
      height: 216px;
      padding: 12px;
      border-radius: 12px;
      border: 1px solid var(--border);
      background: #ffffff;
    }
    .qr-frame img {
      width: 100%;
      height: 100%;
      display: block;
    }
    .copy-input {
      width: 100%;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 0.75rem;
      padding: 10px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--bg);
      color: var(--text-secondary);
    }
    .footer-meta {
      display: flex;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 8px;
      font-size: 0.75rem;
      color: var(--text-muted);
      padding: 4px 8px;
      font-variant-numeric: tabular-nums;
    }
  </style>
</head>
<body>
  <main class="shell">
    <header class="topbar">
      <div class="brand">
        <span class="brand-icon">${lucideIcon('wifi', 22)}</span>
        <div>
          <h1>${escapeHtml(params.portalTitle)}</h1>
          <p>SSID: ${escapeHtml(params.router.apSsid)} • Roteador ${escapeHtml(params.router.id)}</p>
        </div>
      </div>
      <nav class="nav-links" aria-label="Acesso técnico">
        <a class="link-quiet" href="/router-ui">Painel 192.168.1.1</a>
        <a class="link-quiet" href="/admin">Console Render</a>
      </nav>
    </header>

    <div id="portal-alert" class="alert-box" role="alert" hidden></div>

    <section id="active-session-card" class="session-banner" aria-live="polite" ${params.activeSession ? '' : 'hidden'}>
      <div class="plan-top">
        <div>
          <h2 class="card-title">Acesso liberado na rede</h2>
          <p id="active-plan-name" class="plan-meta">${escapeHtml(params.activeSession?.planName || '')}</p>
        </div>
        <span style="color: var(--accent); display:inline-flex; align-items:center; gap:6px; font-size:0.875rem; font-weight:600;">
          ${lucideIcon('shield', 18)} Autorizado pelo servidor
        </span>
      </div>
      <div class="session-grid">
        <div class="stat-box">
          <div class="stat-label">Tempo restante</div>
          <div id="active-countdown" class="stat-val">--:--</div>
        </div>
        <div class="stat-box">
          <div class="stat-label">Velocidade contratada</div>
          <div id="active-speed" class="stat-val">${params.activeSession ? `${(params.activeSession.downKbps / 1000).toFixed(1)} Mbps` : '--'}</div>
        </div>
        <div class="stat-box">
          <div class="stat-label">Dispositivo (MAC)</div>
          <div class="stat-val" style="font-size:0.9375rem;">${escapeHtml(params.clientMac)}</div>
        </div>
      </div>
    </section>

    <section class="bento-card" aria-labelledby="ident-heading">
      <h2 id="ident-heading" class="card-title">Identificação do cliente</h2>
      <div class="device-form">
        <div class="field">
          <label for="cust-name">Nome completo</label>
          <input id="cust-name" name="name" type="text" autocomplete="name" placeholder="Ex.: Marcos Silva">
        </div>
        <div class="field">
          <label for="cust-email">E-mail para comprovante Pix</label>
          <input id="cust-email" name="email" type="email" autocomplete="email" placeholder="marcos@email.com">
        </div>
      </div>
    </section>

    ${trialSectionHtml}

    <section aria-label="Planos de acesso via Pix" class="bento-grid">
      ${plansCardsHtml}
    </section>

    <footer class="footer-meta">
      <span>MAC identificado: <strong id="current-mac">${escapeHtml(params.clientMac)}</strong></span>
      <span>Hardware: ${escapeHtml(params.router.hwModel)} (${escapeHtml(params.router.soc)})</span>
    </footer>
  </main>

  <dialog id="pix-dialog" aria-labelledby="pix-dialog-title">
    <div class="pix-modal-body">
      <h2 id="pix-dialog-title" class="card-title">Pagamento via Pix</h2>
      <p id="pix-dialog-sub" class="card-desc">A liberação ocorre automaticamente assim que o Mercado Pago confirmar o pagamento ao servidor.</p>
      <div class="qr-frame">
        <img id="pix-qr-img" alt="QR Code Pix para pagamento do plano Wi-Fi" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=">
      </div>
      <label for="pix-copy-code" style="font-size:0.8125rem; font-weight:500; align-self:flex-start;">Código Pix Copia e Cola</label>
      <input id="pix-copy-code" class="copy-input" type="text" readonly value="">
      <div style="display:flex; gap:8px; width:100%; flex-wrap:wrap;">
        <button type="button" id="btn-copy-pix" class="btn btn-primary" style="flex:1;">Copiar código Pix</button>
        <button type="button" id="btn-close-pix" class="btn btn-secondary">Fechar</button>
      </div>
      <p id="pix-poll-status" style="font-size:0.8125rem; color:var(--text-muted);">Aguardando confirmação do servidor...</p>
    </div>
  </dialog>

  <script>
    (() => {
      const routerId = ${JSON.stringify(params.router.id)};
      const clientMac = ${JSON.stringify(params.clientMac)};
      let activeExpiresAtMs = ${params.activeSession ? Date.parse(params.activeSession.expiresAt) : 0};
      let currentPaymentId = null;
      let pollTimer = null;

      function getDeviceHash() {
        let h = localStorage.getItem('l1_device_fp');
        if (!h) {
          h = 'fp_' + Math.random().toString(36).slice(2) + Date.now().toString(36);
          localStorage.setItem('l1_device_fp', h);
        }
        return h;
      }

      function showError(msg) {
        const box = document.getElementById('portal-alert');
        if (!box) return;
        if (!msg) {
          box.hidden = true;
          box.textContent = '';
          return;
        }
        box.textContent = msg;
        box.hidden = false;
      }

      function formatClock(sec) {
        const s = Math.max(0, Math.floor(sec));
        const h = Math.floor(s / 3600);
        const m = Math.floor((s % 3600) / 60);
        const r = s % 60;
        if (h > 0) return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0') + ':' + String(r).padStart(2, '0');
        return String(m).padStart(2, '0') + ':' + String(r).padStart(2, '0');
      }

      function renderActiveSession(sess) {
        const card = document.getElementById('active-session-card');
        if (!sess) {
          activeExpiresAtMs = 0;
          if (card) card.hidden = true;
          return;
        }
        activeExpiresAtMs = Date.parse(sess.expiresAt);
        document.getElementById('active-plan-name').textContent = sess.planName;
        document.getElementById('active-speed').textContent = (sess.downKbps / 1000).toFixed(1) + ' Mbps';
        card.hidden = false;
      }

      setInterval(() => {
        if (!activeExpiresAtMs) return;
        const rem = Math.ceil((activeExpiresAtMs - Date.now()) / 1000);
        const el = document.getElementById('active-countdown');
        if (rem <= 0) {
          activeExpiresAtMs = 0;
          if (el) el.textContent = '00:00 (Expirado)';
          document.getElementById('active-session-card').hidden = true;
          showError('Seu período de acesso encerrou e o roteador bloqueou a sessão automaticamente.');
        } else if (el) {
          el.textContent = formatClock(rem);
        }
      }, 1000);

      async function refreshStatus() {
        try {
          const res = await fetch('/api/portal/status?router_id=' + encodeURIComponent(routerId) + '&mac=' + encodeURIComponent(clientMac));
          if (!res.ok) return;
          const data = await res.json();
          if (data.activeSession) {
            renderActiveSession(data.activeSession);
            const dlg = document.getElementById('pix-dialog');
            if (dlg && dlg.open) dlg.close();
          }
        } catch {}
      }

      setInterval(refreshStatus, 3500);

      const trialBtn = document.getElementById('btn-start-trial');
      if (trialBtn) {
        trialBtn.addEventListener('click', async () => {
          showError('');
          trialBtn.disabled = true;
          try {
            const res = await fetch('/api/portal/trial', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                routerId,
                macAddress: clientMac,
                deviceHash: getDeviceHash(),
                name: document.getElementById('cust-name').value.trim(),
              }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Falha ao ativar teste gratuito.');
            renderActiveSession(data.session);
            trialBtn.querySelector('span').textContent = 'Teste já utilizado neste aparelho';
          } catch (err) {
            showError(err.message);
            trialBtn.disabled = false;
          }
        });
      }

      const dialog = document.getElementById('pix-dialog');
      document.querySelectorAll('[data-buy-plan]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          showError('');
          const planId = btn.getAttribute('data-buy-plan');
          const title = btn.getAttribute('data-plan-title');
          btn.disabled = true;
          try {
            const res = await fetch('/api/portal/checkout-pix', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                routerId,
                macAddress: clientMac,
                planId,
                deviceHash: getDeviceHash(),
                name: document.getElementById('cust-name').value.trim(),
                email: document.getElementById('cust-email').value.trim(),
              }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Falha ao gerar cobrança Pix.');
            currentPaymentId = data.payment.id;
            document.getElementById('pix-dialog-title').textContent = 'Pix — ' + title;
            document.getElementById('pix-qr-img').src = data.payment.qrCodeSvgOrBase64;
            document.getElementById('pix-copy-code').value = data.payment.qrCodePayload;
            document.getElementById('pix-poll-status').textContent =
              data.payment.providerMode === 'mercadopago_live'
                ? 'Aguardando webhook oficial do Mercado Pago...'
                : 'Modo Sandbox ativo: aprove o webhook no Console Render para testar a liberação.';
            dialog.showModal();

            if (pollTimer) clearInterval(pollTimer);
            pollTimer = setInterval(async () => {
              if (!currentPaymentId) return;
              const pr = await fetch('/api/portal/payment/' + encodeURIComponent(currentPaymentId));
              if (!pr.ok) return;
              const pd = await pr.json();
              if (pd.payment && pd.payment.status === 'approved' && pd.session) {
                clearInterval(pollTimer);
                dialog.close();
                renderActiveSession(pd.session);
              }
            }, 2200);
          } catch (err) {
            showError(err.message);
          } finally {
            btn.disabled = false;
          }
        });
      });

      document.getElementById('btn-copy-pix').addEventListener('click', async () => {
        const input = document.getElementById('pix-copy-code');
        try {
          await navigator.clipboard.writeText(input.value);
          document.getElementById('btn-copy-pix').textContent = 'Código copiado';
          setTimeout(() => { document.getElementById('btn-copy-pix').textContent = 'Copiar código Pix'; }, 1800);
        } catch {
          input.select();
        }
      });

      document.getElementById('btn-close-pix').addEventListener('click', () => {
        if (pollTimer) clearInterval(pollTimer);
        dialog.close();
      });
    })();
  </script>
</body>
</html>`;
}
