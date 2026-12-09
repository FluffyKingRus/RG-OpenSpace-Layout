"""Run with Python Playwright and Chromium. All network responses are local fixtures."""
from collections import Counter
import json
import os
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import expect, sync_playwright

PACKAGE = Path(__file__).resolve().parents[1]
LAYOUT = json.loads((PACKAGE / "layout.json").read_text())
PORTAL = "https://portal.example.invalid"
WIDGET = "https://widget.example.invalid/RGemployeeMapVK/"
SDK_IMPORT = "import * as SDK from '@vk-hr-tek/external-sdk';"


def check(browser, width, height):
    page = browser.new_page(viewport={"width": width, "height": height})
    page.set_default_timeout(10000)
    errors = []
    calls = Counter()
    seat = "6.82"
    version = 1
    failure = None
    auth = (PACKAGE / "vk-auth.js").read_text()
    assert SDK_IMPORT in auth
    page.on("pageerror", lambda exc: errors.append(str(exc)))

    def respond(route):
        name = urlparse(route.request.url).path.split("/")[-1]
        calls[name] += 1
        if name == "portal":
            route.fulfill(content_type="text/html", body=(
                f'<iframe style="position:fixed;inset:0;width:100%;height:100%;border:0" '
                f'src="{WIDGET}RGmap.html?seat=6.82"></iframe>'
            ))
        elif name == "RGmap.html":
            route.fulfill(content_type="text/html", path=PACKAGE / name)
        elif name == "vk-auth.js":
            stub = "const SDK={default:class {async init(){return {accessToken:'fixture'}}}};"
            route.fulfill(content_type="text/javascript", body=auth.replace(SDK_IMPORT, stub))
        elif name == "config":
            route.fulfill(json={"clientId": "fixture", "portalOrigin": PORTAL})
        elif name == "session":
            route.fulfill(json={"id": "test@example.invalid", "idType": "email",
                                "seatCode": seat, "isAdmin": False})
        elif name == "map":
            route.fulfill(json={"html": (PACKAGE / "private/map-app.html").read_text()})
        elif name == "layout":
            if failure == "network":
                route.abort()
            elif failure == "auth":
                route.fulfill(status=401, json={"error": "Сессия истекла"})
            else:
                route.fulfill(json={"version": version, "layout": {} if failure else LAYOUT})
        else:
            errors.append("Unexpected request: " + name)
            route.abort()

    page.route("**/*", respond)
    page.clock.install()
    page.goto(PORTAL + "/portal")
    frame = page.frame_locator("iframe")
    search = frame.locator("#employeeSearch")
    expect(search).to_have_value("6.82")
    expect(frame.locator("#rgDataNotice")).to_be_hidden()
    skip = frame.locator(".skip-map")
    skip.focus()
    skip.press("Enter")
    expect(frame.locator("#minus")).to_be_focused()
    assert search.evaluate("() => document.body.scrollWidth <= innerWidth")
    page.clock.fast_forward(65000)
    assert calls["layout"] == calls["session"] == 1

    seat, version = "6.83", 2
    page.reload()
    expect(search).to_have_value("6.82")
    frame.locator("#myWorkplace").click()
    expect(search).to_have_value(seat)
    assert search.evaluate("() => rgLayout.version") == 2
    assert calls["layout"] == calls["session"] == 2
    for failure, message in [("invalid", "Некорректная планировка"),
                             ("network", "Проверьте соединение")]:
        page.reload()
        expect(frame.locator("#rgDataNotice")).to_contain_text(message)
        failure = None
        frame.get_by_role("button", name="Повторить загрузку").click()
        expect(search).to_have_value("6.82")
        expect(frame.locator("#rgDataNotice")).to_be_hidden()
    failure = "auth"
    page.reload()
    expect(frame.get_by_role("alert")).to_contain_text("Сессия истекла")
    expect(frame.get_by_role("button", name="Повторить подключение")).to_be_focused()
    assert not errors, errors
    page.close()


if __name__ == "__main__":
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        for size in [(1100, 700), (375, 520)]:
            check(browser, *size)
            print("Passed:", *size)
        browser.close()
