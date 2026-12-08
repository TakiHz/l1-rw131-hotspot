#ifndef L1_HOTSPOT_H
#define L1_HOTSPOT_H

#include <stdint.h>
#include <stddef.h>

/* Physical Hardware Constraints: Link One L1-RW131 (Broadcom BCM5356) */
#define L1_FLASH_TOTAL_BYTES      (2U * 1024U * 1024U)   /* 2 MB Winbond/GD 25Q16 SPI */
#define L1_CFE_RESERVED_BYTES     (192U * 1024U)         /* CFE Bootloader */
#define L1_NVRAM_RESERVED_BYTES   (64U * 1024U)          /* Broadcom NVRAM + RF Cal */
#define L1_MAX_FIRMWARE_BYTES     (L1_FLASH_TOTAL_BYTES - L1_CFE_RESERVED_BYTES - L1_NVRAM_RESERVED_BYTES)

#define L1_MAX_CLIENTS            64U
#define L1_TRX_MAGIC              0x30524448UL           /* "HDR0" little-endian */
#define L1_OEM_MAGIC              "LINKONE-OEM1"

typedef struct {
    uint8_t  mac[6];
    uint32_t ipv4_be;
    uint8_t  in_use;
    uint8_t  authorized;
    uint16_t down_kbps;
    uint16_t up_kbps;
    uint32_t expires_monotonic_sec;
    uint32_t bucket_tokens_bytes;
    uint32_t bytes_down;
    uint32_t bytes_up;
} l1_client_entry_t;

typedef struct {
    char     router_id[24];
    char     secret_key[64];
    char     render_host[96];
    char     wan_ssid[33];
    char     wan_psk[65];
    char     ap_ssid[33];
    char     admin_user[16];
    char     admin_pass_sha256[65];
    uint16_t render_port;
    uint8_t  ap_open;
} l1_nvram_config_t;

typedef struct {
    uint32_t magic;          /* 0x30524448 "HDR0" */
    uint32_t len;            /* Total TRX length */
    uint32_t crc32;          /* Broadcom un-inverted CRC32 from offset 12 */
    uint32_t flag_version;
    uint32_t offsets[3];
} __attribute__((packed)) l1_trx_header_t;

/* Pure ANSI C SHA-256 & HMAC-SHA256 (< 2.4 KB MIPS32 text) */
void l1_sha256(const uint8_t *data, size_t len, uint8_t out_digest[32]);
void l1_hmac_sha256(const uint8_t *key, size_t key_len,
                    const uint8_t *msg, size_t msg_len,
                    uint8_t out_mac[32]);
void l1_hex_encode(const uint8_t *in, size_t len, char *out_hex);

/* Embedded Hotspot State Machine & Flash Guard */
void l1_hotspot_init(const l1_nvram_config_t *cfg);
void l1_hotspot_tick(uint32_t now_monotonic_sec, uint32_t now_epoch_sec);
int  l1_validate_upgrade_image(const uint8_t *img, size_t len);

#endif /* L1_HOTSPOT_H */
