"""
Safe BMS Canvas Coordinate Extractor
Uses proper delays and browser context to avoid blocking
"""
import asyncio
import time
from playwright.async_api import async_playwright

async def extract_canvas_seats():
    """Extract seat positions from BMS canvas"""
    
    async with async_playwright() as p:
        # Use stealth browser settings
        browser = await p.chromium.launch(
            headless=False,
            args=[
                '--disable-blink-features=AutomationControlled',
                '--disable-dev-shm-usage',
                '--no-sandbox',
            ]
        )
        
        context = await browser.new_context(
            viewport={'width': 1920, 'height': 1080},
            user_agent='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
            locale='en-IN'
        )
        
        # Remove automation flags
        await context.add_init_script("""
            Object.defineProperty(navigator, 'webdriver', {
                get: () => false
            });
        """)
        
        page = await context.new_page()
        
        print("=" * 80)
        print("BMS CANVAS SEAT EXTRACTOR - WITH ANTI-BLOCKING")
        print("=" * 80)
        
        try:
            # Step 1: Go to listings page
            url = "https://in.bookmyshow.com/cinemas/chennai/cinepolis-bsr-mall-omr-thoraipakkam/buytickets/CBMC/20251126"
            print(f"\n1. Loading: {url}")
            print("   Please wait...")
            
            await page.goto(url, wait_until='networkidle')
            await asyncio.sleep(5)  # Extra wait to appear human
            
            # Check if blocked
            content = await page.content()
            if 'blocked' in content.lower():
                print("❌ BLOCKED! Wait a few minutes and try again.")
                await browser.close()
                return
            
            print("✅ Page loaded successfully")
            
            # Step 2: Find Mask movie link
            print("\n2. Looking for Mask movie...")
            mask_found = await page.evaluate("""() => {
                const links = Array.from(document.querySelectorAll('a'));
                const maskLink = links.find(a => a.textContent.includes('Mask'));
                if (maskLink) {
                    return maskLink.href;
                }
                return null;
            }""")
            
            if not mask_found:
                print("❌ Mask movie not found")
                await browser.close()
                return
            
            print(f"✅ Found Mask: {mask_found}")
            
            # Step 3: Click showtime
            print("\n3. Clicking showtime...")
            await page.click('a[href*="seat-layout"]')
            await asyncio.sleep(7)  # Wait for page navigation
            
            print(f"   Current URL: {page.url}")
            
            # Step 4: Handle seat count popup
            print("\n4. Handling seat count popup...")
            
            # Check if slider exists
            slider_xpath = '//*[@id="bottomSheet-model-close"]/div/div/div/div[2]/div[1]/input'
            try:
                slider = await page.wait_for_selector(f'xpath={slider_xpath}', timeout=5000)
                print("✅ Found seat count slider")
                
                # Set slider to 3
                await page.evaluate("""() => {
                    const slider = document.evaluate('//*[@id="bottomSheet-model-close"]/div/div/div/div[2]/div[1]/input', document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue;
                    if (slider) {
                        slider.value = 3;
                        slider.dispatchEvent(new Event('input', { bubbles: true }));
                        slider.dispatchEvent(new Event('change', { bubbles: true }));
                    }
                }""")
                print("✅ Set slider to 3 seats")
                await asyncio.sleep(1)
                
                # Click Select Seats button
                button_xpath = '//*[@id="bottomSheet-model-close"]/div/div/div/div[5]/button'
                select_btn = await page.wait_for_selector(f'xpath={button_xpath}', timeout=5000)
                await select_btn.click()
                print("✅ Clicked Select Seats button")
                await asyncio.sleep(5)
                
            except Exception as e:
                print(f"⚠️ Popup handling: {e}")
            
            # Step 5: Analyze canvas
            print("\n5. Analyzing canvas seat map...")
            canvas_xpath = '//*[@id="super-container"]/div/div[2]/div[1]/div/canvas[3]'
            
            canvas_info = await page.evaluate(f"""() => {{
                const canvas = document.evaluate('{canvas_xpath}', document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue;
                if (!canvas) {{
                    return {{ found: false }};
                }}
                
                const rect = canvas.getBoundingClientRect();
                return {{
                    found: true,
                    width: canvas.width,
                    height: canvas.height,
                    rect: {{
                        x: rect.x,
                        y: rect.y,
                        width: rect.width,
                        height: rect.height
                    }}
                }};
            }}""")
            
            if canvas_info['found']:
                print("✅ Canvas found!")
                print(f"   Canvas dimensions: {canvas_info['width']}x{canvas_info['height']}")
                print(f"   Screen position: x={canvas_info['rect']['x']}, y={canvas_info['rect']['y']}")
                print(f"   Screen size: {canvas_info['rect']['width']}x{canvas_info['rect']['height']}")
                
                # Calculate good clicking positions (middle area, spread out)
                canvas_rect = canvas_info['rect']
                center_x = canvas_rect['x'] + canvas_rect['width'] / 2
                center_y = canvas_rect['y'] + canvas_rect['height'] / 2
                
                # Good seat positions (middle rows, slightly spread)
                seat_positions = [
                    {'x': center_x - 60, 'y': center_y},      # Left of center
                    {'x': center_x, 'y': center_y},           # Center
                    {'x': center_x + 60, 'y': center_y},      # Right of center
                ]
                
                print(f"\n6. Suggested seat click positions for 3 seats:")
                for i, pos in enumerate(seat_positions, 1):
                    print(f"   Seat {i}: x={pos['x']:.0f}, y={pos['y']:.0f}")
                
                # Try clicking these positions
                print(f"\n7. Testing seat clicks...")
                for i, pos in enumerate(seat_positions, 1):
                    await page.mouse.click(pos['x'], pos['y'])
                    print(f"✅ Clicked seat {i}")
                    await asyncio.sleep(0.5)
                
                await asyncio.sleep(3)
                await page.screenshot(path='canvas_seats_clicked.png', full_page=True)
                print("\n📸 Screenshot saved: canvas_seats_clicked.png")
                
                # Check if Pay button appeared
                print("\n8. Checking for Pay button...")
                pay_info = await page.evaluate("""() => {
                    const buttons = Array.from(document.querySelectorAll('button'));
                    const payBtn = buttons.find(btn => btn.textContent.toLowerCase().includes('pay'));
                    if (payBtn) {
                        return {
                            found: true,
                            text: payBtn.textContent,
                            xpath: payBtn.id ? `//*[@id="${payBtn.id}"]` : null
                        };
                    }
                    return { found: false };
                }""")
                
                if pay_info['found']:
                    print(f"✅ Pay button found: {pay_info['text']}")
                    if pay_info['xpath']:
                        print(f"   XPath: {pay_info['xpath']}")
                else:
                    print("⚠️ Pay button not visible yet")
                
            else:
                print("❌ Canvas not found")
            
            print("\n" + "=" * 80)
            print("EXTRACTION COMPLETE!")
            print("=" * 80)
            
            await asyncio.sleep(5)
            
        except Exception as e:
            print(f"\n❌ Error: {e}")
        
        finally:
            await browser.close()

if __name__ == "__main__":
    asyncio.run(extract_canvas_seats())
