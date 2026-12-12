"""
BMS Ticket Monitor
==================
Watches one BookMyShow theatre for a movie and phones you (Twilio) as soon as
a ticket in your price band (default Rs 50-70, the "60 rupee ticket") opens.
Plain HTTP polling only: no browser automation and no booking.
"""

import bisect
import math
import os
import re
import threading
import time
from datetime import datetime, timedelta

import pytz
import requests
from dotenv import load_dotenv
from flask import Flask, jsonify, render_template, request
from flask_socketio import SocketIO, emit

load_dotenv()

try:
    from twilio.base.exceptions import TwilioRestException
    from twilio.http.http_client import TwilioHttpClient
    from twilio.rest import Client as TwilioClient
    from twilio.twiml.voice_response import VoiceResponse
    TWILIO_AVAILABLE = True
except ImportError:
    TWILIO_AVAILABLE = False

app = Flask(__name__)
app.config["SECRET_KEY"] = os.getenv("SECRET_KEY", "bms-monitor-secret-2025")

# Local-only by default; override HOST / ALLOWED_ORIGINS only behind auth.
HOST = os.getenv("HOST", "127.0.0.1")
PORT = int(os.getenv("PORT", 5000))
_default_origins = ",".join(f"http://{h}:{PORT}" for h in ("127.0.0.1", "localhost"))
ALLOWED_ORIGINS = os.getenv("ALLOWED_ORIGINS", _default_origins).split(",")
socketio = SocketIO(app, cors_allowed_origins=ALLOWED_ORIGINS, async_mode="threading")


def _env(name, default=""):
    # .env values may carry an inline "# comment"
    return os.getenv(name, default).split("#")[0].strip()


def _env_int(name, default, low, high):
    try:
        value = int(_env(name, str(default)))
    except ValueError:
        value = default
    return min(high, max(low, value))


class Config:
    CITY = _env("CITY", "chennai")
    THEATRE_CODE = _env("THEATRE_CODE", "CBMC")
    THEATRE_SLUG = _env("THEATRE_SLUG", "cinepolis-bsr-mall-omr-thoraipakkam")
    THEATRE_NAME = _env("THEATRE_NAME", "Cinepolis: BSR Mall, OMR, Thoraipakkam")
    TIMEZONE = pytz.timezone("Asia/Kolkata")

    TWILIO_ACCOUNT_SID = _env("TWILIO_ACCOUNT_SID")
    TWILIO_AUTH_TOKEN = _env("TWILIO_AUTH_TOKEN")
    TWILIO_FROM_PHONE = _env("TWILIO_FROM_PHONE")
    TWILIO_TO_PHONE = _env("TWILIO_TO_PHONE")

    # Polite on purpose: BookMyShow blocks clients that poll too fast.
    POLL_SECONDS = _env_int("CHECK_INTERVAL_SECONDS", 60, 30, 3600)
    DAYS_AHEAD = _env_int("DAYS_AHEAD", 7, 1, 14)
    MAX_CALLS = _env_int("MAX_CALLS", 3, 1, 10)


DEFAULT_MIN_PRICE = 50.0
DEFAULT_MAX_PRICE = 70.0
MAX_BACKOFF_SECONDS = 900
CALL_RETRY_LIMIT = 3
CALL_TIMEOUT_SECONDS = 20

# ============================================================================
# STATE
# ============================================================================


class MonitorState:
    def __init__(self):
        self.active = False
        self.thread = None
        # Bumped on every start; a loop from an older run sees the change and exits.
        self.generation = 0
        self.movie_name = ""
        self.date = None  # None = today and the next DAYS_AHEAD - 1 days
        self.min_price = DEFAULT_MIN_PRICE
        self.max_price = DEFAULT_MAX_PRICE
        self.phone = ""
        self.status = "Idle"
        self.problem = ""  # why the last check failed, if it did
        self.last_check = None  # last time a BookMyShow page was actually read
        self.calls_made = 0

    def to_dict(self):
        return {
            "active": self.active,
            "movie_name": self.movie_name,
            "date": self.date.strftime("%Y-%m-%d") if self.date else None,
            "min_price": self.min_price,
            "max_price": self.max_price,
            "status": self.status,
            "problem": self.problem,
            "last_check": self.last_check.strftime("%Y-%m-%d %H:%M:%S") if self.last_check else None,
            "calls_made": self.calls_made,
            "max_calls": Config.MAX_CALLS,
        }


