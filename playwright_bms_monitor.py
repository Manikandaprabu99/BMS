"""
BookMyShow Cinepolis BSR Mall Monitor - Playwright + MCP
=======================================================
Robust ticket availability monitor with exact notification format
"""

import asyncio
import json
import re
import hashlib
from datetime import datetime, timedelta
from pathlib import Path
from typing import List, Dict, Optional, Set
import pytz
from playwright.async_api import async_playwright, Page, Browser, TimeoutError as PlaywrightTimeout

# ============================================================================
# CONFIGURATION
# ============================================================================

class Config:
    """Configuration for the BMS monitor"""
    
    # Theatre details
    CITY = "chennai"
    THEATRE_NAME = "Cinepolis, BSR Mall"
    THEATRE_CODE = "CBMC"  # Cinepolis BSR Mall code (Updated: Nov 21, 2025)
    THEATRE_URL = f"https://in.bookmyshow.com/cinemas/{CITY}/cinepolis-bsr-mall-omr-thoraipakkam/{THEATRE_CODE}"
    
    # Price range
    MIN_PRICE = 54.0
    MAX_PRICE = 70.0
    
    # Timezone
    TIMEZONE = pytz.timezone("Asia/Kolkata")
    
    # Browser settings
    HEADLESS = True
    TIMEOUT = 30000  # 30 seconds
    
    # Retry settings
    MAX_RETRIES = 3
    RETRY_DELAY = 5  # seconds
    
    # Anti-bot measures
    USER_AGENTS = [
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/119.0.0.0 Safari/537.36",
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
    ]
    
    # Cache file
    CACHE_FILE = Path("bms_cache.json")
    
    # Notification settings
    WEBHOOK_URL = None  # Set to your webhook URL
    EMAIL_SMTP_HOST = "smtp.gmail.com"
    EMAIL_SMTP_PORT = 587
    EMAIL_FROM = ""  # Set your email
    EMAIL_PASSWORD = ""  # Set your app password
    EMAIL_TO = ""  # Set recipient email


# ============================================================================
# STATE CACHE MANAGER
# ============================================================================

class StateCache:
    """Manages state caching to avoid duplicate notifications"""
    
    def __init__(self, cache_file: Path):
        self.cache_file = cache_file
        self.cache = self._load_cache()
    
    def _load_cache(self) -> Dict:
        """Load cache from file"""
        if self.cache_file.exists():
            try:
                with open(self.cache_file, 'r', encoding='utf-8') as f:
                    return json.load(f)
            except Exception as e:
                print(f"⚠️  Error loading cache: {e}")
        return {"shows": {}, "last_run": None}
    
    def _save_cache(self):
        """Save cache to file"""
        try:
            with open(self.cache_file, 'w', encoding='utf-8') as f:
                json.dump(self.cache, f, indent=2, ensure_ascii=False)
        except Exception as e:
            print(f"⚠️  Error saving cache: {e}")
    
    def get_show_hash(self, movie: str, showtime: str, date: str) -> str:
        """Generate unique hash for a show"""
        key = f"{date}|{movie}|{showtime}"
        return hashlib.md5(key.encode()).hexdigest()
    
    def is_new_availability(self, movie: str, showtime: str, date: str, available: bool) -> bool:
        """Check if this is a new availability (state changed to available)"""
        show_hash = self.get_show_hash(movie, showtime, date)
        
        if show_hash not in self.cache["shows"]:
            # First time seeing this show
            self.cache["shows"][show_hash] = {
                "movie": movie,
                "showtime": showtime,
                "date": date,
                "available": available,
                "last_notified": datetime.now(Config.TIMEZONE).isoformat() if available else None
            }
            self._save_cache()
            return available  # Notify if available
        
        # Check if state changed from not available to available
        previous_state = self.cache["shows"][show_hash]["available"]
        
        if not previous_state and available:
            # State changed to available - notify!
            self.cache["shows"][show_hash]["available"] = available
            self.cache["shows"][show_hash]["last_notified"] = datetime.now(Config.TIMEZONE).isoformat()
            self._save_cache()
            return True
        
        # Update state but don't notify
        if previous_state != available:
            self.cache["shows"][show_hash]["available"] = available
            self._save_cache()
        
        return False
    
    def update_last_run(self):
        """Update last run timestamp"""
        self.cache["last_run"] = datetime.now(Config.TIMEZONE).isoformat()
        self._save_cache()
    
    def cleanup_old_entries(self, days: int = 1):
        """Remove cache entries older than specified days"""
        today = datetime.now(Config.TIMEZONE).date()
        to_remove = []
        
        for show_hash, data in self.cache["shows"].items():
            try:
                show_date = datetime.fromisoformat(data["date"]).date()
                if (today - show_date).days > days:
                    to_remove.append(show_hash)
            except:
                to_remove.append(show_hash)
        
        for show_hash in to_remove:
            del self.cache["shows"][show_hash]
        
        if to_remove:
            print(f"🧹 Cleaned up {len(to_remove)} old cache entries")
            self._save_cache()


