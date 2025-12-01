"""
BMS Monitor - Web Application
Complete booking monitoring system with user-friendly UI
"""

from flask import Flask, render_template, request, jsonify, session
from flask_socketio import SocketIO, emit
import asyncio
import threading
import re
from datetime import datetime, timedelta
from typing import List, Dict, Optional
import pytz
from playwright.async_api import async_playwright, Page, Browser
import requests
import json
import os
from dotenv import load_dotenv

load_dotenv()

app = Flask(__name__)
app.config['SECRET_KEY'] = os.getenv('SECRET_KEY', 'bms-monitor-secret-key-2025')
socketio = SocketIO(app, cors_allowed_origins="*", async_mode='threading')

# ============================================================================
# CONFIGURATION
# ============================================================================

class Config:
    CITY = "chennai"
    THEATRE_CODE = "CBMC"
    THEATRE_NAME = "Cinepolis, BSR Mall"
    TIMEZONE = pytz.timezone("Asia/Kolkata")
    HEADLESS = True
    TIMEOUT = 30000
    
    # Telegram Bot (for notifications)
    TELEGRAM_BOT_TOKEN = os.getenv('TELEGRAM_BOT_TOKEN', '')
    TELEGRAM_CHAT_ID = os.getenv('TELEGRAM_CHAT_ID', '')

# ============================================================================
# MONITORING STATE
# ============================================================================

class MonitoringSession:
    def __init__(self):
        self.active = False
        self.thread = None
        self.movie_name = ""
        self.target_date = None
        self.min_price = 0
        self.max_price = 0
        self.ticket_count = 1
        self.upi_id = ""
        self.email = ""
        self.mobile = ""
        self.found_shows = []
        self.status = "Idle"
        self.last_check = None
        
    def to_dict(self):
        return {
            'active': self.active,
            'movie_name': self.movie_name,
            'target_date': self.target_date.strftime('%Y-%m-%d') if self.target_date else None,
            'min_price': self.min_price,
            'max_price': self.max_price,
            'ticket_count': self.ticket_count,
            'upi_id': self.upi_id,
            'email': self.email,
            'mobile': self.mobile,
            'status': self.status,
            'last_check': self.last_check.strftime('%Y-%m-%d %H:%M:%S') if self.last_check else None,
            'found_shows': self.found_shows
        }

monitoring = MonitoringSession()

# ============================================================================
# BROWSER MANAGER
# ============================================================================

class BrowserManager:
    def __init__(self):
        self.browser: Optional[Browser] = None
        self.playwright = None
    
    async def start(self):
        self.playwright = await async_playwright().start()
        self.browser = await self.playwright.chromium.launch(
            headless=Config.HEADLESS,
            args=[
                '--disable-blink-features=AutomationControlled',
                '--disable-dev-shm-usage',
                '--no-sandbox',
                '--disable-setuid-sandbox'
            ]
        )
    
    async def close(self):
        if self.browser:
            await self.browser.close()
        if self.playwright:
            await self.playwright.stop()
    
    async def new_page(self) -> Page:
        context = await self.browser.new_context(
            viewport={'width': 1920, 'height': 1080},
            user_agent='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
            locale='en-IN',
            timezone_id='Asia/Kolkata'
        )
        page = await context.new_page()
        
        await page.add_init_script("""() => {
            Object.defineProperty(navigator, 'webdriver', {
                get: () => undefined
            });
        }""")
        
        return page

# ============================================================================
# SCRAPER
# ============================================================================