monitor = MonitorState()
_monitor_lock = threading.Lock()
# One call at a time, so the check after an unclear Twilio error sees only its own call
_call_lock = threading.Lock()
_last_test_call = float("-inf")
# Trial accounts refuse the app's own message and allow only Twilio's templates
TRIAL_TEMPLATE_URL = "https://webhooks.twilio.com/v1/Voice/Template/voice_text_to_speech"
_trial_template = False


def emit_log(msg, level="info"):
    socketio.emit("log", {"message": msg, "level": level})
    print(f"[{level.upper()}] {msg}")


def now_ist():
    return datetime.now(Config.TIMEZONE)

# ============================================================================
# PHONE CALL (Twilio)
# ============================================================================


def normalize_phone(raw):
    """Indian mobile in any common form -> E.164 (+91XXXXXXXXXX); '' if invalid."""
    raw = (raw or "").strip()
    digits = re.sub(r"\D", "", raw)
    if raw.startswith("+"):
        number = "+" + digits
    elif len(digits) == 10:
        number = "+91" + digits
    elif len(digits) == 11 and digits.startswith("0"):
        number = "+91" + digits[1:]
    elif len(digits) == 12 and digits.startswith("91"):
        number = "+" + digits
    else:
        return ""
    return number if 11 <= len(number) <= 16 else ""


def mask_phone(number):
    if not number:
        return ""
    return number[:3] + "*" * max(0, len(number) - 5) + number[-2:]


def call_target(phone=""):
    return normalize_phone(phone) or normalize_phone(Config.TWILIO_TO_PHONE)


def twilio_keys_set():
    return bool(TWILIO_AVAILABLE and Config.TWILIO_ACCOUNT_SID
                and Config.TWILIO_AUTH_TOKEN and Config.TWILIO_FROM_PHONE)


def _error_text(e):
    return str(getattr(e, "msg", "") or e)


def _recent_call_sids(client, to):
    return {c.sid for c in client.calls.list(to=to, from_=Config.TWILIO_FROM_PHONE, limit=20)}


def _is_trial_refusal(e):
    msg = str(e.msg).lower()
    return "trial account" in msg and "parameter" in msg


def _create_call(client, voice, to):
    global _trial_template
    if not _trial_template:
        try:
            return client.calls.create(twiml=str(voice), to=to, from_=Config.TWILIO_FROM_PHONE)
        except TwilioRestException as e:
            if not _is_trial_refusal(e):
                raise
            _trial_template = True
            emit_log("Twilio trial accounts can't play the ticket details, so the call plays Twilio's "
                     "sample message. When your phone rings, check this screen.", "warning")
    return client.calls.create(url=TRIAL_TEMPLATE_URL, to=to, from_=Config.TWILIO_FROM_PHONE)


def place_call(text, to, wait=True):
    """Returns (status, detail): status is placed, failed, not_configured or
    unconfirmed (Twilio could not say whether the call was made)."""
    if not _call_lock.acquire(blocking=wait):
        return "failed", "Another call is being placed. Try again in a minute."
    try:
        return _place_call(text, to)
    finally:
        _call_lock.release()