# ============================================================================
# SHOW DATA MODEL
# ============================================================================

class Show:
    """Represents a movie show"""
    
    def __init__(self, movie_name: str, showtime: str, availability: str,
                 price: Optional[float] = None, screen: Optional[str] = None, 
                 booking_url: Optional[str] = None):
        self.movie_name = movie_name
        self.showtime = showtime
        self.availability = availability
        self.available = availability == "Available"  # For backward compatibility
        self.price = price
        self.screen = screen or "N/A"
        self.booking_url = booking_url or "N/A"
    
    def to_dict(self) -> Dict:
        """Convert to dictionary"""
        return {
            "movie_name": self.movie_name,
            "showtime": self.showtime,
            "available": self.available,
            "price": self.price,
            "booking_url": self.booking_url
        }
    
    def is_in_price_range(self) -> bool:
        """Check if price is in target range"""
        if self.price is None:
            return False
        return Config.MIN_PRICE <= self.price <= Config.MAX_PRICE


# ============================================================================
# PLAYWRIGHT BROWSER MANAGER
# ============================================================================

class BrowserManager:
    """Manages Playwright browser instance with anti-bot measures"""
    
    def __init__(self):
        self.browser: Optional[Browser] = None
        self.playwright = None
    
    async def __aenter__(self):
        """Context manager entry"""
        await self.start()
        return self
    
    async def __aexit__(self, exc_type, exc_val, exc_tb):
        """Context manager exit"""
        await self.close()
    
    async def start(self):
        """Start browser"""
        self.playwright = await async_playwright().start()
        
        # Launch with enhanced anti-bot settings
        self.browser = await self.playwright.chromium.launch(
            headless=Config.HEADLESS,
            args=[
                '--disable-blink-features=AutomationControlled',
                '--disable-dev-shm-usage',
                '--no-sandbox',
                '--disable-setuid-sandbox',
                '--disable-features=IsolateOrigins,site-per-process',
                '--disable-site-isolation-trials',
                '--disable-features=VizDisplayCompositor'
            ]
        )
        
        print("✓ Browser started")
    
    async def close(self):
        """Close browser"""
        if self.browser:
            await self.browser.close()
        if self.playwright:
            await self.playwright.stop()
        print("✓ Browser closed")
    
    async def new_page(self) -> Page:
        """Create new page with anti-detection settings"""
        import random
        
        context = await self.browser.new_context(
            viewport={'width': 1920, 'height': 1080},
            user_agent='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
            locale='en-IN',
            timezone_id='Asia/Kolkata',
            geolocation={'latitude': 13.0569, 'longitude': 80.2425},  # Chennai
            permissions=['geolocation'],
            color_scheme='light',
            extra_http_headers={
                'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
                'Accept-Language': 'en-IN,en-GB;q=0.9,en-US;q=0.8,en;q=0.7',
                'Accept-Encoding': 'gzip, deflate, br',
                'Sec-Fetch-Dest': 'document',
                'Sec-Fetch-Mode': 'navigate',
                'Sec-Fetch-Site': 'none',
                'Sec-Fetch-User': '?1',
                'Upgrade-Insecure-Requests': '1'
            }
        )
        
        page = await context.new_page()
        
        # Add comprehensive stealth scripts
        await page.add_init_script("""() => {
            // Override navigator.webdriver
            Object.defineProperty(navigator, 'webdriver', {
                get: () => undefined
            });
            
            // Mock plugins realistically
            Object.defineProperty(navigator, 'plugins', {
                get: () => [
                    {name: 'Chrome PDF Plugin', description: 'Portable Document Format', filename: 'internal-pdf-viewer'},
                    {name: 'Chrome PDF Viewer', description: '', filename: 'mhjfbmdgcfjbbpaeojofohoefgiehjai'},
                    {name: 'Native Client', description: '', filename: 'internal-nacl-plugin'}
                ]
            });
            
            // Mock languages
            Object.defineProperty(navigator, 'languages', {
                get: () => ['en-IN', 'en-GB', 'en-US', 'en']
            });
            
            // Add chrome object
            window.chrome = {
                runtime: {},
                loadTimes: function() {},
                csi: function() {},
                app: {}
            };
            
            // Override permissions
            const originalQuery = window.navigator.permissions.query;
            window.navigator.permissions.query = (parameters) => (
                parameters.name === 'notifications' ?
                    Promise.resolve({ state: Notification.permission }) :
                    originalQuery(parameters)
            );
            
            // Remove automation traces
            delete navigator.__proto__.webdriver;
        }""")
        
        return page


