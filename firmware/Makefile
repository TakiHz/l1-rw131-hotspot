# Cross-Compilation Makefile — Link One L1-RW131 (Broadcom BCM5356 MIPS 74K)
# Target Flash Budget: 2 MB SPI Flash (25Q16) -> Agent binary target < 36 KB

PROFILE ?= ecos
ifeq ($(PROFILE),ecos)
  CC := mipsel-ecos-elf-gcc
  CFLAGS := -Os -mips32r2 -D__ECOS -ffunction-sections -fdata-sections -Wall -Wextra
else
  CC := mipsel-openwrt-linux-uclibc-gcc
  CFLAGS := -Os -mips32 -ffunction-sections -fdata-sections -Wall -Wextra
endif

LDFLAGS := -Wl,--gc-sections -s
SRCS := src/l1_crypto_hmac.c src/l1_hotspot_agent.c
OBJS := $(SRCS:.c=.o)

all: libl1hotspot.a

%.o: %.c
	$(CC) $(CFLAGS) -Iinclude -c $< -o $@

libl1hotspot.a: $(OBJS)
	$(AR) rcs $@ $^

clean:
	rm -f $(OBJS) libl1hotspot.a