def _place_call(text, to):
    if not twilio_keys_set():
        return "not_configured", ("Phone call is not set up: add TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN "
                                  "and TWILIO_FROM_PHONE to .env, then restart the app.")
    if not to:
        return "not_configured", "No number to call: enter your mobile number or set TWILIO_TO_PHONE in .env."
    voice = VoiceResponse()
    voice.say(text, loop=3)
    # A timeout makes a stalled request fail (and retry) instead of freezing the monitor
    client = TwilioClient(Config.TWILIO_ACCOUNT_SID, Config.TWILIO_AUTH_TOKEN,
                          http_client=TwilioHttpClient(timeout=CALL_TIMEOUT_SECONDS))
    try:
        # Also opens the connection, so an error here means no call was tried
        before = _recent_call_sids(client, to)
    except Exception as e:
        return "failed", _error_text(e)
    try:
        call = _create_call(client, voice, to)
        return "placed", call.sid
    except TwilioRestException as e:
        return "failed", _error_text(e)
    except Exception as e:
        error = _error_text(e)
    # No answer can still mean the call was made (a stalled TLS/proxy step also times out), so ask Twilio
    time.sleep(2)
    try:
        made = _recent_call_sids(client, to) - before
    except Exception:
        return "unconfirmed", f"Twilio did not answer ({error}) and could not say whether the call was made."
    if made:
        return "placed", made.pop()
    return "failed", error


def spoken_date(iso_date):
    d = datetime.strptime(iso_date, "%Y-%m-%d")
    return f"{d:%A} {d.day} {d:%B}"


def call_message(shows):
    first = shows[0]
    more = len(shows) - 1
    extra = f", and {more} more show{'s' if more > 1 else ''}" if more else ""
    theatre = Config.THEATRE_NAME.replace(":", "")
    showtime = re.sub(r"^0(\d)", r"\1", first["showtime"])  # "2:00 PM" reads better than "02:00 PM"
    return (f"Ticket alert. {first['movie_name']}: {int(round(first['price']))} rupee tickets are open "
            f"at {theatre}, on {spoken_date(first['date'])} at {showtime}{extra}. "
            f"Open BookMyShow and book now.")

# ============================================================================
# SCRAPER (plain HTTP: no browser)
# ============================================================================

REQUEST_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        "Chrome/131.0.0.0 Safari/537.36"
    )
}
BLOCK_MARKERS = ("you have been blocked", "Just a moment", "Attention Required")
SHOW_START = '{"ShowDateTime":"'
_tls_warned = False
# The screen's movie list and show times reuse pages read in the last few minutes
PAGE_CACHE_SECONDS = 300
BLOCK_PAUSE_SECONDS = 300
_page_cache = {}  # ISO date -> (monotonic time read, "HH:MM" IST, every show on that page)
_cache_lock = threading.Lock()
_fetch_lock = threading.Lock()
_blocked_until = 0.0


class Blocked(Exception):
    pass


def build_theatre_url(day):
    return (f"https://in.bookmyshow.com/cinemas/{Config.CITY}/"
            f"{Config.THEATRE_SLUG}/buytickets/{Config.THEATRE_CODE}/{day:%Y%m%d}")


def fetch_html(url):
    global _tls_warned
    try:
        r = requests.get(url, headers=REQUEST_HEADERS, timeout=20)
    except requests.exceptions.SSLError:
        # Public read-only page with no secrets; some networks break the CA chain.
        import urllib3
        urllib3.disable_warnings()
        if not _tls_warned:
            _tls_warned = True
            emit_log("TLS check failed for BookMyShow; reading the public page without it.", "warning")
        r = requests.get(url, headers=REQUEST_HEADERS, timeout=20, verify=False)
    if r.status_code in (403, 429, 503) or (
            SHOW_START not in r.text and any(m in r.text for m in BLOCK_MARKERS)):
        raise Blocked(f"HTTP {r.status_code}")
    r.raise_for_status()
    return r.text


def _field(chunk, key):
    m = re.search(rf'"{key}":"([^"]*)"', chunk)
    return m.group(1) if m else ""


def _norm(text):
    return re.sub(r"[^a-z0-9]", "", text.lower())


def _preceding(positions, values, at):
    i = bisect.bisect_left(positions, at) - 1
    return values[i] if i >= 0 else ""