# ============================================================================
# BMS SCRAPER
# ============================================================================

class BMSScraper:
    """Scrapes BookMyShow using Playwright"""
    
    def __init__(self, browser_manager: BrowserManager):
        self.browser_manager = browser_manager
    
    async def scrape_theatre_shows(self) -> List[Show]:
        """Scrape ALL shows for today at the theatre (regardless of price)"""
        page = await self.browser_manager.new_page()
        shows = []
        
        today = datetime.now(Config.TIMEZONE)
        date_code = today.strftime("%Y%m%d")  # Format: 20251121
        
        print(f"\n{'='*70}")
        print(f"🎬 Scraping: {Config.THEATRE_NAME}")
        print(f"📅 Date: {today.strftime('%Y-%m-%d')}")
        print(f"{'='*70}\n")
        
        try:
            # Build URL
            url = f"https://in.bookmyshow.com/cinemas/{Config.CITY}/cinepolis-bsr-mall-omr-thoraipakkam/buytickets/{Config.THEATRE_CODE}/{date_code}"
            
            # Navigate to theatre page
            print(f"🌐 Loading: {url}")
            await page.goto(url, timeout=Config.TIMEOUT, wait_until='domcontentloaded')
            
            # Wait for showtime data to appear
            for i in range(15):
                html_check = await page.content()
                if '"ShowTime":"' in html_check:
                    print(f"✓ Data loaded after {i+1} seconds")
                    break
                await asyncio.sleep(1)
            else:
                print("⚠️  Showtime data not detected, proceeding anyway...")
            
            await asyncio.sleep(2)
            
            # Get HTML content
            html = await page.content()
            print(f"✓ Page loaded ({len(html)} chars)\n")
            
            # Extract ALL showtime data with CATEGORY-LEVEL availability check
            showtime_blocks = list(re.finditer(
                r'\{"ShowDateTime":[^}]*?"ShowTime":"([^"]+)".*?"Categories":\[([^\]]+)\].*?"ScreenName":"([^"]+)"',
                html,
                re.DOTALL
            ))
            
            print(f"🔍 Found {len(showtime_blocks)} total showtimes\n")
            
            for match in showtime_blocks:
                time_str = match.group(1)
                categories_str = match.group(2)
                screen = match.group(3)
                
                # Find movie title
                start_pos = match.start()
                preceding_text = html[:start_pos]
                movie_matches = list(re.finditer(r'"EventTitle":"([^"]+)"', preceding_text))
                movie_title = movie_matches[-1].group(1) if movie_matches else "Unknown"
                
                # Extract prices AND their availability status from each category
                category_pattern = r'\{[^}]*?"CurPrice":"([^"]+)"[^}]*?"AvailStatus":"([^"]+)"'
                categories = re.findall(category_pattern, categories_str)
                
                if categories:
                    try:
                        # Find MINIMUM AVAILABLE price (not sold out)
                        available_prices = []
                        all_prices = []
                        
                        for price_str, avail_status in categories:
                            price = float(price_str)
                            all_prices.append(price)
                            # Only include prices that are actually bookable (not "0" = sold out)
                            if avail_status != "0":
                                available_prices.append(price)
                        
                        # Use minimum available price, or minimum price if none available
                        if available_prices:
                            min_price = min(available_prices)
                            is_available = True
                        else:
                            min_price = min(all_prices) if all_prices else None
                            is_available = False
                        
                        if min_price:
                            # Create Show object for EVERY show
                            show = Show(
                                movie_name=movie_title,
                                showtime=time_str,
                                price=min_price,
                                screen=screen,
                                availability="Available" if is_available else "Sold Out",
                                booking_url=url
                            )
                            shows.append(show)
                            
                            # Mark cheap AND available shows with special indicator
                            in_target_range = Config.MIN_PRICE <= min_price <= Config.MAX_PRICE
                            is_cheap_and_available = in_target_range and is_available
                            indicator = "🎯" if is_cheap_and_available else "  "
                            print(f"{indicator} {movie_title[:25]:25} | {time_str:12} | ₹{min_price:6.2f} | {screen:10} | {'✅' if is_available else '❌'}")
                            
                    except (ValueError, TypeError):
                        pass
            
            # Summary
            cheap_shows = [s for s in shows if Config.MIN_PRICE <= s.price <= Config.MAX_PRICE]
            available_cheap = [s for s in cheap_shows if s.available]
            print(f"\n✓ Total shows: {len(shows)} | Cheap shows (₹{Config.MIN_PRICE}-₹{Config.MAX_PRICE}): {len(cheap_shows)} | 🎯 AVAILABLE: {len(available_cheap)}\n")
            
        except Exception as e:
            print(f"❌ Error scraping theatre: {e}")
            import traceback
            traceback.print_exc()
        finally:
            await page.close()
        
        return shows
    
    async def _scroll_page(self, page: Page):
        """Scroll page to load all content"""
        print("📜 Scrolling to load all content...")
        
        for _ in range(5):
            await page.evaluate("window.scrollBy(0, window.innerHeight)")
            await asyncio.sleep(0.5)
        
        await page.evaluate("window.scrollTo(0, 0)")
        await asyncio.sleep(1)
    
    async def _extract_movies(self, page: Page) -> List[Dict]:
        """Extract movie listings from theatre page"""
        movies = []
        
        # Strategy 1: Look for movie links with specific patterns
        movie_selectors = [
            'a[href*="/movies/"]',
            'a[href*="/buytickets/"]',
            '[data-type="movie"]',
            '[class*="movie-card"]',
            '[class*="event-card"]',
        ]
        
        for selector in movie_selectors:
            try:
                elements = await page.query_selector_all(selector)
                print(f"  Trying selector '{selector}': {len(elements)} elements")
                
                for element in elements:
                    try:
                        # Extract movie name
                        movie_name = await element.get_attribute("title")
                        if not movie_name:
                            movie_name = await element.get_attribute("aria-label")
                        if not movie_name:
                            movie_name = await element.text_content()
                        
                        movie_name = movie_name.strip() if movie_name else None
                        
                        # Extract URL
                        href = await element.get_attribute("href")
                        
                        if movie_name and len(movie_name) > 2:
                            # Check if already added
                            if not any(m["name"] == movie_name for m in movies):
                                movies.append({
                                    "name": movie_name,
                                    "url": f"https://in.bookmyshow.com{href}" if href and href.startswith("/") else href,
                                    "element": element
                                })
                    except Exception as e:
                        continue
                
                if movies:
                    break  # Found movies with this selector
                    
            except Exception as e:
                continue
        
        # Strategy 2: Try extracting from JSON-LD schema if available
        if not movies:
            print("  Trying JSON-LD schema extraction...")
            movies = await self._extract_from_jsonld(page)
        
        return movies
    
    async def _extract_from_jsonld(self, page: Page) -> List[Dict]:
        """Extract movie data from JSON-LD schema"""
        try:
            json_ld = await page.query_selector('script[type="application/ld+json"]')
            if json_ld:
                content = await json_ld.text_content()
                data = json.loads(content)
                
                movies = []
                # Parse based on schema type
                if isinstance(data, list):
                    for item in data:
                        if item.get("@type") == "Movie":
                            movies.append({
                                "name": item.get("name"),
                                "url": item.get("url"),
                                "element": None
                            })
                elif data.get("@type") == "MovieTheater":
                    # Extract from theater schema
                    pass
                
                return movies
        except Exception as e:
            print(f"  JSON-LD extraction failed: {e}")
        
        return []
    
    async def _extract_showtimes(self, page: Page, movie_data: Dict) -> List[Show]:
        """Extract showtimes for a movie"""
        shows = []
        movie_name = movie_data["name"]
        
        print(f"🎥 Extracting showtimes for: {movie_name}")
        
        try:
            # Look for showtime buttons near the movie element
            showtime_selectors = [
                'button[class*="showtime"]',
                'button[class*="time"]',
                'a[class*="showtime"]',
                '[data-showtime]',
                'button:has-text("AM"), button:has-text("PM")',
            ]
            
            showtime_elements = []
            
            # Try to find showtimes in the movie's container
            if movie_data.get("element"):
                parent = movie_data["element"]
                # Go up to find the movie container
                for _ in range(3):
                    parent = await parent.evaluate_handle("element => element.parentElement")
                    parent = parent.as_element()
                    if parent:
                        for selector in showtime_selectors:
                            elements = await parent.query_selector_all(selector)
                            if elements:
                                showtime_elements.extend(elements)
                                break
                        if showtime_elements:
                            break
            
            # Fallback: search entire page
            if not showtime_elements:
                for selector in showtime_selectors:
                    showtime_elements = await page.query_selector_all(selector)
                    if showtime_elements:
                        break
            
            print(f"  Found {len(showtime_elements)} potential showtime elements")
            
            # Process each showtime
            for element in showtime_elements:
                try:
                    text = await element.text_content()
                    text = text.strip() if text else ""
                    
                    # Check if it looks like a time (HH:MM AM/PM)
                    time_match = re.search(r'(\d{1,2}:\d{2}\s*(?:AM|PM))', text, re.IGNORECASE)
                    if not time_match:
                        continue
                    
                    showtime = time_match.group(1)
                    
                    # Check availability
                    class_name = await element.get_attribute("class") or ""
                    is_disabled = await element.is_disabled()
                    available = not is_disabled and "disabled" not in class_name.lower() and "sold" not in class_name.lower()
                    
                    # Try to get booking URL
                    booking_url = await element.get_attribute("href")
                    if not booking_url:
                        # Try to get data attribute
                        booking_url = await element.get_attribute("data-href")
                    if booking_url and booking_url.startswith("/"):
                        booking_url = f"https://in.bookmyshow.com{booking_url}"
                    
                    # Try to extract price (might be nearby)
                    price = await self._extract_price_near_element(page, element)
                    
                    show = Show(
                        movie_name=movie_name,
                        showtime=showtime,
                        available=available,
                        price=price,
                        booking_url=booking_url
                    )
                    
                    shows.append(show)
                    
                    status = "✅ AVAILABLE" if available else "❌ NOT AVAILABLE"
                    price_str = f"₹{price}" if price else "Price N/A"
                    print(f"    • {showtime} — {status} — {price_str}")
                
                except Exception as e:
                    continue
            
            if not shows:
                print(f"  ⚠️  No showtimes found for {movie_name}")
        
        except Exception as e:
            print(f"  ❌ Error extracting showtimes: {e}")
        
        return shows
    
    async def _extract_price_near_element(self, page: Page, element) -> Optional[float]:
        """Try to extract price near a showtime element"""
        try:
            # Look for price in the same container
            parent = await element.evaluate_handle("element => element.parentElement")
            parent = parent.as_element()
            
            if parent:
                text = await parent.text_content()
                # Look for ₹ symbol or "Rs"
                price_match = re.search(r'₹\s*(\d+(?:\.\d{2})?)|Rs\.?\s*(\d+(?:\.\d{2})?)', text)
                if price_match:
                    price_str = price_match.group(1) or price_match.group(2)
                    return float(price_str)
        except:
            pass
        
        return None


