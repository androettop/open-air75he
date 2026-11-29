# vendor/

- `synopsys-usb-otg/`: copy of synopsys-usb-otg 0.5.0 (MIT/Apache-2.0) with a single change in
  `src/bus.rs` (`poll()`): if the CID register reads 0 (as on the AT32F405 OTG_HS), `0x2000` is used
  instead so that SETUP packets are reported to `usb-device`.
