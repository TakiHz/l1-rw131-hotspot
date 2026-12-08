# Canonical Specification — Link One L1-RW131 Hotspot & Render Cloud

## 1. Refero & Unslop Design Direction Lock
- **Product:** Sistema comercial de Hotspot Wi-Fi via Pix (Mercado Pago) e console central + laboratório forense de firmware para o roteador Link One L1-RW131 (Broadcom BCM5356, 16 MB RAM, 2 MB SPI Flash `25Q16`).
- **Character:** Tático, instrumental, exato.
- **World:** Instrumentação de telecomunicações e hardware embarcado — superfície clara Apple `#f5f5f7` no Portal Cativo Mobile para leitura imediata em celulares; Bento Grid de `6px` gap no Console Administrativo com tipografia limpa, números tabulares (`font-variant-numeric: tabular-nums`) e ícones lineares Lucide (`stroke-width: 1.75`).
- **Moments:** (1) Bloco Pix QR Code + Copia-e-Cola com detecção automática de aprovação via servidor; (2) Visualizador físico das partições da Flash SPI `25Q16` (`2.048 KB`) no Inspetor Forense `.bin`.
- **Signature:** Telemetria em tempo real do rádio repetidor (`STA + AP Aberto`) com cronômetro monotônico de corte de sessão.

## 2. Síntese do Conselho de Fronteira (Camada 2)
- **Argônio (Segurança & Estado):** Confirmação de pagamento exclusivamente server-side via Webhook Mercado Pago (`x-signature` HMAC + consulta `GET /v1/payments/:id`); protocolo roteador↔Render assinado com `HMAC-SHA256` + timestamp + nonce anti-replay; bloqueio de bypass DNS forçando porta 53 local e bloqueando DoT `853`.
- **Carbono (Arquitetura & Contratos):** Node.js 22/24 com TypeScript nativo (`--experimental-strip-types`), persistência dual transparente (`PostgreSQL` no Render + `node:sqlite` local/testes), módulo C ANSI portável com `BearSSL` (`~28 KB` Flash, `~22 KB` RAM estática) e inspetor binário TRX/CFE/OEM.
- **Neônio (UX/UI Unslop):** Zero gradientes roxos/azuis, zero emojis em rótulos, escala estrita de 4px, Bento Grid Apple no painel administrativo e portal cativo mobile ultra-leve (`< 18 KB`) que abre instantaneamente.
- **Hidrogênio (Ponytail / YAGNI):** 1 único Web Service no Render (`talix080@gmail.com`) + banco SQL persistente, zero frameworks pesados, zero dependências nativas C++ no Node.

## 3. Requisitos Funcionais (`REQ-*`)
- **REQ-01 (Repetidor & Painel Local `192.168.1.1`):** Autenticação admin, scan de redes Wi-Fi 2.4 GHz, seleção de rede de origem com senha, criação de SSID aberto sem senha, reinício de conexão sem regravar Flash e upload seguro de `.bin` (`< 8 KB` gzipped).
- **REQ-02 (Teste Gratuito 2 Minutos):** Duração exata de `120s`, velocidade limitada configurável (padrão `1024 kbps`), bloqueio de repetição por MAC + identificador de dispositivo e encerramento automático.
- **REQ-03 (Planos Pagos Administráveis):** Planos iniciais `R$ 10,00 — 1 hora` e `R$ 20,00 — 3 horas`, totalmente editáveis pelo administrador no Render.com.
- **REQ-04 (Mercado Pago Pix Server-Side):** Geração de Pix QR Code + Copia-e-Cola, recebimento de Webhook no Render, validação no servidor e liberação automática para o roteador sem depender do navegador do cliente.
- **REQ-05 (Comunicação Roteador ↔ Render Segura):** API REST HTTPS autenticada por `HMAC-SHA256` (`X-Router-Id`, `X-Router-Timestamp`, `X-Router-Nonce`, `X-Router-Signature`) + cliente C `BearSSL` com *Trust Anchors* pinados.
- **REQ-06 (Forense `.bin` & Empacotador `L1RW131_HOTSPOT_V1.bin`):** Inspetor binário capaz de identificar cabeçalhos OEM Tenda/Link One, Broadcom `HDR0` TRX, CFE, NVRAM, SquashFS/LZMA, eCos vs Linux 2.4, CRC32 e validar limite rígido da Flash `25Q16` (`2 MB`) antes de gerar `L1RW131_HOTSPOT_V1.bin`.
