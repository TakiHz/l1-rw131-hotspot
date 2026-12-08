# Link One L1-RW131 — Custom Hotspot Firmware & Render.com Cloud

Plataforma integrada de **Hotspot Wi-Fi Comercial via Pix (Mercado Pago)** + **Laboratório Forense `.bin` (2 MB SPI Flash `25Q16`)** + **Agente Embarcado ANSI C (`BCM5356`)** para o roteador **Link One L1-RW131** (16 MB SDRAM / 2 MB Flash, sem modificações físicas de hardware).

## Arquitetura (Opção 3 — Cloud-First + Risco-Zero de Brick)

- **Portal Cativo Mobile (`/`)**: Redirecionamento automático (`HTTP 302` via `/generate_204`, `/hotspot-detect.html`, `/ncsi.txt`), teste gratuito único de **2 minutos** com velocidade controlada (`1024 kbps`), planos iniciais **R$ 10,00 (1h)** e **R$ 20,00 (3h)** via Pix QR Code + Copia e Cola, com confirmação **100% server-side** via Webhook do Mercado Pago.
- **Console Administrativo Render (`/admin`)**: Gerenciamento em tempo real dos planos e durações, credenciais Mercado Pago, revogação instantânea de sessões, telemetria dos roteadores e **Inspetor Forense de Firmware `.bin`**.
- **Painel Local `192.168.1.1` (`/router-ui` & `firmware/`)**: Configuração administrativa protegida por senha com varredura de redes Wi-Fi 2.4 GHz, seleção da rede de origem (cliente WPA2 STA), configuração do SSID aberto sem senha, reinício suave do rádio sem regravar a Flash e atualizador `.bin` com trava anti-brick.
- **Agente Embarcado ANSI C (`firmware/`)**: Implementação estática sem `malloc` para MIPS32 (`Broadcom BCM5356` eCos RTOS SDK / OpenWrt Legacy `brcm47xx`), com `SHA-256` + `HMAC-SHA256`, cliente HTTPS `BearSSL` (~28 KB) e validador de partição `25Q16` (`<= 1.835.008` bytes + Broadcom TRX `HDR0` CRC32).

## Comandos

```bash
npm start                              # Inicia servidor + simulador L1-RW131
npm test                               # Executa suíte completa de testes
npm run fw:pack                        # Gera data/L1RW131_HOTSPOT_V1.bin validado
npm run fw:inspect -- caminho/oem.bin  # Audita um firmware original Link One / dump 25Q16
```