# ============================================================================
# NOTIFICATION MANAGER
# ============================================================================

class NotificationManager:
    """Handles all notification channels"""
    
    def __init__(self):
        self.alerts = []
    
    def generate_summary(self, shows: List[Show], date_str: str) -> str:
        """Generate plain text summary in exact format"""
        lines = []
        lines.append(f"Date: {date_str} (Asia/Kolkata)")
        lines.append(f"Theatre: {Config.THEATRE_NAME}, Chennai")
        lines.append("")
        
        # Group by movie
        movies = {}
        for show in shows:
            if show.movie_name not in movies:
                movies[show.movie_name] = []
            movies[show.movie_name].append(show)
        
        # Format each movie's shows
        for movie_name, movie_shows in movies.items():
            lines.append(f"{movie_name}:")
            
            for show in movie_shows:
                status = "AVAILABLE" if show.available else "NOT AVAILABLE"
                price_str = f"₹{show.price:.2f}" if show.price else "N/A"
                booking = show.booking_url if show.booking_url != "N/A" else "N/A"
                
                lines.append(f"  • {show.showtime} — {status} — Price: {price_str} — {booking}")
            
            lines.append("")
        
        # Summary stats
        total_movies = len(movies)
        total_shows = len(shows)
        available_in_range = sum(1 for s in shows if s.available and s.is_in_price_range())
        
        lines.append("Summary:")
        lines.append(f"  • Total movies scanned: {total_movies}")
        lines.append(f"  • Total shows scanned: {total_shows}")
        lines.append(f"  • Shows available in ₹{Config.MIN_PRICE:.0f}–₹{Config.MAX_PRICE:.0f}: {available_in_range}")
        
        return "\n".join(lines)
    
    def generate_alert(self, show: Show, date_str: str) -> str:
        """Generate short alert line"""
        price_str = f"₹{show.price:.2f}" if show.price else "Price TBA"
        return f"ALERT: {date_str} • {show.movie_name} • {show.showtime} — AVAILABLE — Price: {price_str} — {Config.THEATRE_NAME}"
    
    def generate_json(self, shows: List[Show], date_str: str) -> str:
        """Generate JSON output"""
        output = {
            "date": date_str,
            "theatre": Config.THEATRE_NAME,
            "city": Config.CITY,
            "shows": [show.to_dict() for show in shows],
            "summary": {
                "total_movies": len(set(s.movie_name for s in shows)),
                "total_shows": len(shows),
                "available_in_range": sum(1 for s in shows if s.available and s.is_in_price_range())
            }
        }
        return json.dumps(output, indent=2, ensure_ascii=False)
    
    async def send_console(self, summary: str):
        """Print to console"""
        print("\n" + "="*70)
        print("📊 SUMMARY")
        print("="*70 + "\n")
        print(summary)
    
    async def send_webhook(self, payload: Dict):
        """Send to webhook (implement with aiohttp if needed)"""
        if not Config.WEBHOOK_URL:
            return
        
        try:
            import aiohttp
            async with aiohttp.ClientSession() as session:
                async with session.post(Config.WEBHOOK_URL, json=payload) as resp:
                    if resp.status == 200:
                        print("✓ Webhook notification sent")
                    else:
                        print(f"⚠️  Webhook failed: {resp.status}")
        except Exception as e:
            print(f"⚠️  Webhook error: {e}")
    
    async def send_email(self, subject: str, body: str):
        """Send email notification"""
        if not Config.EMAIL_FROM or not Config.EMAIL_PASSWORD or not Config.EMAIL_TO:
            return
        
        try:
            import smtplib
            from email.mime.text import MIMEText
            from email.mime.multipart import MIMEMultipart
            
            msg = MIMEMultipart()
            msg['From'] = Config.EMAIL_FROM
            msg['To'] = Config.EMAIL_TO
            msg['Subject'] = subject
            
            msg.attach(MIMEText(body, 'plain'))
            
            with smtplib.SMTP(Config.EMAIL_SMTP_HOST, Config.EMAIL_SMTP_PORT) as server:
                server.starttls()
                server.login(Config.EMAIL_FROM, Config.EMAIL_PASSWORD)
                server.send_message(msg)
            
            print("✓ Email sent")
        except Exception as e:
            print(f"⚠️  Email error: {e}")


