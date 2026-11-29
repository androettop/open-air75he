/* The bootloader occupies 0x08000000..0x08005000. The identity block (VID/PID/version) is at
   0x08020000 and the bootloader config block (IAP bit) at 0x08020800, so FLASH ends there.
   The AT32F405 has 96 KB of RAM; 32 KB are used. */
MEMORY
{
  FLASH : ORIGIN = 0x08005000, LENGTH = 0x1B000
  RAM   : ORIGIN = 0x20000000, LENGTH = 32K
}
