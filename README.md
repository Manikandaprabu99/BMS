# BMS Ticket Monitor - Cinepolis BSR Mall, Chennai 🎬

Two ways to catch ₹50-₹70 seats on BookMyShow:

- **Pulse, the Android app** (recommended): your phone checks the
  cinema page itself and rings like an alarm clock, even when it's locked.
  No laptop and no Twilio.
- **The laptop version**: a Python app that phones you through Twilio. See
  [Laptop version](#laptop-version-twilio-call).

Both only read the public theatre page over plain HTTP. There is no browser
automation and no auto-booking: when it rings, open BookMyShow and book the
seat yourself.

## Pulse (Android app)

### Install

On your Android phone, open this repo's **Releases** page, download the latest
`pulse-vX.Y.Z.apk` and tap it. Android asks once to allow installs from
your browser. A newer release installs over the old one and keeps your
settings.

It needs Android 14 or newer, or Android 12-13 with the latest Google Play
system update: BookMyShow only answers HTTP/2, and that is where Android has it.

### Use

1. Tap the cinema name to change the theatre: paste its BookMyShow cinema
   link (`…/cinemas/<city>/<name>/buytickets/<CODE>/…`). The default is
   Cinepolis BSR Mall, OMR.
2. Pick a movie, or type the name before booking opens. Then pick a language
   and a day.
3. Drag the price band. The seat map lights the price tiers that will ring.
4. Tap **Start the radar**. The first time, it asks for four things so the
   alarm can't be missed: notifications, ringing over the lock screen,
   unrestricted battery, and alarm volume.

The radar reads the page every minute (10 s to 5 min in settings) and shows
each show as a blip on a 24-hour dial. When seats in your band open, it rings
on the alarm volume for up to 10 minutes. **Book on BookMyShow** silences it
and opens the cinema page. If BookMyShow refuses requests, the app says so and
waits longer between looks. Back (button or gesture) leaves the radar running
and returns to the first screen, where **Back to the radar** leads back to it.

#### Look

The palette button on the first screen (or **Look** in settings) opens the
Look sheet. Every choice applies at once and stays on that phone.

- **Style** changes the whole app, not just its colours:
  - **Pulse**: the mix, with the seat wave, the radar dial and kinetic type.
  - **Radar**: graphite and lime with mono type. The alarm locks on to the show.
  - **Seat wave**: light and calm. It has movie chips, a tab and seat map per
    show, and a ring countdown. The alarm marks the seats that opened.
  - **Kinetic**: black, red and square. The movie name is the title, the
    countdown is giant, and the alarm floods the screen with "SEATS. NOW.".
- **Mode**: the style's own (Seat wave is light, the rest dark), Dark, Light,
  or Phone, which follows Android's dark theme.
- **Colour**: the style's own colour, twelve presets (Lime, Mint, Aqua, Sky,
  Blue, Violet, Orchid, Rose, Coral, Amber, Gold, Mono) or **Custom**. Custom
  has Hue, Vivid and Bright sliders and takes a hex code. Every colour stays
  readable in both modes.
- **App icon**: twelve designs (Reel beat, Film strip, Clapperboard, Beat
  strip, Ticket, Radar ping, Seat wave, Dot P, Popcorn, Front row, Seat alarm,
  3D glasses).
  - The home-screen icon shows the chosen design in the look's colour, and the
    notification icon and colour follow it.
  - The icon changes after you leave the app. Some launchers then move or drop
    the shortcut; if yours does, add it again from the app drawer.
- **Motion**: Calm keeps the screens still (no sweeps, waves or bobbing
  letters).
- **Shuffle** picks a random style and colour.

### Web demo

https://manikandaprabu99.github.io/BMS/ runs the same screens with made-up
movies. A browser can't read BookMyShow, so the demo only plays pretend.

### Publish with GitHub Actions

One-time setup in the repo's **Settings**:

1. **Pages**: set **Source** to **GitHub Actions**. Free Pages needs a public
   repo.
2. **Secrets and variables > Actions**: add the release signing key as
   `ANDROID_KEYSTORE_BASE64` (the keystore file, base64-encoded),
   `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` and `ANDROID_KEY_PASSWORD`.
   To make a key:

```bash
keytool -genkeypair -keystore seat-radar-release.keystore -alias seat-radar \
  -keyalg RSA -keysize 4096 -validity 10000 -dname "CN=Seat Radar"
base64 -w0 seat-radar-release.keystore > seat-radar-release.keystore.b64
```