# ============================================================================
# MAIN MONITOR
# ============================================================================

class BMSMonitor:
    """Main monitor orchestrator"""
    
    def __init__(self):
        self.cache = StateCache(Config.CACHE_FILE)
        self.notifier = NotificationManager()
    
    async def run(self):
        """Run the monitor"""
        print("\n" + "="*70)
        print("🎬 BookMyShow Monitor - Playwright + MCP")
        print("="*70)
        print(f"Theatre: {Config.THEATRE_NAME}")
        print(f"Price Range: ₹{Config.MIN_PRICE:.2f} - ₹{Config.MAX_PRICE:.2f}")
        print(f"Timezone: {Config.TIMEZONE}")
        print("="*70 + "\n")
        
        # Cleanup old cache entries
        self.cache.cleanup_old_entries()
        
        # Start browser
        async with BrowserManager() as browser_manager:
            scraper = BMSScraper(browser_manager)
            
            # Scrape shows
            shows = await scraper.scrape_theatre_shows()
            
            if not shows:
                print("\n❌ No shows found!")
                print("This could mean:")
                print("  • No movies scheduled for today")
                print("  • Page structure has changed (selectors need update)")
                print("  • Theatre is closed")
                print("  • Network/loading issue")
                return
            
            # Get today's date
            today = datetime.now(Config.TIMEZONE)
            date_str = today.strftime("%Y-%m-%d")
            
            # Generate and send summary
            summary = self.notifier.generate_summary(shows, date_str)
            await self.notifier.send_console(summary)
            
            # Generate JSON
            json_output = self.notifier.generate_json(shows, date_str)
            
            # Save JSON to file
            json_file = Path("bms_output.json")
            json_file.write_text(json_output, encoding='utf-8')
            print(f"\n✓ JSON output saved to: {json_file}")
            
            # Filter out past shows (already started)
            def is_future_show(show):
                """Check if show time is in the future"""
                try:
                    # Parse show time (format: "07:40 PM")
                    show_time = datetime.strptime(show.showtime, "%I:%M %p")
                    # Combine with today's date
                    now = datetime.now(Config.TIMEZONE)
                    show_datetime = now.replace(hour=show_time.hour, minute=show_time.minute, second=0, microsecond=0)
                    
                    # Add 30 minutes buffer (show can be booked until 30 min after start)
                    from datetime import timedelta
                    show_deadline = show_datetime + timedelta(minutes=30)
                    
                    return now < show_deadline
                except:
                    return True  # If parsing fails, include it
            
            # Debug: Check for movies with multiple shows
            from collections import defaultdict
            movies_by_name = defaultdict(list)
            for show in shows:
                if show.available and show.is_in_price_range():
                    movies_by_name[show.movie_name].append(show.showtime)
            
            print("\n🔍 DEBUG: Movies with multiple cheap shows:")
            for movie, times in movies_by_name.items():
                if len(times) > 1:
                    print(f"   {movie}: {', '.join(times)}")
            
            # Send notification EVERY TIME with ALL available cheap tickets (FUTURE SHOWS ONLY)
            cheap_available = [s for s in shows if s.available and s.is_in_price_range() and is_future_show(s)]
            new_alerts = []
            
            if cheap_available:
                from notifications import NotificationManager
                nm = NotificationManager()
                
                # Build comprehensive message with ALL cheap tickets
                message = f"🎬 BSR Mall Cheap Tickets ({date_str})\n\n"
                message += f"💰 ₹{Config.MIN_PRICE}-₹{Config.MAX_PRICE} Range\n"
                message += f"📊 {len(cheap_available)} shows available:\n\n"
                
                for show in cheap_available:
                    message += f"🎯 {show.movie_name}\n"
                    message += f"   ⏰ {show.showtime} | 💰 ₹{show.price}\n"
                    message += f"   🎭 {show.screen}\n\n"
                
                message += f"🔗 Book: https://in.bookmyshow.com/cinemas/chennai/cinepolis-bsr-mall-omr-thoraipakkam/buytickets/CBMC/{date_str.replace('-', '')}"
                
                # Send to Telegram
                try:
                    import os
                    import requests
                    import urllib3
                    urllib3.disable_warnings(urllib3.exceptions.InsecureRequestWarning)
                    
                    from dotenv import load_dotenv
                    load_dotenv()
                    
                    bot_token = os.getenv('TELEGRAM_BOT_TOKEN')
                    chat_id = os.getenv('TELEGRAM_CHAT_ID')
                    
                    if bot_token and chat_id:
                        url = f"https://api.telegram.org/bot{bot_token}/sendMessage"
                        data = {
                            "chat_id": chat_id,
                            "text": message,
                            "parse_mode": "HTML"
                        }
                        response = requests.post(url, data=data, timeout=10, verify=False)
                        if response.status_code == 200:
                            print(f"✓ Telegram notification sent ({len(cheap_available)} cheap shows)")
                        else:
                            print(f"⚠️ Telegram failed: {response.text}")
                except Exception as e:
                    print(f"⚠️ Telegram error: {e}")
                
                new_alerts = [self.notifier.generate_alert(show, date_str) for show in cheap_available]
            
            # Print alerts
            if new_alerts:
                print("\n" + "="*70)
                print(f"🎯 NEW CHEAP TICKETS AVAILABLE (₹{Config.MIN_PRICE}-₹{Config.MAX_PRICE})!")
                print("="*70 + "\n")
                for alert in new_alerts:
                    print(alert)
            else:
                cheap_shows = [s for s in shows if s.is_in_price_range() and s.available]
                if cheap_shows:
                    print(f"\n✓ {len(cheap_shows)} cheap shows available (no new alerts)")
                else:
                    print(f"\n⚠️  No cheap tickets available yet - will keep monitoring...")
            
            # Update cache
            self.cache.update_last_run()
            
            print(f"\n{'='*70}")
            print("✓ Monitor run completed")
            print("="*70 + "\n")


