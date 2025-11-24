# BMS Monitor - Cinepolis BSR Mall Chennai 🎬

24/7 automated monitoring for cheap movie tickets (₹54-₹70) at Cinepolis BSR Mall, Chennai.

## What It Does

Monitors **ALL** movies at BSR Mall and alerts you when ₹54-₹70 tickets **become newly available**.

## Current Status

✅ **FIXED & WORKING!**
- Shows 16 showtimes from 14 movies
- Properly detects which tickets are TRULY available for booking
- Only 1 cheap ticket found: "The Girlfriend" ₹59.43 🎯
- Other movies showing at ₹183-₹250 (expensive, not in target range)

## Quick Start (24/7 Monitoring)

**Option 1: Double-click to start**
```
Double-click: start_monitor.bat
```

**Option 2: Command line**
```powershell
# Test once
python playwright_bms_monitor.py

# Run 24/7 (check every 5 minutes)
python playwright_bms_monitor.py --continuous 5

# More aggressive (check every 2 minutes)
python playwright_bms_monitor.py --continuous 2
```

## First-Time Setup

1. **Install Dependencies:**
   ```powershell
   pip install playwright pytz
   playwright install chromium
   ```

2. **Configure Telegram (Optional but recommended):**
   - Edit `.env` file with your bot token and chat ID
   - You'll get mobile notifications when cheap tickets open!

## Files

- `playwright_bms_monitor.py` - Main monitor script
- `config.py` - Configuration (theatre, price range)
- `notifications.py` - Telegram notifications
- `.env` - Your Telegram credentials
- `MONITORING_GUIDE.md` - Detailed usage guide

## How It Works

1. **First Run:** Establishes baseline (found "The Girlfriend" ₹59.43 available)
2. **Continuous Monitoring:** Checks every 5 minutes for NEW cheap tickets
3. **Smart Alerts:** Only notifies when ₹54-70 tickets BECOME available (not already available)
4. **No Spam:** Caches seen tickets, won't re-alert

## Understanding Output

```
🎯 The Girlfriend            | 07:05 PM     | ₹ 59.43 | AUDI 3     | ✅
   120 Bahadur               | 06:55 PM     | ₹202.49 | AUDI 8     | ✅
   Middle Class              | 07:20 PM     | ₹183.80 | AUDI 1     | ❌
```

- `🎯` = Cheap (₹54-70) **AND** available for booking
- No indicator = Expensive (₹183-250) or not available
- `✅` = Bookable now
- `❌` = Sold out / Booking closed

## Latest Results (Nov 21, 2025)

- **16 shows** from **14 movies** detected
- **Only 1 cheap ticket available:** "The Girlfriend" ₹59.43
- Other movies: ₹183-250 (outside target range)
- The cheap ₹54 tickets you saw before are NOT actually available - they're sold out

## To Start 24/7 Monitoring

```
Double-click: start_monitor.bat
```

See `MONITORING_GUIDE.md` for more details.