Keep the keystore and its password safe and use the same key for every
release: Android won't install an update signed with a different key.

Then:

- Every push to `main` that changes `web/` publishes the web demo
  (workflow **Web demo**).
- `git tag v1.0.0 && git push origin v1.0.0` runs the unit tests, builds a
  signed APK and attaches it to a new release (workflow **Android app**).
  **Run workflow** on that workflow builds a test APK without a release.

### Build locally

Needs Node 22, JDK 21 and the Android SDK.

```bash
npm ci
npm run android:sync          # copies web/ into the Android project
cd android && ./gradlew testDebugUnitTest assembleDebug
```

`npm run web:serve` serves the web demo at http://localhost:8080.

## Laptop version (Twilio call)

Pick a movie and click **Start monitoring**. The app watches BookMyShow about
once a minute and **phones you** as soon as a ₹60 ticket (the ₹50-₹70 band)
opens for that movie.

### Setup

```bash
pip install -r requirements.txt
```

The phone call uses [Twilio](https://www.twilio.com):

1. Sign up for the free trial. From the Console home page, copy the
   **Account SID** (it starts with `AC`, not `SK`) and the **Auth Token**.
2. A new trial can't buy a phone number. Open **Communications > Voice >
   Overview > Try out Voice**: the trial number shown there is your
   `TWILIO_FROM_PHONE`. It can only call the mobile you verified at sign-up.
3. Under **Voice > Settings > Geo permissions**, allow calls to India.
4. Add these to `.env`:

```
TWILIO_ACCOUNT_SID=ACxxxxxxxxxxxxxxxx
TWILIO_AUTH_TOKEN=xxxxxxxxxxxxxxxx
TWILIO_FROM_PHONE=+1xxxxxxxxxx    # the Try out Voice trial number
TWILIO_TO_PHONE=+91xxxxxxxxxx     # your verified mobile (or type it on the screen)
```

A trial account can't play the app's own message, so the call plays a Twilio
sample message instead of the movie and show time. When your phone rings,
check the screen for the details. After you upgrade the Twilio account,
restart the app and the call reads out the ticket details.

### Run

```bash
./run.sh          # or: python3 app.py
```

From Windows PowerShell, run `wsl ./run.sh` (PowerShell has no `python3`).
If you use Windows Python instead (`py app.py`) on the office network, first
set `$env:REQUESTS_CA_BUNDLE` to a PEM file that includes the company root
certificate, or the call fails with `CERTIFICATE_VERIFY_FAILED`. Set it in the
terminal, not in `.env`: WSL doesn't need it.

Open http://127.0.0.1:5000, then:

1. Click **Test call** once to check that your phone rings.
2. In **Movie name**, open the list to see the movies on the theatre page for
   the selected day, or type to filter it. Click a language chip to watch one
   version only, for example `Ramayana (Tamil)`. If booking hasn't opened yet,
   type the name as BookMyShow will show it. The date is optional: leave it
   empty to watch today and the next 6 days.
3. **Show timings** lists the movie's shows for the day you tap, with the
   screen and the lowest open price. Shows with ₹50-₹70 seats open are
   highlighted, and green dots mark the days being watched. Click a show to
   open BookMyShow.
4. Click **Start monitoring**. Keep the laptop awake while it runs.

When ₹50-₹70 seats are open for a show, you get a call (and a pop-up on the
screen). It calls again only for newly opened shows, at most 3 times, then
stops. If Twilio cannot be reached, it tries the call again on the next check
(up to 3 times per show).

Show timings reuse the pages the monitor reads: each day's page is read at
most once every 5 minutes, so browsing days adds few requests.

### Optional settings (.env)

| Setting | Default | Meaning |
|---|---|---|
| `CHECK_INTERVAL_SECONDS` | 60 | Seconds between checks (minimum 30) |
| `DAYS_AHEAD` | 7 | Days to watch when no date is picked |
| `MAX_CALLS` | 3 | Calls per run before it stops |
| `CITY`, `THEATRE_SLUG`, `THEATRE_CODE`, `THEATRE_NAME` | Cinepolis BSR Mall | Theatre to watch |

If BookMyShow starts refusing requests, the status line says so and the app
waits longer between checks.

The status dot under the projector is green while checks work and amber when
the last check failed (the status line says why). It turns red if the screen
loses its connection to the app: nothing is checked then, so run `./run.sh`
again.
