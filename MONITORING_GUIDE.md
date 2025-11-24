# 🎬 BMS Monitor - Quick Start Guide

## ✅ What's Fixed:

1. **Tracks ALL movies** - Not just ones with cheap tickets
2. **Monitors 24/7** - Continuous checking mode
3. **Smart Alerts** - Only notifies when ₹54-70 tickets become **newly available**
4. **Target indicator** - 🎯 shows which movies are in your price range

## 🚀 Usage:

### Run Once (Test Mode):
```bash
python playwright_bms_monitor.py
```

### Run Continuously (24/7 Mode):
```bash
# Check every 5 minutes (default)
python playwright_bms_monitor.py --continuous

# Check every 2 minutes
python playwright_bms_monitor.py --continuous 2

# Check every 10 minutes
python playwright_bms_monitor.py --continuous 10
```

### Stop Monitoring:
Press `Ctrl+C`

## 📊 What You'll See:

### During Monitoring:
- 🎯 = Movie in your ₹54-70 target range
- ✅ = Tickets available
- ❌ = Sold out

### Alerts Only When:
1. Tickets in ₹54-70 range
2. **Newly** become available (weren't available before)
3. Actually available (not sold out)

## Example Output:

```
🔍 Found 15 total showtimes

🎯 Kaantha            | 07:40 PM | ₹54.35 | AUDI 6  | ✅  <- YOUR TARGET!
   Avatar 3          | 08:00 PM | ₹250   | IMAX    | ✅  <- Too expensive
🎯 Mask               | 07:40 PM | ₹54.35 | AUDI 2  | ✅  <- YOUR TARGET!
   Dune 3            | 09:00 PM | ₹180   | AUDI 1  | ❌  <- Sold out

✓ Total shows: 15 | In target range ₹54.0-₹70.0: 2
```

## 🎯 The Goal:

Monitor will run continuously and **ONLY alert you** when cheap tickets (₹54-70) 
that were previously unavailable become available. This is perfect for catching
tickets the moment they're released!

## 💡 Pro Tips:

1. **First run** will show all currently available cheap tickets
2. **Subsequent runs** only alert when NEW cheap tickets appear
3. Set check interval based on how fast tickets sell (2-5 minutes recommended)
4. Run in background with `nohup` or as a Windows service for true 24/7
