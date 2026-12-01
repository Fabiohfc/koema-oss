import asyncio
from playwright.async_api import async_playwright
import os

async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch()
        page = await browser.new_page()
        print("Navigation to Canvas...")
        await page.goto('http://localhost:5173')
        print("Waiting for network idle...")
        await page.wait_for_load_state('networkidle')
        await asyncio.sleep(5)  # Let WS connect and render
        out_path = os.path.join(os.getcwd(), 'dashboard_skill_test.png')
        await page.screenshot(path=out_path, full_page=True)
        print(f"Screenshot saved to {out_path}")
        await browser.close()

if __name__ == '__main__':
    asyncio.run(main())