def parse_shows(html, url, movie_filter=""):
    """Shows on one theatre page: [{movie_name, language, date, showtime, screen,
    cutoff, booking_url, categories: [{name, price, available}]}]."""
    titles = [(m.start(), m.group(1)) for m in re.finditer(r'"EventTitle":"([^"]+)"', html)]
    names = [(m.start(), m.group(1)) for m in re.finditer(r'"EventName":"([^"]+)"', html)]
    title_pos, title_val = [p for p, _ in titles], [v for _, v in titles]
    name_pos, name_val = [p for p, _ in names], [v for _, v in names]
    starts = [m.start() for m in re.finditer(re.escape(SHOW_START), html)]
    wanted = _norm(movie_filter)
    if movie_filter and not wanted:
        return []  # a name with no letters or digits must not match every movie

    shows = []
    for i, start in enumerate(starts):
        movie = _preceding(title_pos, title_val, start).strip() or "Unknown"
        event_name = _preceding(name_pos, name_val, start)
        language = event_name.rsplit(" - ", 1)[-1].strip() if " - " in event_name else ""
        # Part of the title, or the whole title plus language/format words ("Ramayana (Tamil)",
        # "Ramayana 3D"); a short name alone must not match another film's "Tamil" or "IMAX"
        title = _norm(movie)
        if wanted and not (wanted in title or (title and title in wanted and any(
                wanted in _norm(n) for n in (event_name, f"{movie} {language}")))):
            continue
        chunk = html[start:starts[i + 1] if i + 1 < len(starts) else len(html)]
        stamp = _field(chunk, "ShowDateTime")
        cats_match = re.search(r'"Categories":\[(.*?)\]', chunk, re.S)
        if len(stamp) < 12 or not cats_match:
            continue

        categories = []
        for obj in re.findall(r"\{[^{}]*\}", cats_match.group(1)):
            try:
                price = float(_field(obj, "CurPrice"))
            except ValueError:
                continue
            categories.append({
                "name": _field(obj, "PriceDesc") or "Seat",
                "price": price,
                "available": _field(obj, "AvailStatus") not in ("", "0"),
            })
        if not categories:
            continue

        shows.append({
            "movie_name": movie,
            "event_name": event_name,
            "language": language,
            "date": f"{stamp[:4]}-{stamp[4:6]}-{stamp[6:8]}",
            "showtime": _field(chunk, "ShowTime") or f"{stamp[8:10]}:{stamp[10:12]}",
            "screen": _field(chunk, "ScreenName"),
            "cutoff": _field(chunk, "CutOffDateTime"),
            "stamp": stamp,
            "booking_url": url,
            "categories": categories,
        })
    return shows


def note_blocked():
    global _blocked_until
    _blocked_until = time.monotonic() + BLOCK_PAUSE_SECONDS


def remember_page(day, html, url):
    with _cache_lock:
        _page_cache[day.isoformat()] = (time.monotonic(), now_ist().strftime("%H:%M"), parse_shows(html, url))


def _cached_page(key):
    with _cache_lock:
        cached = _page_cache.get(key)
    return cached, bool(cached and time.monotonic() - cached[0] < PAGE_CACHE_SECONDS)


def day_shows(day):
    """Every show on one day's theatre page: (shows, read_at, stale). A page read in the
    last few minutes is reused, and nothing is fetched while BookMyShow is refusing."""
    key = day.isoformat()
    cached, fresh = _cached_page(key)
    if fresh:
        return cached[2], cached[1], False
    with _fetch_lock:
        cached, fresh = _cached_page(key)  # another request may have read it meanwhile
        if fresh:
            return cached[2], cached[1], False
        if time.monotonic() < _blocked_until:
            if cached:
                return cached[2], cached[1], True
            raise Blocked("refused a recent request")
        url = build_theatre_url(day)
        try:
            html = fetch_html(url)
        except (Blocked, requests.RequestException) as e:
            if isinstance(e, Blocked):
                note_blocked()
            if cached:
                return cached[2], cached[1], True
            raise
        remember_page(day, html, url)
        cached, _ = _cached_page(key)
        return cached[2], cached[1], False


