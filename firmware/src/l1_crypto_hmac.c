#include "../include/l1_hotspot.h"
#include <string.h>

static const uint32_t K256[64] = {
    0x428a2f98UL, 0x71374491UL, 0xb5c0fbcfUL, 0xe9b5dba5UL, 0x3956c25bUL, 0x59f111f1UL, 0x923f82a4UL, 0xab1c5ed5UL,
    0xd807aa98UL, 0x12835b01UL, 0x243185beUL, 0x550c7dc3UL, 0x72be5d74UL, 0x80deb1feUL, 0x9bdc06a7UL, 0xc19bf174UL,
    0xe49b69c1UL, 0xefbe4786UL, 0x0fc19dc6UL, 0x240ca1ccUL, 0x2de92c6fUL, 0x4a7484aaUL, 0x5cb0a9dcUL, 0x76f988daUL,
    0x983e5152UL, 0xa831c66dUL, 0xb00327c8UL, 0xbf597fc7UL, 0xc6e00bf3UL, 0xd5a79147UL, 0x06ca6351UL, 0x14292967UL,
    0x27b70a85UL, 0x2e1b2138UL, 0x4d2c6dfcUL, 0x53380d13UL, 0x650a7354UL, 0x766a0abbUL, 0x81c2c92eUL, 0x92722c85UL,
    0xa2bfe8a1UL, 0xa81a664bUL, 0xc24b8b70UL, 0xc76c51a3UL, 0xd192e819UL, 0xd6990624UL, 0xf40e3585UL, 0x106aa070UL,
    0x19a4c116UL, 0x1e376c08UL, 0x2748774cUL, 0x34b0bcb5UL, 0x391c0cb3UL, 0x4ed8aa4aUL, 0x5b9cca4fUL, 0x682e6ff3UL,
    0x748f82eeUL, 0x78a5636fUL, 0x84c87814UL, 0x8cc70208UL, 0x90befffaUL, 0xa4506cebUL, 0xbef9a3f7UL, 0xc67178f2UL
};

#define ROR32(x, n) (((x) >> (n)) | ((x) << (32U - (n))))

static void sha256_transform(uint32_t state[8], const uint8_t block[64]) {
    uint32_t w[64];
    for (int i = 0; i < 16; ++i) {
        w[i] = ((uint32_t)block[i * 4] << 24) |
               ((uint32_t)block[i * 4 + 1] << 16) |
               ((uint32_t)block[i * 4 + 2] << 8) |
               ((uint32_t)block[i * 4 + 3]);
    }
    for (int i = 16; i < 64; ++i) {
        uint32_t s0 = ROR32(w[i - 15], 7) ^ ROR32(w[i - 15], 18) ^ (w[i - 15] >> 3);
        uint32_t s1 = ROR32(w[i - 2], 17) ^ ROR32(w[i - 2], 19) ^ (w[i - 2] >> 10);
        w[i] = w[i - 16] + s0 + w[i - 7] + s1;
    }

    uint32_t a = state[0], b = state[1], c = state[2], d = state[3];
    uint32_t e = state[4], f = state[5], g = state[6], h = state[7];

    for (int i = 0; i < 64; ++i) {
        uint32_t S1 = ROR32(e, 6) ^ ROR32(e, 11) ^ ROR32(e, 25);
        uint32_t ch = (e & f) ^ ((~e) & g);
        uint32_t temp1 = h + S1 + ch + K256[i] + w[i];
        uint32_t S0 = ROR32(a, 2) ^ ROR32(a, 13) ^ ROR32(a, 22);
        uint32_t maj = (a & b) ^ (a & c) ^ (b & c);
        uint32_t temp2 = S0 + maj;

        h = g; g = f; f = e; e = d + temp1;
        d = c; c = b; b = a; a = temp1 + temp2;
    }

    state[0] += a; state[1] += b; state[2] += c; state[3] += d;
    state[4] += e; state[5] += f; state[6] += g; state[7] += h;
}

void l1_sha256(const uint8_t *data, size_t len, uint8_t out_digest[32]) {
    uint32_t state[8] = {
        0x6a09e667UL, 0xbb67ae85UL, 0x3c6ef372UL, 0xa54ff53aUL,
        0x510e527fUL, 0x9b05688cUL, 0x1f83d9abUL, 0x5be0cd19UL
    };
    uint8_t pad[128];
    size_t full_blocks = len / 64U;
    for (size_t i = 0; i < full_blocks; ++i) {
        sha256_transform(state, data + (i * 64U));
    }

    size_t rem = len % 64U;
    memset(pad, 0, sizeof(pad));
    if (rem > 0) memcpy(pad, data + (full_blocks * 64U), rem);
    pad[rem] = 0x80U;

    size_t total_pad = (rem < 56U) ? 64U : 128U;
    uint64_t bit_len = (uint64_t)len * 8ULL;
    for (int i = 0; i < 8; ++i) {
        pad[total_pad - 1U - (size_t)i] = (uint8_t)(bit_len >> (i * 8));
    }
    sha256_transform(state, pad);
    if (total_pad == 128U) sha256_transform(state, pad + 64U);

    for (int i = 0; i < 8; ++i) {
        out_digest[i * 4]     = (uint8_t)(state[i] >> 24);
        out_digest[i * 4 + 1] = (uint8_t)(state[i] >> 16);
        out_digest[i * 4 + 2] = (uint8_t)(state[i] >> 8);
        out_digest[i * 4 + 3] = (uint8_t)(state[i]);
    }
}

void l1_hmac_sha256(const uint8_t *key, size_t key_len,
                    const uint8_t *msg, size_t msg_len,
                    uint8_t out_mac[32]) {
    uint8_t k_block[64];
    uint8_t o_key_pad[64];
    uint8_t i_key_pad[64];
    uint8_t inner_hash[32];

    memset(k_block, 0, sizeof(k_block));
    if (key_len > 64U) {
        l1_sha256(key, key_len, k_block);
    } else if (key_len > 0) {
        memcpy(k_block, key, key_len);
    }

    for (size_t i = 0; i < 64U; ++i) {
        o_key_pad[i] = k_block[i] ^ 0x5cU;
        i_key_pad[i] = k_block[i] ^ 0x36U;
    }

    /* Static scratch avoids dynamic malloc on 16MB SDRAM */
    static uint8_t inner_buf[2048];
    size_t capped = (msg_len > sizeof(inner_buf) - 64U) ? (sizeof(inner_buf) - 64U) : msg_len;
    memcpy(inner_buf, i_key_pad, 64U);
    if (capped > 0) memcpy(inner_buf + 64U, msg, capped);
    l1_sha256(inner_buf, 64U + capped, inner_hash);

    uint8_t outer_buf[96];
    memcpy(outer_buf, o_key_pad, 64U);
    memcpy(outer_buf + 64U, inner_hash, 32U);
    l1_sha256(outer_buf, 96U, out_mac);
}

void l1_hex_encode(const uint8_t *in, size_t len, char *out_hex) {
    static const char lut[] = "0123456789abcdef";
    for (size_t i = 0; i < len; ++i) {
        out_hex[i * 2]     = lut[(in[i] >> 4) & 0x0FU];
        out_hex[i * 2 + 1] = lut[in[i] & 0x0FU];
    }
    out_hex[len * 2] = '\0';
}
