# HybridScan

A free Android OBD2 scanner with extra hybrid data for the 2010-2015 Toyota Prius. No ads, account, paywall or internet permission.

> **Status:** working on a 2012 Prius with a Veepeak OBDCheck VP11 adapter. Other cars and adapters have not been confirmed. The hybrid formulas come from other owners, so check anything surprising with another tool before you buy parts.

<p><img src="docs/dash.png" width="240" alt="Dash screen"> <img src="docs/battery.png" width="240" alt="Battery blocks screen"> <img src="docs/codes.png" width="240" alt="Trouble codes screen"></p>

Screenshots show simulated data.

## What it does

- **Dash and sensors:** live engine data, with low and high values
- **Hybrid battery:** voltage and resistance for all 14 blocks, temperatures, current, and which block is lowest most often
- **Codes:** stored, pending and permanent codes from the engine and hybrid computers, freeze frame, and emissions readiness
- **Self-tests:** misfire counts per cylinder, when the car reports them
- **Recording:** saves a drive as a CSV file

## What you need

- Android 8 or newer
- A classic Bluetooth ELM327 adapter. Bluetooth LE-only, Wi-Fi and USB adapters do not work.

## Which cars

| Car | Expected support |
|---|---|
| 2010-2015 Prius | Everything above (confirmed on a 2012) |
| Other gas cars, 2008 and newer | Engine data, codes, self-tests |
| Gas cars, 1996-2007 | Engine data and codes |
| Other hybrids | Engine data. Hybrid readings may be missing or wrong. |

It does not read ABS, airbag, body or separate transmission computer codes.

## Install

1. Download `HybridScan.apk` from the Releases page and open it on your phone.
2. Pair the adapter in Android's Bluetooth settings.
3. Turn the car on, open HybridScan, and tap **Connect**.

## Safety and privacy

- The app only sends read requests, except **Clear codes**, which asks you to confirm.
- Do not use it while driving. Record the drive or have a passenger watch.
- Nothing leaves the phone unless you save or copy it. Connection logs include the VIN, so remove it before posting one.

## Disclaimer

**Use HybridScan at your own risk.** It is provided as is, with no warranty, and its readings may be wrong. It does not replace a qualified mechanic. Do not use it while driving. To the fullest extent permitted by law, the authors and contributors are not liable for any injury, damage or loss from using it. Read the full [disclaimer and limitation of liability](DISCLAIMER.md).

## Build

No Gradle or Android Studio needed. On Ubuntu 24.04:

```sh
sudo apt-get install -y aapt apksigner zipalign dalvik-exchange android-sdk-platform-23 default-jdk-headless nodejs
node test/test.js
./build.sh
```

`test/ui.py` also clicks through the screens in a browser. It needs Python with Playwright.

Set `KEYSTORE` and `KEYSTORE_PASS` to sign with your own key. **Never commit a signing key.** Builds from GitHub Actions use a throwaway key, so they will not install over a release.

## Code layout

| Path | Purpose |
|---|---|
| `assets/core.js` | ELM327 protocol, formulas and code descriptions |
| `assets/app.js`, `assets/index.html` | Screens |
| `src/` | Android shell: Bluetooth and file saving |
| `test/sim.js` | Simulated adapter and Prius |

To add a sensor, edit `STD` (standard data) or `HYB` (Prius hybrid data) in `assets/core.js`, then add a check to `test/test.js`.

## Credits

The Gen 3 Prius formulas come from the [PriusChat custom PID thread](https://priuschat.com/threads/geniii-prius-custom-pids-for-torque-app.98693/). Sample replies and cross-checks come from [OBDb/Toyota-Prius #3286](https://github.com/OBDb/Toyota-Prius/pull/3286).

Not affiliated with or endorsed by Toyota. Prius is a trademark of its owner, used here only to describe compatibility.

[MIT license](LICENSE)