class BMSScraper:
    def __init__(self, browser_manager: BrowserManager):
        self.browser_manager = browser_manager
    
    async def book_tickets(self, show: Dict, ticket_count: int, upi_id: str, email: str, mobile: str) -> bool:
        """Automatically book tickets for a show - follows exact BMS flow"""
        page = await self.browser_manager.new_page()
        screenshot_count = 0
        
        async def take_screenshot(step_name: str):
            nonlocal screenshot_count
            screenshot_count += 1
            filename = f"step_{screenshot_count:02d}_{step_name}.png"
            try:
                await page.screenshot(path=filename, full_page=True)
                socketio.emit('log', {'message': f'📸 Screenshot: {filename}', 'level': 'info'})
            except Exception as e:
                socketio.emit('log', {'message': f'⚠️ Screenshot failed: {str(e)}', 'level': 'warning'})
        
        try:
            socketio.emit('log', {'message': f'🎫 Starting automatic booking...', 'level': 'info'})
            
            # Step 1: Navigate to booking page and click showtime
            await page.goto(show['booking_url'], timeout=60000, wait_until='domcontentloaded')
            socketio.emit('log', {'message': f'📍 Opened: {show["booking_url"]}', 'level': 'info'})
            await asyncio.sleep(3)
            await take_screenshot('01_booking_page_loaded')
            
            # Click on showtime button
            try:
                await page.click(f"//span[contains(text(), '{show['showtime']}')]", timeout=10000)
                socketio.emit('log', {'message': f'✅ Clicked showtime: {show["showtime"]}', 'level': 'info'})
            except:
                await page.click("button.showtime-pill", timeout=10000)
                socketio.emit('log', {'message': f'✅ Clicked showtime button', 'level': 'info'})
            
            await asyncio.sleep(2)
            await take_screenshot('02_after_showtime_click')
            
            # Step 2: Seat selection page (URL: .../seat-layout/...)
            socketio.emit('log', {'message': f'🪑 Loading seat selection page...', 'level': 'info'})
            await page.wait_for_load_state('domcontentloaded', timeout=30000)
            
            current_url = page.url
            socketio.emit('log', {'message': f'📍 Current URL: {current_url}', 'level': 'info'})
            await take_screenshot('03_seat_layout_page')
            
            # Handle "How many seats?" popup
            await asyncio.sleep(3)
            try:
                # Check if seat count popup appears
                seat_count_popup = await page.wait_for_selector("text=How many seats?", timeout=5000)
                socketio.emit('log', {'message': f'📊 Seat count popup appeared', 'level': 'info'})
                
                # Wait for popup to fully render
                await asyncio.sleep(2)
                
                # BMS uses: <li id="quantity-X" class="sc-18zg99r-6 eaqRmR">X</li>
                # and a range slider: <input type="range" min="1" max="10">
                
                # Method 1: Click the list item with id="quantity-X"
                clicked = False
                try:
                    slider_xpath = '//*[@id="bottomSheet-model-close"]/div/div/div/div[2]/div[1]/input'
                    socketio.emit('log', {'message': f'🎚️ Setting slider to {ticket_count} seats...', 'level': 'info'})
                    
                    result = await page.evaluate(f"""() => {{
                        const slider = document.evaluate('{slider_xpath}', document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue;
                        if (slider) {{
                            slider.value = {ticket_count};
                            slider.dispatchEvent(new Event('input', {{ bubbles: true }}));
                            slider.dispatchEvent(new Event('change', {{ bubbles: true }}));
                            return {{ success: true, value: slider.value }};
                        }}
                        return {{ success: false }};
                    }}""")
                    
                    if result.get('success'):
                        socketio.emit('log', {'message': f'✅ Slider set to {result.get("value")} seats', 'level': 'info'})
                        clicked = True
                        await asyncio.sleep(1)
                    else:
                        socketio.emit('log', {'message': f'⚠️ Slider not found at XPath', 'level': 'warning'})
                    
                except Exception as e:
                    socketio.emit('log', {'message': f'⚠️ Slider error: {str(e)[:100]}', 'level': 'warning'})
                
                if not clicked:
                    socketio.emit('log', {'message': f'❌ All methods failed to select seat count {ticket_count}', 'level': 'error'})
                    await take_screenshot('04_popup_number_not_clicked')
                
                await asyncio.sleep(2)
                
                # Click "Select Seats" button using XPath: //*[@id="bottomSheet-model-close"]/div/div/div/div[5]/button
                socketio.emit('log', {'message': f'🔘 Clicking Select Seats button...', 'level': 'info'})
                btn_clicked = False
                
                try:
                    button_xpath = '//*[@id="bottomSheet-model-close"]/div/div/div/div[5]/button'
                    select_btn = await page.wait_for_selector(f'xpath={button_xpath}', timeout=5000)
                    if select_btn:
                        await select_btn.click()
                        socketio.emit('log', {'message': f'✅ Clicked Select Seats button', 'level': 'info'})
                        btn_clicked = True
                except Exception as e:
                    socketio.emit('log', {'message': f'⚠️ Select Seats button error: {str(e)[:100]}', 'level': 'warning'})
                
                if not btn_clicked:
                    socketio.emit('log', {'message': f'⚠️ Could not click Select Seats button', 'level': 'warning'})
                
                await asyncio.sleep(3)
                await take_screenshot('04_after_seat_count_popup')
            except:
                socketio.emit('log', {'message': f'ℹ️ No seat count popup appeared', 'level': 'info'})
                await take_screenshot('04_no_seat_popup')
            
            # Wait for seat layout page to fully load
            socketio.emit('log', {'message': f'⏳ Waiting for seat map to load...', 'level': 'info'})
            
            # First wait for page to stabilize after popup closes
            await asyncio.sleep(5)
            
            # Wait for canvas to appear with aggressive retry
            canvas_loaded = False
            for attempt in range(10):
                try:
                    canvas_check = await page.evaluate("""() => {
                        const canvases = document.querySelectorAll('canvas');
                        const superContainer = document.getElementById('super-container');
                        const canvasCount = canvases.length;
                        
                        // Check if seat canvas exists
                        const seatCanvas = document.evaluate('//*[@id="super-container"]/div/div[2]/div[1]/div/canvas[3]', document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue;
                        
                        return {
                            totalCanvases: canvasCount,
                            hasSuperContainer: !!superContainer,
                            hasSeatCanvas: !!seatCanvas
                        };
                    }""")
                    
                    if canvas_check.get('hasSeatCanvas'):
                        canvas_loaded = True
                        socketio.emit('log', {'message': f'✅ Seat canvas found! (attempt {attempt+1})', 'level': 'info'})
                        break
                    elif canvas_check.get('totalCanvases') > 0:
                        socketio.emit('log', {'message': f'⏳ Found {canvas_check["totalCanvases"]} canvas(es) but not seat canvas... (attempt {attempt+1}/10)', 'level': 'info'})
                        await asyncio.sleep(2)
                    else:
                        socketio.emit('log', {'message': f'⏳ No canvas yet... (attempt {attempt+1}/10)', 'level': 'info'})
                        await asyncio.sleep(2)
                except Exception as e:
                    socketio.emit('log', {'message': f'⚠️ Canvas check error: {str(e)[:50]}', 'level': 'warning'})
                    await asyncio.sleep(2)
            
            if not canvas_loaded:
                socketio.emit('log', {'message': f'⚠️ Seat canvas not found after 10 attempts - will try fallback', 'level': 'warning'})
            
            # Select seats - EXACT logic from working code
            socketio.emit('log', {'message': f'🪑 Selecting {ticket_count} seat(s)...', 'level': 'info'})
            
            seats_selected = 0
            
            try:
                # Use exact canvas detection from working code (extract_canvas_seats.py)
                canvas_info = await page.evaluate("""() => {
                    const canvasXPath = '//*[@id="super-container"]/div/div[2]/div[1]/div/canvas[3]';
                    const canvas = document.evaluate(canvasXPath, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue;
                    
                    if (!canvas) {
                        return { found: false };
                    }
                    
                    const rect = canvas.getBoundingClientRect();
                    return {
                        found: true,
                        width: canvas.width,
                        height: canvas.height,
                        rect: {
                            x: rect.x,
                            y: rect.y,
                            width: rect.width,
                            height: rect.height
                        }
                    };
                }""")
                
                if canvas_info.get('found'):
                    canvas_rect = canvas_info['rect']
                    socketio.emit('log', {'message': f'✅ Canvas found!', 'level': 'info'})
                    socketio.emit('log', {'message': f'   Canvas: {canvas_info["width"]}x{canvas_info["height"]}', 'level': 'info'})
                    socketio.emit('log', {'message': f'   Position: ({canvas_rect["x"]:.0f}, {canvas_rect["y"]:.0f})', 'level': 'info'})
                    socketio.emit('log', {'message': f'   Screen size: {canvas_rect["width"]:.0f}x{canvas_rect["height"]:.0f}', 'level': 'info'})
                    
                    # Calculate center (exact same as working code)
                    center_x = canvas_rect['x'] + canvas_rect['width'] / 2
                    center_y = canvas_rect['y'] + canvas_rect['height'] / 2
                    
                    socketio.emit('log', {'message': f'🎯 Center: ({center_x:.0f}, {center_y:.0f})', 'level': 'info'})
                    
                    # Click seats - exact same spacing as working code
                    for i in range(ticket_count):
                        x = center_x + (i - ticket_count//2) * 60
                        await page.mouse.click(x, center_y)
                        socketio.emit('log', {'message': f'✅ Clicked seat {i+1} at ({x:.0f}, {center_y:.0f})', 'level': 'info'})
                        await asyncio.sleep(0.5)
                        seats_selected += 1
                    
                    socketio.emit('log', {'message': f'✅ Clicked {seats_selected} seats successfully', 'level': 'info'})
                else:
                    socketio.emit('log', {'message': f'❌ Canvas not found at XPath', 'level': 'error'})
                    socketio.emit('log', {'message': f'💡 Trying viewport center as fallback...', 'level': 'info'})
                    
                    # Fallback: Use viewport center
                    viewport = page.viewport_size
                    center_x = viewport['width'] / 2
                    center_y = viewport['height'] / 2
                    
                    for i in range(ticket_count):
                        x = center_x + (i - ticket_count//2) * 60
                        await page.mouse.click(x, center_y)
                        socketio.emit('log', {'message': f'✅ Clicked position {i+1}', 'level': 'info'})
                        await asyncio.sleep(0.5)
                        seats_selected += 1
                    
            except Exception as e:
                socketio.emit('log', {'message': f'❌ Seat selection error: {str(e)}', 'level': 'error'})
                # Don't raise - let it continue to check if seats were selected
            
            # Wait and check if Pay button appeared (confirms seats selected)
            await asyncio.sleep(3)
            await take_screenshot('05_after_seat_clicks')
            
            socketio.emit('log', {'message': f'🔍 Checking if Pay button appeared...', 'level': 'info'})
            pay_button_check = await page.evaluate("""() => {
                const buttons = Array.from(document.querySelectorAll('button'));
                const payBtn = buttons.find(btn => btn.textContent.toLowerCase().includes('pay'));
                return { found: !!payBtn, text: payBtn ? payBtn.textContent : null };
            }""")
            
            if pay_button_check.get('found'):
                socketio.emit('log', {'message': f'✅ Pay button appeared! Seats selected successfully', 'level': 'info'})
                socketio.emit('log', {'message': f'   Button text: {pay_button_check.get("text")}', 'level': 'info'})
            else:
                socketio.emit('log', {'message': f'⚠️ Pay button not visible yet - seats may not be selected', 'level': 'warning'})
                await take_screenshot('05_no_pay_button')
            
            await asyncio.sleep(2)
            
            # Click "Pay" button - auto-detect if XPath fails
            socketio.emit('log', {'message': f'💰 Looking for Pay button...', 'level': 'info'})
            pay_clicked = False
            
            # Try known XPath first
            try:
                pay_xpath = '//*[@id="super-container"]/div/div[2]/div[3]/div/div[4]/button'
                pay_btn = await page.wait_for_selector(f'xpath={pay_xpath}', timeout=5000)
                if pay_btn:
                    btn_text = await pay_btn.inner_text()
                    await pay_btn.click()
                    socketio.emit('log', {'message': f'✅ Clicked Pay (XPath): {btn_text}', 'level': 'info'})
                    pay_clicked = True
            except:
                pass
            
            # Auto-detect Pay button if XPath failed
            if not pay_clicked:
                socketio.emit('log', {'message': f'🔍 Auto-detecting Pay button...', 'level': 'info'})
                try:
                    pay_result = await page.evaluate("""() => {
                        const buttons = Array.from(document.querySelectorAll('button'));
                        const payBtn = buttons.find(btn => 
                            btn.textContent.toLowerCase().includes('pay') && 
                            !btn.textContent.toLowerCase().includes('upi')
                        );
                        if (payBtn) {
                            payBtn.click();
                            return { success: true, text: payBtn.textContent };
                        }
                        return { success: false };
                    }""")
                    
                    if pay_result.get('success'):
                        socketio.emit('log', {'message': f'✅ Clicked Pay (auto): {pay_result.get("text")}', 'level': 'info'})
                        pay_clicked = True
                except Exception as e:
                    socketio.emit('log', {'message': f'⚠️ Auto-detect failed: {str(e)[:100]}', 'level': 'warning'})
            
            if not pay_clicked:
                socketio.emit('log', {'message': f'❌ Pay button not found - stopping', 'level': 'error'})
                raise Exception("Pay button not found")
            
            await asyncio.sleep(3)
            await take_screenshot('06_after_pay_button')
            
            # Step 3: Handle Terms & Conditions popup with potential refresh loop
            await take_screenshot('07_tc_or_next_page')
            
            # Handle T&C + Refresh in same popup (can appear multiple times)
            max_popup_clicks = 3  # Handle up to 3 popup interactions
            for popup_attempt in range(max_popup_clicks):
                try:
                    socketio.emit('log', {'message': f'🔍 Popup check #{popup_attempt+1}...', 'level': 'info'})
                    
                    # Wait for any button in the popup to appear
                    await asyncio.sleep(2)
                    
                    # Check what's in the popup
                    popup_status = await page.evaluate("""() => {
                        const popup = document.getElementById('bottomSheet-model-close');
                        if (!popup || popup.style.display === 'none') {
                            return { visible: false };
                        }
                        
                        const buttons = Array.from(popup.querySelectorAll('button'));
                        const buttonTexts = buttons.map(b => b.textContent.trim().toLowerCase());
                        
                        // Check for T&C accept button (usually second button in div[3])
                        const tcButton = document.evaluate('//*[@id="bottomSheet-model-close"]/div/div[3]/button[2]', document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue;
                        
                        // Check for refresh/retry button
                        const refreshBtn = buttons.find(btn => 
                            btn.textContent.toLowerCase().includes('refresh') ||
                            btn.textContent.toLowerCase().includes('reload') ||
                            btn.textContent.toLowerCase().includes('retry') ||
                            btn.textContent.toLowerCase().includes('try again')
                        );
                        
                        return {
                            visible: true,
                            hasTcButton: !!tcButton,
                            hasRefreshButton: !!refreshBtn,
                            refreshText: refreshBtn ? refreshBtn.textContent : null,
                            allButtonTexts: buttonTexts
                        };
                    }""")
                    
                    if not popup_status.get('visible'):
                        socketio.emit('log', {'message': f'✅ Popup closed - continuing', 'level': 'info'})
                        break
                    
                    socketio.emit('log', {'message': f'📋 Popup buttons: {popup_status.get("allButtonTexts")}', 'level': 'info'})
                    
                    # If T&C button exists, click it
                    if popup_status.get('hasTcButton'):
                        socketio.emit('log', {'message': f'✅ Found T&C Accept button - clicking...', 'level': 'info'})
                        tc_xpath = '//*[@id="bottomSheet-model-close"]/div/div[3]/button[2]'
                        tc_btn = await page.wait_for_selector(f'xpath={tc_xpath}', timeout=5000)
                        await tc_btn.click()
                        socketio.emit('log', {'message': f'✅ Clicked T&C Accept', 'level': 'info'})
                        await asyncio.sleep(3)
                        await take_screenshot(f'08_after_tc_click_{popup_attempt+1}')
                        continue  # Loop again to check if refresh appears
                    
                    # If refresh button exists, click it
                    elif popup_status.get('hasRefreshButton'):
                        refresh_text = popup_status.get('refreshText', 'Refresh')
                        socketio.emit('log', {'message': f'🔄 Found refresh button: "{refresh_text}" - clicking...', 'level': 'info'})
                        
                        refresh_clicked = await page.evaluate("""() => {
                            const popup = document.getElementById('bottomSheet-model-close');
                            const buttons = Array.from(popup.querySelectorAll('button'));
                            const refreshBtn = buttons.find(btn => 
                                btn.textContent.toLowerCase().includes('refresh') ||
                                btn.textContent.toLowerCase().includes('reload') ||
                                btn.textContent.toLowerCase().includes('retry') ||
                                btn.textContent.toLowerCase().includes('try again')
                            );
                            if (refreshBtn) {
                                refreshBtn.click();
                                return true;
                            }
                            return false;
                        }""")
                        
                        if refresh_clicked:
                            socketio.emit('log', {'message': f'✅ Clicked refresh - waiting...', 'level': 'info'})
                            await asyncio.sleep(5)
                            await take_screenshot(f'08_after_refresh_{popup_attempt+1}')
                            continue  # Loop again to check if another popup appears
                    
                    else:
                        socketio.emit('log', {'message': f'⚠️ Unknown popup state - closing', 'level': 'warning'})
                        break
                        
                except Exception as e:
                    socketio.emit('log', {'message': f'⚠️ Popup handling error: {str(e)[:100]}', 'level': 'warning'})
                    break
            
            # Final check - is popup gone?
            await asyncio.sleep(2)
            popup_gone = await page.evaluate("""() => {
                const popup = document.getElementById('bottomSheet-model-close');
                return !popup || popup.style.display === 'none' || !popup.offsetParent;
            }""")
            
            if popup_gone:
                socketio.emit('log', {'message': f'✅ All popups handled successfully', 'level': 'info'})
            else:
                socketio.emit('log', {'message': f'⚠️ Popup may still be visible', 'level': 'warning'})
            
            # Step 4: Food & Beverages page - Click Skip
            socketio.emit('log', {'message': f'🍿 Checking for F&B page...', 'level': 'info'})
            await asyncio.sleep(3)
            await take_screenshot('09_fb_page')
            
            # Check current URL to see if we're on F&B page
            current_url = page.url
            socketio.emit('log', {'message': f'📍 Current URL: {current_url}', 'level': 'info'})
            
            if 'food' in current_url.lower() or 'beverage' in current_url.lower():
                socketio.emit('log', {'message': f'🍿 On F&B page, looking for Skip button...', 'level': 'info'})
                
                # Skip button XPath: //*[@id="super-container"]/div/div[1]/div/div[2]
                try:
                    skip_xpath = '//*[@id="super-container"]/div/div[1]/div/div[2]'
                    skip_btn = await page.wait_for_selector(f'xpath={skip_xpath}', timeout=5000)
                    if skip_btn:
                        await skip_btn.click()
                        socketio.emit('log', {'message': f'✅ Clicked Skip button', 'level': 'info'})
                        await asyncio.sleep(2)
                        await take_screenshot('10_after_skip_fb')
                    else:
                        socketio.emit('log', {'message': f'⚠️ Skip button not found', 'level': 'warning'})
                        await take_screenshot('10_no_skip_button')
                except Exception as e:
                    socketio.emit('log', {'message': f'⚠️ Skip error: {str(e)[:100]}', 'level': 'warning'})
                    await take_screenshot('10_no_skip_button')
            else:
                socketio.emit('log', {'message': f'ℹ️ Not on F&B page, continuing...', 'level': 'info'})
            
            await asyncio.sleep(2)
            
            # Step 5: Contact Details page (order-summary) - Only if fields exist
            socketio.emit('log', {'message': f'📧 Checking for contact details...', 'level': 'info'})
            await asyncio.sleep(3)
            await take_screenshot('11_contact_details_page')
            
            current_url = page.url
            socketio.emit('log', {'message': f'📍 Current URL: {current_url}', 'level': 'info'})
            
            # Check if email/mobile fields exist (they may not on repeat bookings)
            contact_fields_exist = await page.evaluate("""() => {
                const emailInputs = document.querySelectorAll('input[type="email"], input[name*="email"], input[id*="email"]');
                const mobileInputs = document.querySelectorAll('input[type="tel"], input[name*="mobile"], input[name*="phone"], input[id*="mobile"]');
                return { hasEmail: emailInputs.length > 0, hasMobile: mobileInputs.length > 0 };
            }""")
            
            if contact_fields_exist.get('hasEmail') or contact_fields_exist.get('hasMobile'):
                socketio.emit('log', {'message': f'📝 Contact fields found - filling...', 'level': 'info'})
                
                # Fill email if exists
                if contact_fields_exist.get('hasEmail'):
                    try:
                        email_filled = await page.evaluate(f"""(email) => {{
                            const emailInputs = document.querySelectorAll('input[type="email"], input[name*="email"], input[id*="email"]');
                            if (emailInputs.length > 0) {{
                                emailInputs[0].value = email;
                                emailInputs[0].dispatchEvent(new Event('input', {{ bubbles: true }}));
                                emailInputs[0].dispatchEvent(new Event('change', {{ bubbles: true }}));
                                return true;
                            }}
                            return false;
                        }}""", email)
                        
                        if email_filled:
                            socketio.emit('log', {'message': f'✅ Entered email: {email}', 'level': 'info'})
                    except Exception as e:
                        socketio.emit('log', {'message': f'⚠️ Email error: {str(e)[:100]}', 'level': 'warning'})
                
                await asyncio.sleep(1)
                
                # Fill mobile if exists
                if contact_fields_exist.get('hasMobile'):
                    try:
                        mobile_filled = await page.evaluate(f"""(mobile) => {{
                            const mobileInputs = document.querySelectorAll('input[type="tel"], input[name*="mobile"], input[name*="phone"], input[id*="mobile"]');
                            if (mobileInputs.length > 0) {{
                                mobileInputs[0].value = mobile;
                                mobileInputs[0].dispatchEvent(new Event('input', {{ bubbles: true }}));
                                mobileInputs[0].dispatchEvent(new Event('change', {{ bubbles: true }}));
                                return true;
                            }}
                            return false;
                        }}""", mobile)
                        
                        if mobile_filled:
                            socketio.emit('log', {'message': f'✅ Entered mobile: {mobile}', 'level': 'info'})
                    except Exception as e:
                        socketio.emit('log', {'message': f'⚠️ Mobile error: {str(e)[:100]}', 'level': 'warning'})
            else:
                socketio.emit('log', {'message': f'ℹ️ No contact fields (may be repeat booking)', 'level': 'info'})
            
            await asyncio.sleep(2)
            
            # Click Submit button using JavaScript
            socketio.emit('log', {'message': f'🔘 Looking for Submit button...', 'level': 'info'})
            submit_clicked = False
            
            try:
                submit_result = await page.evaluate("""() => {
                    const buttons = Array.from(document.querySelectorAll('button, input[type="submit"], a'));
                    const submitButton = buttons.find(btn => 
                        btn.textContent.toLowerCase().includes('submit') ||
                        btn.textContent.toLowerCase().includes('proceed') ||
                        btn.textContent.toLowerCase().includes('continue') ||
                        btn.value?.toLowerCase().includes('submit')
                    );
                    if (submitButton) {
                        submitButton.click();
                        return { success: true, text: submitButton.textContent || submitButton.value };
                    }
                    return { success: false };
                }""")
                
                if submit_result.get('success'):
                    socketio.emit('log', {'message': f'✅ Clicked Submit: {submit_result.get("text", "")}', 'level': 'info'})
                    submit_clicked = True
                    await asyncio.sleep(3)
                    await take_screenshot('12_after_submit')
                else:
                    socketio.emit('log', {'message': f'⚠️ Submit button not found', 'level': 'warning'})
                    await take_screenshot('12_no_submit_button')
            except Exception as e:
                socketio.emit('log', {'message': f'⚠️ Submit error: {str(e)[:100]}', 'level': 'warning'})
                await take_screenshot('12_no_submit_button')
            
            await asyncio.sleep(5)
            
            # Step 6: Payment Options page - Using XPaths
            socketio.emit('log', {'message': f'💳 Looking for payment section...', 'level': 'info'})
            await take_screenshot('13_payment_options_page')
            
            current_url = page.url
            socketio.emit('log', {'message': f'📍 Current URL: {current_url}', 'level': 'info'})
            
            # Click Add new UPI section: //*[@id="upi-card"]/div[2]
            socketio.emit('log', {'message': f'💰 Clicking UPI section...', 'level': 'info'})
            try:
                upi_section_xpath = '//*[@id="upi-card"]/div[2]'
                upi_section = await page.wait_for_selector(f'xpath={upi_section_xpath}', timeout=5000)
                if upi_section:
                    await upi_section.click()
                    socketio.emit('log', {'message': f'✅ Clicked UPI section', 'level': 'info'})
                    await asyncio.sleep(2)
                    await take_screenshot('14_upi_section_clicked')
            except Exception as e:
                socketio.emit('log', {'message': f'⚠️ UPI section error: {str(e)[:100]}', 'level': 'warning'})
            
            await asyncio.sleep(1)
            
            # Enter UPI ID in field: //*[@id="upi-card"]/div[2]/div/div/div
            socketio.emit('log', {'message': f'📝 Entering UPI ID...', 'level': 'info'})
            try:
                upi_input_xpath = '//*[@id="upi-card"]/div[2]/div/div/div'
                upi_input = await page.wait_for_selector(f'xpath={upi_input_xpath}', timeout=5000)
                if upi_input:
                    # Type into the input field
                    await upi_input.click()
                    await page.keyboard.type(upi_id)
                    socketio.emit('log', {'message': f'✅ Entered UPI ID: {upi_id}', 'level': 'info'})
            except Exception as e:
                socketio.emit('log', {'message': f'⚠️ UPI input error: {str(e)[:100]}', 'level': 'warning'})
            
            await asyncio.sleep(2)
            await take_screenshot('15_upi_entered')
            
            # Click Verify & Pay: //*[@id="super-container"]/div[1]/div[2]/div[1]/div[2]/div[2]/div/div/div/div[3]/div/div/button
            socketio.emit('log', {'message': f'🔘 Looking for Verify & Pay button...', 'level': 'info'})
            try:
                verify_xpath = '//*[@id="super-container"]/div[1]/div[2]/div[1]/div[2]/div[2]/div/div/div/div[3]/div/div/button'
                verify_btn = await page.wait_for_selector(f'xpath={verify_xpath}', timeout=10000)
                if verify_btn:
                    btn_text = await verify_btn.inner_text()
                    await verify_btn.click()
                    socketio.emit('log', {'message': f'✅ Clicked: {btn_text}', 'level': 'info'})
                else:
                    socketio.emit('log', {'message': f'⚠️ Verify & Pay button not found', 'level': 'warning'})
            except Exception as e:
                socketio.emit('log', {'message': f'⚠️ Verify button error: {str(e)[:100]}', 'level': 'warning'})
            
            await asyncio.sleep(5)
            
            # Step 7: Payment status page
            await take_screenshot('15_final_payment_status')
            final_url = page.url
            socketio.emit('log', {'message': f'📱 Reached payment page', 'level': 'info'})
            socketio.emit('log', {'message': f'🎉 PAYMENT REQUEST SENT TO YOUR UPI APP!', 'level': 'info'})
            socketio.emit('log', {'message': f'📍 URL: {final_url}', 'level': 'info'})
            socketio.emit('log', {'message': f'✅ Approve payment in PhonePe/GooglePay/Paytm', 'level': 'info'})
            socketio.emit('log', {'message': f'📸 Total screenshots taken: {screenshot_count}', 'level': 'info'})
            
            # Keep page open for 30 seconds for user to approve payment
            await asyncio.sleep(30)
            await take_screenshot('16_final_state')
            
            return True
            
        except Exception as e:
            socketio.emit('log', {'message': f'❌ Booking error: {str(e)}', 'level': 'error'})
            # Take screenshot for debugging
            try:
                await page.screenshot(path='booking_error.png')
                socketio.emit('log', {'message': f'📸 Screenshot saved: booking_error.png', 'level': 'info'})
            except:
                pass
            return False
        finally:
            await page.close()
    
    async def scrape_shows(self, target_date: datetime, movie_filter: str = None) -> List[Dict]:
        """Scrape shows for a specific date"""
        page = await self.browser_manager.new_page()
        shows = []
        
        try:
            date_code = target_date.strftime("%Y%m%d")
            url = f"https://in.bookmyshow.com/cinemas/{Config.CITY}/cinepolis-bsr-mall-omr-thoraipakkam/buytickets/{Config.THEATRE_CODE}/{date_code}"
            
            socketio.emit('log', {'message': f'Loading {url}', 'level': 'info'})
            await page.goto(url, timeout=Config.TIMEOUT, wait_until='domcontentloaded')
            
            # Wait for data
            for i in range(15):
                html = await page.content()
                if '"ShowTime":"' in html:
                    break
                await asyncio.sleep(1)
            
            html = await page.content()
            
            # Extract showtimes
            showtime_blocks = list(re.finditer(
                r'\{"ShowDateTime":[^}]*?"ShowTime":"([^"]+)".*?"Categories":\[([^\]]+)\].*?"ScreenName":"([^"]+)"',
                html,
                re.DOTALL
            ))
            
            socketio.emit('log', {'message': f'Found {len(showtime_blocks)} showtimes', 'level': 'info'})
            
            for match in showtime_blocks:
                time_str = match.group(1)
                categories_str = match.group(2)
                screen = match.group(3)
                
                # Find movie title
                start_pos = match.start()
                preceding_text = html[:start_pos]
                movie_matches = list(re.finditer(r'"EventTitle":"([^"]+)"', preceding_text))
                movie_title = movie_matches[-1].group(1) if movie_matches else "Unknown"
                
                # Filter by movie name if specified
                if movie_filter and movie_filter.lower() not in movie_title.lower():
                    continue
                
                # Extract prices and availability (original working pattern)
                category_pattern = r'\{[^}]*?"CurPrice":"([^"]+)"[^}]*?"AvailStatus":"([^"]+)"'
                categories = re.findall(category_pattern, categories_str)
                
                # Also try to extract category names separately
                category_names = re.findall(r'"CategoryName":"([^"]+)"', categories_str)
                
                if categories:
                    available_prices = []
                    all_prices = []
                    seat_categories = []
                    
                    for i, (price_str, avail_status) in enumerate(categories):
                        price = float(price_str)
                        all_prices.append(price)
                        
                        # Get category name if available
                        cat_name = category_names[i] if i < len(category_names) else "Seat"
                        seat_categories.append(f"{cat_name} (₹{price:.2f})")
                        
                        # AvailStatus: "0" = sold out, anything else = available
                        if avail_status != "0":
                            available_prices.append(price)
                    
                    if available_prices:
                        min_price = min(available_prices)
                        is_available = True
                    else:
                        min_price = min(all_prices) if all_prices else None
                        is_available = False
                    
                    if min_price:
                        shows.append({
                            'movie_name': movie_title,
                            'showtime': time_str,
                            'price': min_price,
                            'screen': screen,
                            'available': is_available,
                            'date': target_date.strftime('%Y-%m-%d'),
                            'booking_url': url,
                            'seat_categories': ', '.join(seat_categories) if seat_categories else 'N/A'
                        })
        
        except Exception as e:
            socketio.emit('log', {'message': f'Error: {str(e)}', 'level': 'error'})
        finally:
            await page.close()
        
        return shows

# ============================================================================
# NOTIFICATION SYSTEM
# ============================================================================

def send_telegram_notification(message: str):
    """Send Telegram notification"""
    if not Config.TELEGRAM_BOT_TOKEN or not Config.TELEGRAM_CHAT_ID:
        return False
    
    try:
        url = f"https://api.telegram.org/bot{Config.TELEGRAM_BOT_TOKEN}/sendMessage"
        data = {
            'chat_id': Config.TELEGRAM_CHAT_ID,
            'text': message,
            'parse_mode': 'HTML'
        }
        response = requests.post(url, data=data, timeout=10, verify=False)
        return response.status_code == 200
    except Exception as e:
        print(f"Telegram error: {e}")
        return False

def send_upi_notification(upi_id: str, show: Dict):
    """Send UPI payment notification with payment link"""
    # Create UPI payment deep link
    amount = show['price'] * monitoring.ticket_count
    upi_link = f"upi://pay?pa={upi_id}&pn=BMS Ticket&am={amount:.2f}&cu=INR&tn=Movie:{show['movie_name']} {show['showtime']}"
    
    seat_info = show.get('seat_categories', 'N/A')
    
    message = f"""
🎬 <b>Ticket Available!</b>

Movie: {show['movie_name']}
Date: {show['date']}
Time: {show['showtime']}
Screen: {show['screen']}
Seats: {seat_info}
Price: ₹{show['price']:.2f} x {monitoring.ticket_count} = ₹{amount:.2f}
Theatre: {Config.THEATRE_NAME}

💳 <b>UPI Payment Link:</b>
{upi_link}

🎫 <b>Book Tickets:</b>
{show['booking_url']}

⚡ Click the UPI link to pay instantly!
UPI ID: {upi_id}
"""
    
    # Send via Telegram (most reliable notification method)
    success = send_telegram_notification(message)
    
    # Log the UPI link in console
    print(f"\n{'='*60}")
    print(f"🎬 TICKET FOUND!")
    print(f"{'='*60}")
    print(f"Movie: {show['movie_name']}")
    print(f"Time: {show['showtime']}")
    print(f"Seats: {seat_info}")
    print(f"Amount: ₹{amount:.2f}")
    print(f"\n💳 UPI PAYMENT LINK:")
    print(f"{upi_link}")
    print(f"\n🎫 BOOKING URL:")
    print(f"{show['booking_url']}")
    print(f"{'='*60}\n")
    
    # Also emit to web UI with UPI link
    socketio.emit('notification', {
        'show': show,
        'upi_id': upi_id,
        'upi_link': upi_link,
        'amount': amount,
        'ticket_count': monitoring.ticket_count,
        'message': message
    })
    
    # Log the notification in UI
    socketio.emit('log', {
        'message': f'💳 Payment link generated for {upi_id}',
        'level': 'info'
    })
    
    socketio.emit('log', {
        'message': f'🎫 UPI Link: {upi_link}',
        'level': 'info'
    })
    
    return success

# ============================================================================
# MONITORING LOOP
# ============================================================================

async def monitor_loop():
    """Main monitoring loop"""
    browser_manager = BrowserManager()
    await browser_manager.start()
    
    try:
        scraper = BMSScraper(browser_manager)
        check_count = 0
        
        while monitoring.active:
            check_count += 1
            monitoring.last_check = datetime.now(Config.TIMEZONE)
            monitoring.status = f"Checking... (#{check_count})"
            
            socketio.emit('status_update', monitoring.to_dict())
            
            # Scrape shows
            shows = await scraper.scrape_shows(
                monitoring.target_date,
                monitoring.movie_name if monitoring.movie_name else None
            )
            
            # Check if shows meet criteria
            matching_shows = []
            socketio.emit('log', {
                'message': f'Checking {len(shows)} shows against price range ₹{monitoring.min_price}-₹{monitoring.max_price}',
                'level': 'info'
            })
            
            for show in shows:
                # Log each show for debugging
                socketio.emit('log', {
                    'message': f'{show["movie_name"]} {show["showtime"]}: ₹{show["price"]:.2f} - {"Available" if show["available"] else "Sold Out"}',
                    'level': 'info'
                })
                
                # Check price range
                if monitoring.min_price <= show['price'] <= monitoring.max_price:
                    socketio.emit('log', {
                        'message': f'✅ Price match: ₹{show["price"]:.2f} is within range',
                        'level': 'info'
                    })
                    # Check availability
                    if show['available']:
                        socketio.emit('log', {
                            'message': f'✅ MATCH FOUND! {show["movie_name"]} {show["showtime"]} - ₹{show["price"]:.2f}',
                            'level': 'info'
                        })
                        matching_shows.append(show)
                    else:
                        socketio.emit('log', {
                            'message': f'❌ Not available (sold out)',
                            'level': 'warning'
                        })
                else:
                    socketio.emit('log', {
                        'message': f'❌ Price ₹{show["price"]:.2f} outside range ₹{monitoring.min_price}-₹{monitoring.max_price}',
                        'level': 'warning'
                    })
            
            # Update UI with all shows
            socketio.emit('shows_update', {
                'all_shows': shows,
                'matching_shows': matching_shows
            })
            
            # If matching shows found, automatically book tickets
            if matching_shows:
                monitoring.found_shows = matching_shows
                monitoring.status = "✅ Found matching shows! Starting booking..."
                
                # Take the first matching show
                selected_show = matching_shows[0]
                
                socketio.emit('log', {
                    'message': f'🎯 Selected: {selected_show["movie_name"]} {selected_show["showtime"]} - ₹{selected_show["price"]:.2f}',
                    'level': 'info'
                })
                
                # Automatically book tickets
                booking_success = await scraper.book_tickets(
                    selected_show, 
                    monitoring.ticket_count,
                    monitoring.upi_id,
                    monitoring.email,
                    monitoring.mobile
                )
                
                if booking_success:
                    socketio.emit('log', {
                        'message': f'✅ BOOKING COMPLETED! Check your UPI app for payment request',
                        'level': 'info'
                    })
                    
                    # Send notification
                    send_upi_notification(monitoring.upi_id, selected_show)
                    
                    socketio.emit('monitoring_complete', {
                        'shows': [selected_show],
                        'message': 'Booking completed! Payment request sent to your UPI app.'
                    })
                else:
                    socketio.emit('log', {
                        'message': f'❌ Booking failed. Please book manually.',
                        'level': 'error'
                    })
                    
                    # Send manual booking link
                    send_upi_notification(monitoring.upi_id, selected_show)
                
                # Stop monitoring
                monitoring.active = False
                break
            
            # Wait before next check (10 seconds)
            if monitoring.active:
                monitoring.status = "Waiting for next check..."
                socketio.emit('status_update', monitoring.to_dict())
                await asyncio.sleep(10)
        
    except Exception as e:
        monitoring.status = f"Error: {str(e)}"
        socketio.emit('error', {'message': str(e)})
    finally:
        await browser_manager.close()
        monitoring.active = False
        monitoring.status = "Stopped"
        socketio.emit('status_update', monitoring.to_dict())

def start_monitoring_thread():
    """Start monitoring in a separate thread"""
    loop = asyncio.new_event_loop()
    asyncio.set_event_loop(loop)
    loop.run_until_complete(monitor_loop())

# ============================================================================
# ROUTES
# ============================================================================

@app.route('/')
def index():
    """Main page"""
    return render_template('index.html')

@app.route('/api/start', methods=['POST'])
def start_monitoring():
    """Start monitoring"""
    if monitoring.active:
        return jsonify({'error': 'Monitoring already active'}), 400
    
    data = request.json
    
    # Validate inputs
    if not data.get('movie_name'):
        return jsonify({'error': 'Movie name required'}), 400
    
    if not data.get('date'):
        return jsonify({'error': 'Date required'}), 400
    
    if not data.get('upi_id'):
        return jsonify({'error': 'UPI ID required'}), 400
    
    # Set monitoring parameters
    monitoring.movie_name = data['movie_name']
    monitoring.target_date = datetime.strptime(data['date'], '%Y-%m-%d')
    monitoring.min_price = float(data.get('min_price', 0))
    monitoring.max_price = float(data.get('max_price', 1000))
    monitoring.ticket_count = int(data.get('ticket_count', 1))
    monitoring.upi_id = data['upi_id']
    monitoring.email = data.get('email', 'manikandaprabu512@gmail.com')
    monitoring.mobile = data.get('mobile', '8682084457')
    monitoring.found_shows = []
    monitoring.active = True
    monitoring.status = "Starting..."
    
    # Start monitoring thread
    monitoring.thread = threading.Thread(target=start_monitoring_thread, daemon=True)
    monitoring.thread.start()
    
    return jsonify({'success': True, 'message': 'Monitoring started'})

@app.route('/api/stop', methods=['POST'])
def stop_monitoring():
    """Stop monitoring"""
    monitoring.active = False
    monitoring.status = "Stopped by user"
    return jsonify({'success': True, 'message': 'Monitoring stopped'})

@app.route('/api/status', methods=['GET'])
def get_status():
    """Get current monitoring status"""
    return jsonify(monitoring.to_dict())

@socketio.on('connect')
def handle_connect():
    """Handle WebSocket connection"""
    emit('status_update', monitoring.to_dict())

# ============================================================================
# MAIN
# ============================================================================

if __name__ == '__main__':
    port = int(os.getenv('PORT', 5000))
    socketio.run(app, host='0.0.0.0', port=port, debug=False, allow_unsafe_werkzeug=True)
