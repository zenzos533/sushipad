# Work on SushiPad remotely

Clone this private repo with your personal GitHub account. Your home PC is not needed for editing the source.

- `kindle/app`: reader, Home, Library, and related UI.
- `kindle/control.lua`: app protocol for layout and reading commands.
- `studio`: native Android bridge, Android manifest, and the Studio WebView UI.
- `releases/SushiPadStudio-1.5.7.apk`: current signed phone build.

To build an unsigned APK on Windows, install the Android 34 SDK platform, build-tools 35.0.0, and Android Studio’s bundled Java runtime. Then run:

```powershell
pwsh -File .\build-studio.ps1
```

If your SDK or Java lives elsewhere, pass `-SdkRoot` and `-JavaHome`. The build does not install anything, and signing keys are not included. Use the shipped signed APK if you just want to run it. For device testing the Kindle needs its existing app runtime; this checkout intentionally does not contain any device setup or firmware files.

Live gaps: full-screen system icons still appear on the physical Kindle. The 15-minute Folio hotspot handoff is not implemented. Do not mistake either for a shipped fix.