def summarize(show, low, high):
    """Adds the fields the screen shows, and whether a band seat is open."""
    cats = show["categories"]
    open_band = [c["price"] for c in cats if c["available"] and low <= c["price"] <= high]
    open_any = [c["price"] for c in cats if c["available"]]
    show["price"] = min(open_band or open_any or [c["price"] for c in cats])
    show["available"] = bool(open_any)
    show["matching"] = bool(open_band)
    show["seat_categories"] = ", ".join(
        f"{c['name']} ₹{c['price']:.0f}" + ("" if c["available"] else " (sold out)") for c in cats)
    show["key"] = f"{show['stamp']}|{show['screen']}|{show['movie_name']}"
    return show


def days_to_check():
    if monitor.date:
        return [monitor.date]
    today = now_ist().date()
    return [today + timedelta(days=i) for i in range(Config.DAYS_AHEAD)]


def still_running(gen):
    return monitor.active and monitor.generation == gen


def scan(gen):
    """Bookable shows of the movie across the days to check. A page that fails does not
    discard the pages already read: {shows, titles, pages, problem}."""
    found, titles, pages, listed, problem = {}, set(), 0, 0, None
    now_stamp = now_ist().strftime("%Y%m%d%H%M")
    for n, day in enumerate(days_to_check()):
        if not still_running(gen):
            break
        if n:
            time.sleep(1.5)  # spread the page loads out
        url = build_theatre_url(day)
        try:
            html = fetch_html(url)
        except Blocked as e:
            note_blocked()
            problem = e
            break  # no more page loads until the back-off ends
        except requests.RequestException as e:
            problem = problem or e
            continue
        remember_page(day, html, url)
        pages += 1
        listed += html.count(SHOW_START)
        titles.update(re.findall(r'"EventTitle":"([^"]+)"', html))
        for show in parse_shows(html, url, monitor.movie_name):
            if show["cutoff"] and show["cutoff"] < now_stamp:
                continue  # booking already closed for this show
            if monitor.date and show["date"] != monitor.date.isoformat():
                continue  # BookMyShow redirects a day without shows to today's page
            found.setdefault(f"{show['stamp']}|{show['screen']}|{show['movie_name']}", show)
    if pages and not listed and not problem:
        problem = "no showtimes found on the theatre page; BookMyShow may have changed it"
    shows = [summarize(s, monitor.min_price, monitor.max_price) for s in found.values()]
    return {"shows": sorted(shows, key=lambda s: s["stamp"]), "titles": titles,
            "pages": pages, "problem": problem}

# ============================================================================
# MONITOR LOOP
# ============================================================================


def _sleep(seconds, gen):
    end = time.monotonic() + seconds
    while still_running(gen) and time.monotonic() < end:
        time.sleep(1)


def _alert(pending, fresh, state, gen):
    """Pops up the new open shows on screen, then calls about all of them (one call per check)."""
    band = f"₹{monitor.min_price:.0f}-{monitor.max_price:.0f}"
    for s in fresh:
        emit_log(f"🎯 {band} seats open: {s['movie_name']} {s['date']} {s['showtime']} (₹{s['price']:.2f})")
    to = call_target(monitor.phone)
    if fresh:
        # the screen alert goes first, so a slow or failing call can't delay it
        socketio.emit("status_update", monitor.to_dict())
        socketio.emit("notification", {"show": fresh[0], "count": len(pending), "call": {
            "status": "placing" if twilio_keys_set() and to else "not_configured", "to": mask_phone(to)}})
    status, detail = place_call(call_message(pending), to)
    if monitor.generation != gen:
        return  # stopped and started again while this call was being placed
    keys = {s["key"] for s in pending}
    failures = state["failures"]  # show key -> failed calls in a row about it
    if status == "placed":
        monitor.calls_made += 1
        state["called"] |= keys
        emit_log(f"📞 Calling {mask_phone(to)} ({monitor.calls_made}/{Config.MAX_CALLS})")
    elif status == "not_configured":
        state["called"] |= keys
        emit_log(f"⚠️ {detail}", "warning")
    else:  # failed or unconfirmed: call again on the next check
        for k in keys:
            failures[k] = failures.get(k, 0) + 1
        given_up = {k for k in keys if failures[k] >= CALL_RETRY_LIMIT}
        if status == "unconfirmed":
            retry = " Trying again on the next check, so you may get two calls." if keys - given_up else ""
            emit_log(f"⚠️ {detail}{retry}", "warning")
        else:
            emit_log(f"📞 Call failed: {detail}", "error")
        if given_up:
            state["called"] |= given_up
            emit_log(f"Stopped retrying the call for {len(given_up)} show(s) after "
                     f"{CALL_RETRY_LIMIT} failures.", "error")
    if fresh:
        socketio.emit("call_result", {"status": status, "to": mask_phone(to)})


