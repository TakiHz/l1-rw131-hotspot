# C4 Architecture — Link One L1-RW131 Hotspot Ecosystem

## Level 1 — System Context
- **Wi-Fi Customer (Mobile/Laptop):** Connects to open SSID transmitted by Link One L1-RW131, redirected to Render Captive Portal, activates 2-min free trial or pays Pix (`R$ 10 / 1h`, `R$ 20 / 3h`).
- **Link One L1-RW131 Router (BCM5356, 2MB Flash, 16MB RAM):** Operates as simultaneous Wi-Fi Client (STA) + Open AP, intercepts unauthorized traffic/DNS, enforces bandwidth & session TTL, syncs via HTTPS (`BearSSL` + `HMAC-SHA256`) with Render.
- **Render.com Central Server (`talix080@gmail.com`):** Hosts Captive Portal, Admin Bento Console, Forensics `.bin` Lab, Router Control API, and Virtual L1-RW131 Simulator.
- **Mercado Pago API:** Generates Pix charges and pushes signed payment approval webhooks to Render.

## Level 2 — Containers & Modules
1. `src/server.ts` — HTTP/REST server, static/SSR UI router, graceful shutdown, healthcheck (`/api/health`).
2. `src/db.ts` — Dual persistence adapter (`PostgreSQL` schema `l1_rw131_hotspot` on Render / `node:sqlite` locally).
3. `src/crypto-auth.ts` — Router `HMAC-SHA256` + anti-replay nonce verifier, captive URL HMAC signer, admin auth, Mercado Pago webhook verifier.
4. `src/mercadopago.ts` — Mercado Pago Pix v1 integration + RFC-compliant BR Code EMV Pix generator & SVG QR renderer for instant sandbox verification.
5. `src/forensics.ts` — Binary `.bin` firmware analyzer (CFE, NVRAM, TRX `HDR0`, OEM Tenda/Link One headers, eCos vs Linux 2.4 fingerprint, `25Q16` 2 MB flash budget & CRC32 check).
6. `src/simulator.ts` — Virtual Link One L1-RW131 daemon exercising the exact `HMAC-SHA256` router sync protocol, repeater radio state, QoS limits, and session expiry loop.
7. `src/ui/` — Semantic HTML5 + Modern CSS (`@container`, Apple Bento Grid `6px` gap, Lucide icons `stroke-width: 1.75`) for Captive Portal (`/`), Admin Console (`/admin`), and Local Router `192.168.1.1` Preview (`/router-ui`).
8. `firmware/` — Portable ANSI C embedded hotspot agent (`BearSSL` TLS client, `HMAC-SHA256`, eCos/Linux2.4 firewall & token-bucket shaper, `< 6 KB` gzipped `192.168.1.1` WebUI, and `mk_l1rw131_bin.ts` image packer).
