import crypto from 'node:crypto';

export interface CreatePixChargeInput {
  paymentInternalId: string;
  amountCents: number;
  description: string;
  payerEmail: string;
  payerName: string;
  notificationUrl: string;
  mpAccessToken: string;
}

export interface CreatedPixCharge {
  mpPaymentId: string;
  providerMode: 'mercadopago_live' | 'sandbox_pix';
  qrCodePayload: string;
  qrCodeSvgOrBase64: string;
  status: 'pending' | 'approved';
}

function crc16Ccitt(str: string): string {
  let crc = 0xffff;
  for (let i = 0; i < str.length; i++) {
    crc ^= str.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      crc = (crc & 0x8000) !== 0 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

function tlv(id: string, value: string): string {
  return `${id}${String(value.length).padStart(2, '0')}${value}`;
}

export function buildDeterministicEmvPixPayload(txId: string, amountCents: number, merchant = 'LINKONE HOTSPOT'): string {
  const amountStr = (amountCents / 100).toFixed(2);
  const cleanTx = txId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 25) || 'L1RW131PIX';
  const gui = tlv('00', 'br.gov.bcb.pix') + tlv('01', 'pix-sandbox@linkone-hotspot.local');
  const body =
    tlv('00', '01') +
    tlv('01', '12') +
    tlv('26', gui) +
    tlv('52', '0000') +
    tlv('53', '986') +
    tlv('54', amountStr) +
    tlv('58', 'BR') +
    tlv('59', merchant.slice(0, 25)) +
    tlv('60', 'SAO PAULO') +
    tlv('62', tlv('05', cleanTx)) +
    '6304';
  return body + crc16Ccitt(body);
}

export function renderDeterministicMatrixSvg(payload: string): string {
  const size = 25;
  const hash = crypto.createHash('sha256').update(payload, 'utf8').digest();
  const isFinder = (r: number, c: number, or: number, oc: number): boolean => {
    const dr = r - or;
    const dc = c - oc;
    if (dr < 0 || dr > 6 || dc < 0 || dc > 6) return false;
    if (dr === 0 || dr === 6 || dc === 0 || dc === 6) return true;
    if (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4) return true;
    return false;
  };
  const inFinderZone = (r: number, c: number): boolean =>
    (r < 8 && c < 8) || (r < 8 && c >= size - 8) || (r >= size - 8 && c < 8);

  let rects = '';
  let bitIdx = 0;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      let dark = false;
      if (inFinderZone(r, c)) {
        dark = isFinder(r, c, 0, 0) || isFinder(r, c, 0, size - 7) || isFinder(r, c, size - 7, 0);
      } else if (r === 6 || c === 6) {
        dark = (r + c) % 2 === 0;
      } else {
        const byte = hash[Math.floor(bitIdx / 8) % hash.length]!;
        const payloadChar = payload.charCodeAt(bitIdx % payload.length);
        dark = (((byte >> (bitIdx % 8)) ^ payloadChar) & 1) === 1;
        bitIdx++;
      }
      if (dark) {
        rects += `<rect x="${c + 2}" y="${r + 2}" width="1" height="1"/>`;
      }
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size + 4} ${size + 4}" shape-rendering="crispEdges" role="img" aria-label="QR Code Pix"><rect width="100%" height="100%" fill="#ffffff"/><g fill="#111318">${rects}</g></svg>`;
}

export async function createPixCharge(input: CreatePixChargeInput): Promise<CreatedPixCharge> {
  const token = String(input.mpAccessToken || '').trim();
  if (!token) {
    const payload = buildDeterministicEmvPixPayload(input.paymentInternalId, input.amountCents);
    const svg = renderDeterministicMatrixSvg(payload);
    return {
      mpPaymentId: `sandbox_${input.paymentInternalId}`,
      providerMode: 'sandbox_pix',
      qrCodePayload: payload,
      qrCodeSvgOrBase64: `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`,
      status: 'pending',
    };
  }

  const body = {
    transaction_amount: Number((input.amountCents / 100).toFixed(2)),
    description: input.description,
    payment_method_id: 'pix',
    external_reference: input.paymentInternalId,
    notification_url: input.notificationUrl,
    payer: {
      email: input.payerEmail || 'cliente@hotspot-linkone.com.br',
      first_name: input.payerName || 'Cliente Wi-Fi',
    },
  };

  const res = await fetch('https://api.mercadopago.com/v1/payments', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'X-Idempotency-Key': input.paymentInternalId,
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Mercado Pago Pix HTTP ${res.status}: ${errText.slice(0, 240)}`);
  }

  const data = (await res.json()) as {
    id: number | string;
    status: string;
    point_of_interaction?: {
      transaction_data?: {
        qr_code?: string;
        qr_code_base64?: string;
      };
    };
  };

  const qrPayload = data.point_of_interaction?.transaction_data?.qr_code || '';
  const qrB64 = data.point_of_interaction?.transaction_data?.qr_code_base64 || '';
  const imgSrc = qrB64
    ? `data:image/png;base64,${qrB64}`
    : `data:image/svg+xml;base64,${Buffer.from(renderDeterministicMatrixSvg(qrPayload || String(data.id)), 'utf8').toString('base64')}`;

  return {
    mpPaymentId: String(data.id),
    providerMode: 'mercadopago_live',
    qrCodePayload: qrPayload,
    qrCodeSvgOrBase64: imgSrc,
    status: data.status === 'approved' ? 'approved' : 'pending',
  };
}

export async function fetchMercadoPagoPaymentStatus(
  mpPaymentId: string,
  mpAccessToken: string,
): Promise<{ approved: boolean; status: string; externalReference: string | null }> {
  const res = await fetch(`https://api.mercadopago.com/v1/payments/${encodeURIComponent(mpPaymentId)}`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${mpAccessToken}`,
      Accept: 'application/json',
    },
  });
  if (!res.ok) {
    throw new Error(`Mercado Pago Verify HTTP ${res.status}`);
  }
  const data = (await res.json()) as { status?: string; external_reference?: string | null };
  return {
    approved: data.status === 'approved',
    status: data.status || 'unknown',
    externalReference: data.external_reference ?? null,
  };
}
