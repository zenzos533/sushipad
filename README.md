# SushiPad
Private source snapshot for the Kindle reader and its Android companion.

- Kindle reader source: `kindle/`, build `20261215_1258_reader_simple`.
- Android Studio companion source: `studio/`, version 1.5.7.
- Verified, signed Android package: `releases/SushiPadStudio-1.5.7.apk`.

The Kindle folder contains app source, not a firmware image or a device setup package. It uses the runtime already configured on the development Kindle. Keep signing material, device setup, personal notebooks, book files, device identities, layouts, and USB backups out of Git. No Folio data is included. Hotspot Folio refresh is not implemented in this snapshot.