def _report(result, band, state):
    """Puts one check's shows on screen; returns those with band seats open."""
    shows = result["shows"]
    matching = [s for s in shows if s["matching"]]
    socketio.emit("shows_update", {"all_shows": shows, "matching_shows": matching})
    if shows:
        emit_log(f"{len(shows)} show(s) for '{monitor.movie_name}', {len(matching)} with {band} seats open.")
        monitor.status = (f"🎯 {band} seats open in {len(matching)} show(s)" if matching
                          else f"Watching: no {band} seats open yet")
    else:
        emit_log(f"No bookable shows for '{monitor.movie_name}' yet. Still watching.")
        monitor.status = "Watching: booking not open yet"
        titles = sorted(result["titles"])
        if titles and titles != state["titles"]:
            state["titles"] = titles  # lets the user spot a misspelt movie name
            emit_log("Movies on the theatre page now: " + ", ".join(titles))
    return matching


def monitor_loop(gen):
    state = {"called": set(), "alerted": set(), "failures": {}, "titles": []}
    delay, check = Config.POLL_SECONDS, 0
    band = f"₹{monitor.min_price:.0f}-{monitor.max_price:.0f}"

    while still_running(gen):
        if monitor.date and monitor.date < now_ist().date():
            with _monitor_lock:
                if monitor.generation != gen:
                    return
                monitor.active = False
                monitor.status = "The watched date has passed. Stopped."
            emit_log("⏹️ The watched date has passed, so monitoring stopped.", "warning")
            socketio.emit("status_update", monitor.to_dict())
            return
        check += 1
        monitor.status = f"Checking… (#{check})"
        socketio.emit("status_update", monitor.to_dict())
        pages, problem = 0, None
        try:
            result = scan(gen)
            if not still_running(gen):
                break
            pages, problem = result["pages"], result["problem"]
            if pages:
                monitor.last_check = now_ist()
                matching = _report(result, band, state)
                pending = [s for s in matching if s["key"] not in state["called"]]
                open_keys = {s["key"] for s in pending}
                # a show whose seats closed again starts with a clean retry count
                state["failures"] = {k: n for k, n in state["failures"].items() if k in open_keys}
                if pending:
                    fresh = [s for s in pending if s["key"] not in state["alerted"]]
                    state["alerted"] |= {s["key"] for s in fresh}
                    _alert(pending, fresh, state, gen)
        except Exception as e:  # one bad check must not end monitoring
            problem = f"{type(e).__name__}: {e}"

        if monitor.generation != gen:
            return
        if isinstance(problem, Blocked):
            delay = max(Config.POLL_SECONDS, min(delay * 2, MAX_BACKOFF_SECONDS))
            monitor.problem = f"BookMyShow is refusing requests ({problem}); retrying in {delay // 60} min"
        else:
            delay = Config.POLL_SECONDS
            monitor.problem = f"Check failed ({problem}); retrying in {delay} s" if problem else ""
        if monitor.problem:
            emit_log(f"⚠️ {monitor.problem}", "warning")
            monitor.status = (f"{monitor.status} · ⚠️ {monitor.problem}" if pages
                              else f"⚠️ {monitor.problem}")
        if monitor.calls_made >= Config.MAX_CALLS:
            monitor.active = False
            monitor.status = f"Called you {monitor.calls_made} time(s). Stopped."
            socketio.emit("monitoring_complete", {
                "message": f"Called you {monitor.calls_made} time(s), so monitoring stopped. Start again to keep watching."})
        socketio.emit("status_update", monitor.to_dict())
        _sleep(delay, gen)

    if monitor.generation == gen and not monitor.active and monitor.calls_made < Config.MAX_CALLS:
        monitor.status = "Stopped"
        socketio.emit("status_update", monitor.to_dict())

