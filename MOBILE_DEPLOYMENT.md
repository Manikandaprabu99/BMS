# 📱 Mobile Deployment Guide - Android (Termux)

Run the BMS monitor on your Android phone 24/7 without a laptop!

## Option 1: Cloud Deployment (Recommended - FREE)

### Deploy to Render.com (Best Free Option)

1. **Push code to GitHub:**
   ```bash
   git init
   git add .
   git commit -m "BMS Monitor"
   git branch -M main
   git remote add origin YOUR_GITHUB_URL
   git push -u origin main
   ```

2. **Deploy on Render.com:**
   - Go to https://render.com (Sign up free)
   - Click "New +" → "Web Service"
   - Connect your GitHub repo
   - Settings:
     - **Name:** bms-monitor
     - **Environment:** Python 3
     - **Build Command:** `pip install -r requirements_playwright.txt && playwright install chromium`
     - **Start Command:** `python playwright_bms_monitor.py --continuous`
   - Add Environment Variables:
     - `TELEGRAM_BOT_TOKEN` = 8564413532:AAGEIvWGPsTJ-DXhta8GErg8n_pptgiTpYY
     - `TELEGRAM_CHAT_ID` = 863667314
     - `CHECK_INTERVAL_SECONDS` = 10
     - `MIN_PRICE` = 54.00
     - `MAX_PRICE` = 70.00
   - Click "Create Web Service"

3. **Done!** Monitor runs 24/7 in cloud, sends Telegram alerts to your phone! 📱

---

## Option 2: Termux (Android Phone Directly)

### Step 1: Install Termux
- Download from F-Droid: https://f-droid.org/en/packages/com.termux/
- DON'T use Play Store version (outdated)

### Step 2: Setup Termux
```bash
# Update packages
pkg update && pkg upgrade -y

# Install Python and dependencies
pkg install -y python git nodejs

# Install pip packages
pip install playwright pytz python-dotenv requests

# Install Playwright browsers (this takes time!)
playwright install chromium
```

### Step 3: Get Your Code
```bash
# Clone from GitHub (if you pushed it)
git clone YOUR_GITHUB_URL
cd BMS

# OR transfer from laptop using:
# 1. Termux: pkg install openssh
# 2. Termux: sshd (note the port)
# 3. Laptop: scp -P PORT -r BMS/ termux@PHONE_IP:/data/data/com.termux/files/home/
```

### Step 4: Configure
```bash
# Edit .env file
nano .env

# Set:
# CHECK_INTERVAL_SECONDS=10
# TELEGRAM_BOT_TOKEN=your_token
# TELEGRAM_CHAT_ID=your_chat_id
```

### Step 5: Run 24/7
```bash
# Start monitor
python playwright_bms_monitor.py --continuous

# To run in background:
nohup python playwright_bms_monitor.py --continuous > monitor.log 2>&1 &

# Check if running:
ps aux | grep python

# View logs:
tail -f monitor.log

# Stop:
pkill python
```

### Step 6: Auto-start on Boot (Optional)
```bash
# Create startup script
mkdir -p ~/.termux/boot
nano ~/.termux/boot/start-monitor.sh

# Add:
#!/data/data/com.termux/files/usr/bin/bash
cd ~/BMS
python playwright_bms_monitor.py --continuous > monitor.log 2>&1 &

# Make executable:
chmod +x ~/.termux/boot/start-monitor.sh

# Install Termux:Boot from F-Droid
# Monitor will auto-start when phone boots!
```

---

## Option 3: GitHub Actions (FREE - Cloud)

### Create `.github/workflows/monitor.yml`:
```yaml
name: BMS Monitor

on:
  schedule:
    - cron: '*/1 * * * *'  # Every minute
  workflow_dispatch:

jobs:
  monitor:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v3
      - uses: actions/setup-python@v4
        with:
          python-version: '3.10'
      - name: Install dependencies
        run: |
          pip install playwright pytz python-dotenv requests
          playwright install chromium
      - name: Run monitor
        env:
          TELEGRAM_BOT_TOKEN: ${{ secrets.TELEGRAM_BOT_TOKEN }}
          TELEGRAM_CHAT_ID: ${{ secrets.TELEGRAM_CHAT_ID }}
        run: python playwright_bms_monitor.py
```

Add secrets in GitHub repo settings.

---

## Configuration Options

### Check Interval:

**In `.env` file:**
```bash
# Fast (10 seconds)
CHECK_INTERVAL_SECONDS=10

# Medium (30 seconds)  
CHECK_INTERVAL_SECONDS=30

# Slow (1 minute)
CHECK_INTERVAL_SECONDS=60

# Very slow (5 minutes)
CHECK_INTERVAL_SECONDS=300
```

**OR via command line:**
```bash
# 10 seconds
python playwright_bms_monitor.py --continuous 10

# 30 seconds
python playwright_bms_monitor.py --continuous 30

# 60 seconds (1 minute)
python playwright_bms_monitor.py --continuous 60
```

---

## Troubleshooting

### Termux Issues:
- **Permission denied:** Run `termux-setup-storage` first
- **Playwright fails:** Reinstall with `playwright install --with-deps chromium`
- **Battery drain:** Reduce check interval to 60+ seconds

### Cloud Issues:
- **Render timeout:** Their free tier has limits, use 30+ second intervals
- **GitHub Actions:** Limited to 2000 minutes/month free

---

## Best Option for You:

✅ **Render.com** - Best free option, runs 24/7, no phone battery drain
✅ **Termux** - Good if you want local control, but drains battery
✅ **GitHub Actions** - Good for hourly checks, not real-time

**I recommend Render.com for true 24/7 monitoring!**
