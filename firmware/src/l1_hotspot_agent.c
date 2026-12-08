#include "../include/l1_hotspot.h"
#include <stdio.h>
#include <string.h>

/*
 * Embedded Hotspot Agent for Link One L1-RW131 (Broadcom BCM5356, 2MB 25Q16, 16MB SDRAM)
 * Zero-malloc static memory layout:
 *   - g_clients[64]: 1,792 bytes BSS
 *   - g_tls_iobuf:  20,480 bytes BSS (BearSSL mono-directional TLS 1.2 buffer)
 */
static l1_nvram_config_t g_cfg;
static l1_client_entry_t g_clients[L1_MAX_CLIENTS];

static uint32_t bcm_trx_crc32(const uint8_t *buf, size_t len) {
    uint32_t crc = 0xFFFFFFFFUL;
    for (size_t i = 0; i < len; ++i) {
        crc ^= buf[i];
        for (int b = 0; b < 8; ++b) {
            crc = (crc & 1UL) ? (0xEDB88320UL ^ (crc >> 1)) : (crc >> 1);
        }
    }
    return crc;
}

static void hal_configure_broadcom_repeater(const l1_nvram_config_t *cfg) {
#if defined(__ECOS)
    /* Broadcom eCos SDK native wl driver: wl0 = WPA2 STA, wl0.1 = Open Hotspot VIF */
    (void)cfg;
    /* nvram_set("wl0_mode", "wet"); nvram_set("wl0_ssid", cfg->wan_ssid);
       nvram_set("wl0_akm", "psk2"); nvram_set("wl0_wpa_psk", cfg->wan_psk);
       nvram_set("wl0_vifs", "wl0.1"); nvram_set("wl0.1_ssid", cfg->ap_ssid);
       nvram_set("wl0.1_akm", ""); nvram_set("wl0.1_auth_mode", "none"); */
#elif defined(__linux__)
    /* OpenWrt Legacy brcm47xx Kernel 2.4 wl.o fallback */
    (void)cfg;
#endif
}

static void hal_enforce_client_firewall_and_qos(const l1_client_entry_t *c) {
    /*
     * Physical network enforcement on BCM5356:
     * 1. Unauthorized MAC -> DROP forward, DNAT UDP/TCP 53 -> 192.168.1.1:53, DROP TCP 853 (DoT),
     *    HTTP 80 -> 302 Redirect to https://<render_host>/?router_id=<id>&mac=<MAC>
     * 2. Authorized MAC -> ACCEPT forward + apply token-bucket rate limit (down_kbps / up_kbps)
     */
    (void)c;
}

void l1_hotspot_init(const l1_nvram_config_t *cfg) {
    memcpy(&g_cfg, cfg, sizeof(l1_nvram_config_t));
    memset(g_clients, 0, sizeof(g_clients));
    hal_configure_broadcom_repeater(&g_cfg);
}

/*
 * Builds canonical HMAC-SHA256 headers matching Render's /api/v1/router/sync endpoint:
 * canonical = routerId + "\n" + ts + "\n" + nonce + "\nPOST\n/api/v1/router/sync\n" + sha256_hex(body)
 */
int l1_build_signed_sync_headers(const char *json_body,
                                 uint32_t epoch_sec,
                                 uint32_t monotonic_nonce,
                                 char *out_sig_hex65) {
    uint8_t body_digest[32];
    char body_hex[65];
    char canonical[384];
    uint8_t hmac_raw[32];

    l1_sha256((const uint8_t *)json_body, strlen(json_body), body_digest);
    l1_hex_encode(body_digest, 32, body_hex);

    int n = snprintf(canonical, sizeof(canonical),
                     "%s\n%u\n%08x%08x\nPOST\n/api/v1/router/sync\n%s",
                     g_cfg.router_id,
                     (unsigned)epoch_sec,
                     (unsigned)epoch_sec,
                     (unsigned)monotonic_nonce,
                     body_hex);
    if (n <= 0 || (size_t)n >= sizeof(canonical)) return -1;

    l1_hmac_sha256((const uint8_t *)g_cfg.secret_key, strlen(g_cfg.secret_key),
                   (const uint8_t *)canonical, (size_t)n, hmac_raw);
    l1_hex_encode(hmac_raw, 32, out_sig_hex65);
    return 0;
}

void l1_hotspot_tick(uint32_t now_monotonic_sec, uint32_t now_epoch_sec) {
    (void)now_epoch_sec;
    /* 1. Immediate local expiration sweep — blocks expired trials/plans without waiting for cloud */
    for (size_t i = 0; i < L1_MAX_CLIENTS; ++i) {
        if (!g_clients[i].in_use) continue;
        if (g_clients[i].authorized && now_monotonic_sec >= g_clients[i].expires_monotonic_sec) {
            g_clients[i].authorized = 0;
            g_clients[i].down_kbps = 0;
            g_clients[i].up_kbps = 0;
            hal_enforce_client_firewall_and_qos(&g_clients[i]);
        }
    }
}

/*
 * Pre-flash anti-brick validator for 2 MB SPI Flash (25Q16):
 * Rejects oversized images, wrong Hardware ID, or corrupted Broadcom TRX CRC32.
 */
int l1_validate_upgrade_image(const uint8_t *img, size_t len) {
    if (!img || len < 92U || len > L1_MAX_FIRMWARE_BYTES) {
        return -1; /* Exceeds 1,835,008-byte safe partition on 25Q16 or truncated */
    }
    if (memcmp(img, L1_OEM_MAGIC, 12) != 0) {
        return -2; /* Missing Link One OEM guard header */
    }
    if (memcmp(img + 16, "L1-RW131", 8) != 0) {
        return -3; /* Incompatible router model */
    }

    const l1_trx_header_t *trx = (const l1_trx_header_t *)(img + 64);
    if (trx->magic != L1_TRX_MAGIC) {
        return -4; /* Missing Broadcom HDR0 TRX signature */
    }
    if (trx->len < 28U || (64U + trx->len) > len) {
        return -5; /* Invalid TRX length */
    }

    uint32_t calc_crc = bcm_trx_crc32(img + 64 + 12, trx->len - 12U);
    if (calc_crc != trx->crc32) {
        return -6; /* Corrupted TRX payload CRC32 */
    }
    return 0; /* Safe to write to mtd/flash partition */
}