# ============================================================================
# ROUTES
# ============================================================================


def _fail(message):
    return jsonify({"success": False, "error": message}), 400


def _price(value, default):
    """A price from the form; empty means the default, and 0 is a real price."""
    price = default if value is None or value == "" else float(value)
    if not math.isfinite(price):
        raise ValueError(price)
    return price


@app.route("/")
def index():
    return render_template("index.html")


@app.route("/api/config", methods=["GET"])
def get_config():
    to = call_target()
    return jsonify({
        "theatre_name": Config.THEATRE_NAME,
        "twilio_keys_set": twilio_keys_set(),
        "call_to": mask_phone(to),
        "poll_seconds": Config.POLL_SECONDS,
        "days_ahead": Config.DAYS_AHEAD,
        "max_calls": Config.MAX_CALLS,
        "min_price": DEFAULT_MIN_PRICE,
        "max_price": DEFAULT_MAX_PRICE,
    })


@app.route("/api/theatre", methods=["GET"])
def theatre_day():
    """Movies and show times on the theatre page for one day (today if no date)."""
    today = now_ist().date()
    raw = request.args.get("date") or ""
    try:
        day = datetime.strptime(raw, "%Y-%m-%d").date() if raw else today
        low = _price(request.args.get("min_price"), DEFAULT_MIN_PRICE)
        high = _price(request.args.get("max_price"), DEFAULT_MAX_PRICE)
    except (TypeError, ValueError):
        return _fail("Use a YYYY-MM-DD date and numbers for the prices.")
    if not today <= day <= today + timedelta(days=13):
        return _fail("Pick a date from today up to two weeks ahead.")
    if low < 0 or high < low:
        return _fail("Min price must be 0 or more and not above max price.")
    try:
        shows, read_at, stale = day_shows(day)
    except Blocked:
        return jsonify({"success": False,
                        "error": "BookMyShow is refusing requests right now. Try again in a few minutes."}), 503
    except requests.RequestException as e:
        return jsonify({"success": False, "error": f"Could not read the theatre page ({type(e).__name__})."}), 502

    now_stamp = now_ist().strftime("%Y%m%d%H%M")
    movies = {}
    for raw_show in shows:
        if raw_show["date"] != day.isoformat():
            continue  # BookMyShow redirects a day without shows to today's page
        show = summarize(dict(raw_show), low, high)
        movie = movies.setdefault(show["movie_name"], {"name": show["movie_name"], "languages": [], "shows": {}})
        if show["language"] and show["language"] not in movie["languages"]:
            movie["languages"].append(show["language"])
        movie["shows"].setdefault(f"{show['stamp']}|{show['screen']}", {
            "time": show["showtime"], "stamp": show["stamp"], "screen": show["screen"],
            "event_name": show["event_name"], "language": show["language"],
            "price": show["price"], "available": show["available"],
            "matching": show["matching"], "closed": bool(show["cutoff"] and show["cutoff"] < now_stamp),
            "seats": show["seat_categories"],
        })
    for movie in movies.values():
        movie["shows"] = sorted(movie["shows"].values(), key=lambda s: s["stamp"])
    return jsonify({"success": True, "date": day.isoformat(), "read_at": read_at, "stale": stale,
                    "booking_url": build_theatre_url(day),
                    "movies": sorted(movies.values(), key=lambda m: m["name"].lower())})