# ============================================================================
# ENTRY POINT
# ============================================================================

async def main_once():
    """Run monitor once"""
    monitor = BMSMonitor()
    await monitor.run()


async def main_continuous(check_interval_seconds: int = None):
    """Run monitor continuously (24/7 mode)"""
    import os
    from dotenv import load_dotenv
    load_dotenv()
    
    # Support both seconds and minutes
    if check_interval_seconds is None:
        # Try seconds first, then minutes
        seconds = os.getenv('CHECK_INTERVAL_SECONDS')
        if seconds:
            check_interval_seconds = int(seconds)
        else:
            minutes = int(os.getenv('CHECK_INTERVAL_MINUTES', 5))
            check_interval_seconds = minutes * 60
    
    # Format display text
    if check_interval_seconds < 60:
        interval_text = f"{check_interval_seconds} seconds"
    else:
        interval_text = f"{check_interval_seconds // 60} minutes"
    
    print("\n" + "="*70)
    print("🔄 24/7 CONTINUOUS MONITORING MODE")
    print("="*70)
    print(f"✓ Monitoring: {Config.THEATRE_NAME}")
    print(f"✓ Target Price: ₹{Config.MIN_PRICE}-₹{Config.MAX_PRICE}")
    print(f"✓ Check Interval: Every {interval_text}")
    print(f"✓ Press Ctrl+C to stop")
    print("="*70 + "\n")
    
    monitor = BMSMonitor()
    run_count = 0
    
    while True:
        try:
            run_count += 1
            print(f"\n{'='*70}")
            print(f"🔄 RUN #{run_count} - {datetime.now(Config.TIMEZONE).strftime('%Y-%m-%d %H:%M:%S')}")
            print(f"{'='*70}")
            
            await monitor.run()
            
            # Wait before next check
            next_check = datetime.now(Config.TIMEZONE) + timedelta(seconds=check_interval_seconds)
            print(f"\n⏰ Next check at: {next_check.strftime('%H:%M:%S')}")
            print(f"💤 Sleeping for {interval_text}...\n")
            
            await asyncio.sleep(check_interval_seconds)
            
        except KeyboardInterrupt:
            print("\n\n🛑 Monitoring stopped by user")
            break
        except Exception as e:
            print(f"\n❌ Error in monitoring loop: {e}")
            print(f"⚠️  Retrying in 1 minute...")
            await asyncio.sleep(60)


if __name__ == "__main__":
    import sys
    
    # Check command line arguments
    if len(sys.argv) > 1 and sys.argv[1] == "--continuous":
        # Get interval from command line (in seconds) or use .env config
        interval_seconds = int(sys.argv[2]) if len(sys.argv) > 2 else None
        asyncio.run(main_continuous(interval_seconds))
    else:
        # Run once
        asyncio.run(main_once())
