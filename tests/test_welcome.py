import asyncio

import httpx
import pytest
import respx
from fastapi.testclient import TestClient
from pydantic import SecretStr

from golow_telegram.api import GolowApi, LinkResult
from golow_telegram.app import create_app
from golow_telegram.handlers import on_contact
from golow_telegram.studio import feed as feed_mod
from golow_telegram.studio.feed import NewUserFeed, display_name
from golow_telegram.studio.tokens import sign

from .conftest import KEY, make_message

API = "https://api.test/api/v1"
SECRET = "s" * 40


def page(latest, *rows):
    return {"success": True, "data": {"latestId": latest, "users": [{"id": i, "displayName": n, "signupSource": s} for i, n, s in rows]}}


def test_display_name_never_more_than_first_name_and_initial():
    assert display_name("Abebe Kebede Tesfaye") == "Abebe K."
    assert display_name("Abebe", "Kebede") == "Abebe K."
    assert display_name("ሙሉጌታ") == "ሙሉጌታ"
    assert display_name("  ", None) is None


@respx.mock
def test_feed_welcomes_only_users_registered_after_it_started(monkeypatch):
    monkeypatch.setattr(feed_mod, "POLL_SECONDS", 0)
    route = respx.get(f"{API}/internal/telegram/new-users")
    feed = NewUserFeed(GolowApi(API, KEY))

    async def run():
        route.respond(200, json=page(3))
        await feed.maybe_poll()  # baseline: nobody welcomed
        assert feed.since(0) == (0, []) and feed.status == "ok"
        route.respond(200, json=page(5, (4, "Sara A.", "website"), (5, "Abel T.", "telegram")))
        await feed.maybe_poll()
        seq, events = feed.since(0)
        assert [(e.name, e.source) for e in events] == [("Sara A.", "website"), ("Abel T.", "telegram")]
        feed.push(5, "Abel T.", "telegram")  # the same user from the bot is not welcomed twice
        assert feed.since(0)[0] == seq
        assert feed.since(-1) == (seq, [])  # a scene that just loaded doesn't replay old welcomes

    asyncio.run(run())
    first, second = route.calls[0].request, route.calls[1].request
    assert "afterId" not in str(first.url) and "afterId=3" in str(second.url)  # a cursor, not the whole user list
    assert first.headers["x-internal-key"] == KEY and "authorization" not in first.headers  # no admin session


@respx.mock
def test_feed_backs_off_while_the_api_is_down_and_recovers(monkeypatch):
    monkeypatch.setattr(feed_mod, "POLL_SECONDS", 0.01)
    route = respx.get(f"{API}/internal/telegram/new-users")
    feed = NewUserFeed(GolowApi(API, KEY))

    async def run():
        route.side_effect = httpx.ConnectError("down")
        await feed.maybe_poll()
        assert feed.status == "error" and feed._interval() > feed_mod.POLL_SECONDS
        await feed.maybe_poll()  # inside the back-off window: no new request
        assert route.call_count == 1
        route.side_effect = None
        route.respond(200, json=page(7))
        await asyncio.sleep(feed._interval() + 0.01)
        await feed.maybe_poll()
        assert feed.status == "ok" and feed._interval() == feed_mod.POLL_SECONDS

    asyncio.run(run())


def test_feed_memory_is_bounded(monkeypatch):
    monkeypatch.setattr(feed_mod, "RECENT_IDS", 50)
    feed = NewUserFeed(GolowApi(API, KEY))
    for i in range(1000):
        feed.push(i, f"User {i}", "website")
    assert len(feed._events) == 100 and len(feed._recent) == 50 and len(feed._recent_set) == 50
    assert feed.since(0)[0] == 1000


def test_telegram_signup_is_welcomed_with_first_name_and_initial(settings):
    feed = NewUserFeed(GolowApi(API, KEY))
    api = type("A", (), {})()

    async def link(*a, **k):
        return LinkResult("CreatedAccount", 77)

    api.link = link
    msg = make_message(contact={"user_id": 42, "phone_number": "+251911000000"})
    asyncio.run(on_contact(msg, api, settings, welcome_feed=feed))
    assert [(e.name, e.source) for e in feed.since(0)[1]] == [("Abebe K.", "telegram")]


@pytest.fixture
def studio_settings(settings):
    return settings.model_copy(update={"studio_secret": SecretStr(SECRET), "studio_cookie_secure": False})


@respx.mock
def test_welcome_endpoint_needs_a_key_and_returns_names_only(studio_settings, bot):
    respx.get(f"{API}/internal/telegram/new-users").respond(200, json=page(3))
    app = create_app(studio_settings, bot=bot, api=GolowApi(API, KEY))
    with TestClient(app) as c:
        assert c.get("/studio/feed/welcome").status_code == 401
        key = sign(SECRET.encode(), "scene", {"uid": 1}, 600)
        first = c.get(f"/studio/feed/welcome?key={key}").json()
        assert first == {"seq": 0, "status": "ok", "events": []}
        app.state.dp["welcome_feed"].push(9, "Sara A.", "telegram")
        body = c.get(f"/studio/feed/welcome?key={key}&after=0").json()
        assert body["events"] == [{"seq": 1, "name": "Sara A.", "source": "telegram"}]