@app.route("/api/start", methods=["POST"])
def start_monitoring():
    data = request.get_json(silent=True) or {}
    movie = (data.get("movie_name") or "").strip()
    if not movie:
        return _fail("Enter a movie name.")
    if not _norm(movie):
        return _fail("Type the movie name in English letters, as BookMyShow shows it.")

    day = None
    if data.get("date"):
        try:
            day = datetime.strptime(data["date"], "%Y-%m-%d").date()
        except ValueError:
            return _fail("Date must be YYYY-MM-DD.")
        if day < now_ist().date():
            return _fail("That date is in the past.")

    try:
        low = _price(data.get("min_price"), DEFAULT_MIN_PRICE)
        high = _price(data.get("max_price"), DEFAULT_MAX_PRICE)
    except (TypeError, ValueError):
        return _fail("Prices must be numbers.")
    if low < 0 or high < low:
        return _fail("Min price must be 0 or more and not above max price.")

    raw_phone = (data.get("mobile") or "").strip()
    phone = normalize_phone(raw_phone)
    if raw_phone and not phone:
        return _fail("Enter a 10-digit mobile number (or +country code).")

    with _monitor_lock:
        if monitor.active:
            return _fail("Already monitoring. Stop it first.")
        monitor.generation += 1
        gen = monitor.generation
        monitor.movie_name, monitor.date = movie, day
        monitor.min_price, monitor.max_price = low, high
        monitor.phone, monitor.calls_made = phone, 0
        monitor.last_check, monitor.problem = None, ""
        monitor.active = True
        monitor.status = "Starting…"
        monitor.thread = threading.Thread(target=monitor_loop, args=(gen,), daemon=True)
        monitor.thread.start()

    to = call_target(phone)
    where = day.isoformat() if day else f"today and the next {Config.DAYS_AHEAD - 1} days"
    emit_log(f"Watching '{movie}' at {Config.THEATRE_NAME} for {where}, "
             f"₹{low:.0f}-{high:.0f} seats, every {Config.POLL_SECONDS} s.")
    if twilio_keys_set() and to:
        emit_log(f"📞 Will call {mask_phone(to)} when they open (max {Config.MAX_CALLS} calls).")
    else:
        emit_log("⚠️ Phone call is not set up, so alerts will only show on this screen. "
                 "See README for the Twilio settings.", "warning")
    return jsonify({"success": True})


@app.route("/api/stop", methods=["POST"])
def stop_monitoring():
    with _monitor_lock:
        monitor.active = False
        monitor.status = "Stopped by user"
    socketio.emit("status_update", monitor.to_dict())
    return jsonify({"success": True})


@app.route("/api/status", methods=["GET"])
def get_status():
    return jsonify(monitor.to_dict())


@app.route("/api/test-call", methods=["POST"])
def test_call():
    global _last_test_call
    data = request.get_json(silent=True) or {}
    raw_phone = (data.get("mobile") or "").strip()
    to = normalize_phone(raw_phone) if raw_phone else call_target()
    if raw_phone and not to:
        return _fail("Enter a 10-digit mobile number (or +country code).")
    if time.monotonic() - _last_test_call < 30:
        return _fail("A test call was just placed. Wait 30 seconds.")
    status, detail = place_call("This is a test call from your B M S ticket monitor. Phone alerts are working.",
                                to, wait=False)
    if status in ("placed", "unconfirmed"):
        _last_test_call = time.monotonic()
    if status == "unconfirmed":
        return _fail(f"{detail} If your phone does not ring within a minute, try again.")
    if status != "placed":
        return _fail(detail)
    emit_log(f"📞 Test call placed to {mask_phone(to)}")
    return jsonify({"success": True, "to": mask_phone(to)})


@socketio.on("connect")
def handle_connect():
    emit("status_update", monitor.to_dict())


if __name__ == "__main__":
    to = call_target()
    print(f"BMS Ticket Monitor: {Config.THEATRE_NAME}, checks every {Config.POLL_SECONDS} s")
    print("Phone call:", f"ready, calls {mask_phone(to)}" if twilio_keys_set() and to else "NOT set up (see README)")
    print(f"Open http://{HOST}:{PORT}")
    socketio.run(app, host=HOST, port=PORT, debug=False, allow_unsafe_werkzeug=True)
