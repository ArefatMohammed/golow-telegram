"""GOLOW Live Studio: the OBS control panel and scenes for TikTok Live, served at live.golow.et.

* Admins sign in with their GOLOW admin platform credentials (phone + password). The backend checks them and
  confirms an active admin, then that GOLOW session is revoked: the browser gets only the studio's own signed
  session cookie and this server keeps no GOLOW tokens. Signing out revokes the studio session server-side too.
* OBS Browser Sources can't sign in, so the panel mints signed, expiring scene links (``?key=…``).
* Auction data comes through a read-only proxy of four public GET endpoints (no CORS setup needed on the API).
  Live events come straight from the API's anonymous SignalR hub.
* The AI live host (host.html, see host.py) asks this server for its lines and voice, so API keys stay here.
"""

import hashlib
import json
import logging
import re
import secrets
import time
from collections import deque
from pathlib import Path

from fastapi import APIRouter, Body, FastAPI, HTTPException, Query, Request
from fastapi.responses import JSONResponse, RedirectResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from ..api import GolowApi
from ..config import Settings
from .characters import CHARACTERS
from .feed import NewUserFeed
from .host import HostBrain, HostVoice, Moment, display_name
from .qr import qr_svg
from .tokens import sign, verify

log = logging.getLogger(__name__)

STATIC = Path(__file__).parent / "static"
COOKIE = "golow_studio"
#: Pages the panel session opens; the scenes also accept a scene key.
PANEL_PAGES = {"index.html"}
SCENE_PAGES = {"overlay.html", "board.html", "reveal.html", "host.html"}
#: The only API paths the proxy forwards (all anonymous GETs). Query parameters are filtered too.
PROXY_PATHS = [
    re.compile(r"^auctions$"),
    re.compile(r"^auctions/[0-9]{1,9}$"),
    re.compile(r"^auctions/[0-9]{1,9}/bids$"),
    re.compile(r"^auctions/[0-9]{1,9}/result$"),
]
PROXY_PARAMS = {"status", "page", "pageSize"}


class LoginBody(BaseModel):
    phone: str = Field(min_length=4, max_length=32)
    password: str = Field(min_length=1, max_length=256)


class _Attempts:
    """Login attempts per client IP. The backend rate-limits by IP too, but it sees this server's IP for everyone,
    so without this one person could lock every admin out."""

    def __init__(self, limit: int = 10, window: float = 600.0) -> None:
        self.limit, self.window = limit, window
        self._hits: dict[str, deque[float]] = {}

    def allow(self, ip: str, now: float | None = None) -> bool:
        now = time.monotonic() if now is None else now
        hits = self._hits.setdefault(ip, deque())
        while hits and now - hits[0] > self.window:
            hits.popleft()
        if len(hits) >= self.limit:
            return False
        hits.append(now)
        if len(self._hits) > 10_000:  # forget idle IPs
            self._hits = {k: v for k, v in self._hits.items() if v and now - v[-1] <= self.window}
        return True


class _SignedOut:
    """Session ids signed out before their expiry, so a copied cookie stops working at sign-out (sessions are
    otherwise stateless signed tokens). Entries leave when the session would have expired anyway, and the size is
    capped, so memory stays small."""

    def __init__(self, cap: int = 10_000) -> None:
        self.cap = cap
        self._until: dict[str, float] = {}

    def add(self, sid: str, exp: float, now: float | None = None) -> None:
        now = time.time() if now is None else now
        if len(self._until) >= self.cap:
            self._until = {k: v for k, v in self._until.items() if v > now}
            if len(self._until) >= self.cap:  # still full: drop the entries that expire soonest
                for k in sorted(self._until, key=self._until.get)[: self.cap // 10]:
                    del self._until[k]
        self._until[sid] = exp

    def __contains__(self, sid: object) -> bool:
        exp = self._until.get(sid) if isinstance(sid, str) else None
        if exp is None:
            return False
        if exp <= time.time():
            del self._until[sid]
            return False
        return True


def _secret(settings: Settings) -> bytes:
    assert settings.studio_secret is not None
    return settings.studio_secret.get_secret_value().encode()


def session_of(request: Request) -> dict | None:
    settings: Settings = request.app.state.settings
    token = request.cookies.get(COOKIE)
    session = verify(_secret(settings), token, "session") if token else None
    if session is None or session.get("sid") in request.app.state.studio_signed_out:
        return None
    return session


def scene_key_claims(request: Request) -> dict | None:
    settings: Settings = request.app.state.settings
    key = request.query_params.get("key") or request.headers.get("x-studio-key")
    return verify(_secret(settings), key, "scene") if key else None


def scene_key_ok(request: Request) -> bool:
    return scene_key_claims(request) is not None


def caller(request: Request) -> str | None:
    """The admin behind a request (panel session or scene key), for per-admin limits; None if neither."""
    claims = session_of(request) or scene_key_claims(request)
    return None if claims is None else f"uid:{claims.get('uid')}"


def content_security_policy(settings: Settings) -> str:
    """Only this site's own scripts (plus the pinned SignalR client) run on studio pages. Connections: this site,
    the GOLOW API's hub, and OBS's WebSocket server on the host's own computer."""
    api = settings.golow_api_origin
    hub = api.replace("https://", "wss://", 1).replace("http://", "ws://", 1)
    return "; ".join([
        "default-src 'self'",
        "script-src 'self' https://cdn.jsdelivr.net",
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "font-src 'self' https://fonts.gstatic.com",
        "img-src 'self' https: data:",
        f"connect-src 'self' {api} {hub} ws://127.0.0.1:* ws://localhost:*",
        "media-src 'self' data:",  # the AI host's voice clips arrive as data: URLs
        "frame-src 'self'",
        "frame-ancestors 'self'",
        "base-uri 'none'",
        "form-action 'self'",
        "object-src 'none'",
    ])


def build_router(settings: Settings, api: GolowApi, feed: NewUserFeed, brain: HostBrain, voice: HostVoice) -> APIRouter:
    router = APIRouter(prefix="/studio")
    attempts = _Attempts()
    # Paid AI host calls per admin per minute (lines and voice counted separately).
    line_calls = _Attempts(limit=settings.host_calls_per_minute, window=60)
    voice_calls = _Attempts(limit=settings.host_calls_per_minute, window=60)
    csp = content_security_policy(settings)
    security_headers = {
        "Cache-Control": "no-store",  # a new deploy must reach OBS without anyone clearing its cache
        "Content-Security-Policy": csp,
        "X-Frame-Options": "SAMEORIGIN",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "same-origin",
    }

    def page(name: str) -> Response:
        return Response(_versioned_page(name), media_type="text/html; charset=utf-8", headers=security_headers)

    @router.get("", include_in_schema=False)
    async def root_redirect() -> RedirectResponse:
        return RedirectResponse("studio/", status_code=307)

    @router.get("/")
    @router.get("/index.html")
    async def panel(request: Request) -> Response:
        if session_of(request) is None:
            return RedirectResponse("login", status_code=303)
        return page("index.html")

    @router.get("/login")
    async def login_page(request: Request) -> Response:
        if session_of(request) is not None:
            return RedirectResponse("./", status_code=303)
        return page("login.html")

    @router.get("/{name}.html")
    async def scene(name: str, request: Request) -> Response:
        filename = f"{name}.html"
        if filename not in SCENE_PAGES:
            raise HTTPException(status_code=404)
        if session_of(request) is None and not scene_key_ok(request):
            return Response("This scene link has expired or is invalid. Copy a fresh link from the control panel.", status_code=401, media_type="text/plain")
        return page(filename)

    @router.post("/auth/login")
    async def login(body: LoginBody, request: Request) -> JSONResponse:
        ip = request.client.host if request.client else "unknown"
        if not attempts.allow(ip):
            return JSONResponse({"error": "Too many attempts. Try again in a few minutes."}, status_code=429)
        result = await api.admin_login(body.phone.strip(), body.password)
        if result.outcome == "invalid":
            return JSONResponse({"error": "Wrong phone number or password."}, status_code=401)
        if result.outcome == "invalid_phone":
            return JSONResponse({"error": "Enter a valid Ethiopian phone number (09xxxxxxxx, 07xxxxxxxx or +251…)."}, status_code=400)
        if result.outcome == "not_admin":
            log.warning("Studio login refused for a non-admin account (user %s).", result.user_id)
            return JSONResponse({"error": "This account is not an active GOLOW admin."}, status_code=403)
        if result.outcome == "throttled":
            return JSONResponse({"error": "Too many attempts. Try again in a few minutes."}, status_code=429)
        if result.outcome != "ok":
            return JSONResponse({"error": "Couldn't reach GOLOW. Try again in a moment."}, status_code=502)
        log.info("Studio sign-in by admin %s.", result.user_id)
        ttl = settings.studio_session_hours * 3600
        claims = {"uid": result.user_id, "name": result.name or "Admin", "sid": secrets.token_urlsafe(12)}
        token = sign(_secret(settings), "session", claims, ttl)
        response = JSONResponse({"ok": True, "name": result.name})
        response.set_cookie(COOKIE, token, max_age=ttl, httponly=True, secure=settings.studio_cookie_secure, samesite="strict", path="/")
        return response

    @router.post("/auth/logout")
    async def logout(request: Request) -> JSONResponse:
        session = session_of(request)
        if session is not None and isinstance(session.get("sid"), str):
            request.app.state.studio_signed_out.add(session["sid"], session["exp"])
        response = JSONResponse({"ok": True})
        response.delete_cookie(COOKIE, path="/", httponly=True, secure=settings.studio_cookie_secure, samesite="strict")
        return response

    @router.get("/auth/me")
    async def me(request: Request) -> JSONResponse:
        session = session_of(request)
        if session is None:
            return JSONResponse({"error": "Signed out."}, status_code=401)
        return JSONResponse({"id": session.get("uid"), "name": session.get("name"), "expiresAt": session["exp"]})

    @router.post("/auth/scene-key")
    async def scene_key(request: Request) -> JSONResponse:
        session = session_of(request)
        if session is None:
            return JSONResponse({"error": "Signed out."}, status_code=401)
        ttl = settings.studio_scene_key_days * 86400
        key = sign(_secret(settings), "scene", {"uid": session.get("uid")}, ttl)
        return JSONResponse({"key": key, "expiresAt": int(time.time()) + ttl})

    @router.get("/config.js")
    async def config_js(request: Request) -> Response:
        session = session_of(request)
        config = {
            "hubUrl": settings.golow_api_origin + "/hubs/auctions",
            "apiHost": settings.golow_api_origin.split("://", 1)[-1],
            "environment": settings.environment,
            "botUsername": settings.bot_username,
            "websiteUrl": settings.website_url,
            "user": {"name": session.get("name")} if session else None,
            "host": {
                "character": settings.host_character, "language": settings.host_language, "brain": brain.label, "voices": voice.providers,
                "characters": [c.public(display_name(settings, c)) for c in CHARACTERS.values()],
            },
        }
        body = "window.GOLOW_STUDIO = " + json.dumps(config).replace("<", "\\u003c") + ";\n"
        return Response(body, media_type="application/javascript", headers={"Cache-Control": "no-store"})

    @router.get("/qr.svg")
    async def qr(request: Request, auction: int = Query(gt=0, lt=10**9)) -> Response:
        """QR code for the bid-now banner: opens this auction in the GOLOW bot (t.me/<bot>?start=auction_<id>),
        which hands the viewer the Mini App on that auction."""
        if session_of(request) is None and not scene_key_ok(request):
            return Response(status_code=401)
        if not settings.bot_username:
            raise HTTPException(status_code=404)
        svg = qr_svg(f"https://t.me/{settings.bot_username}?start=auction_{auction}")
        return Response(svg, media_type="image/svg+xml", headers={"Cache-Control": "private, max-age=3600"})

    @router.get("/feed/welcome")
    async def welcome_feed(request: Request, after: int = -1) -> JSONResponse:
        """New GOLOW users for the overlay's welcome popup: display names only."""
        if session_of(request) is None and not scene_key_ok(request):
            return JSONResponse({"error": "Signed out."}, status_code=401)
        await feed.maybe_poll()
        seq, events = feed.since(after)
        return JSONResponse(
            {"seq": seq, "status": feed.status, "events": [{"seq": e.seq, "name": e.name, "source": e.source} for e in events]},
            headers={"Cache-Control": "no-store"},
        )

    @router.post("/host/line")
    async def host_line(request: Request, body: dict = Body(...)) -> JSONResponse:
        """One spoken line for a moment of the stream (see host.py)."""
        who = caller(request)
        if who is None:
            return JSONResponse({"error": "Signed out."}, status_code=401)
        if not line_calls.allow(who):
            return JSONResponse({"error": "Too many host lines this minute."}, status_code=429)
        try:
            moment = Moment.parse(body, settings.host_language, settings.host_character)
        except ValueError as e:
            return JSONResponse({"error": str(e)}, status_code=400)
        return JSONResponse(await brain.line(moment), headers={"Cache-Control": "no-store"})

    @router.post("/host/tts")
    async def host_tts(request: Request, body: dict = Body(...)) -> JSONResponse:
        """The line as audio, or {"audio": null} when the page should use the browser's own voice."""
        who = caller(request)
        if who is None:
            return JSONResponse({"error": "Signed out."}, status_code=401)
        text = str(body.get("text") or "").strip()[:400] if isinstance(body, dict) else ""
        if not text:
            return JSONResponse({"error": "no text"}, status_code=400)
        if not voice_calls.allow(who):
            return JSONResponse({"error": "Too many voice clips this minute."}, status_code=429)
        cid = body.get("character") if isinstance(body.get("character"), str) else None
        return JSONResponse(await voice.speak(text, cid), headers={"Cache-Control": "no-store"})

    @router.get("/api/{path:path}")
    async def proxy(path: str, request: Request) -> Response:
        if session_of(request) is None and not scene_key_ok(request):
            return JSONResponse({"success": False, "message": "Signed out."}, status_code=401)
        if not any(p.match(path) for p in PROXY_PATHS):
            raise HTTPException(status_code=404)
        params = {k: v[:40] for k, v in request.query_params.items() if k in PROXY_PARAMS}
        upstream = await api.public_get("/" + path, params)
        if upstream is None:
            return JSONResponse({"success": False, "message": "GOLOW API unreachable."}, status_code=502)
        return Response(upstream.content, status_code=upstream.status_code, media_type="application/json", headers={"Cache-Control": "no-store"})

    return router


class StudioHostMiddleware:
    """On the studio's own host (live.golow.et), every path maps into /studio, so that host serves the studio
    at / and can never reach this service's webhook, /internal/notify or health check."""

    def __init__(self, app, host: str) -> None:
        self.app = app
        self.host = host

    async def __call__(self, scope, receive, send):
        if scope["type"] in ("http", "websocket"):
            host = ""
            for name, value in scope.get("headers") or []:
                if name == b"host":
                    host = value.decode("latin-1").split(":", 1)[0].lower()
                    break
            if host == self.host and not scope["path"].startswith("/studio/"):
                path = "/studio" + scope["path"] if scope["path"] != "/studio" else "/studio/"
                scope = dict(scope, path=path, raw_path=path.encode())
        await self.app(scope, receive, send)


_ASSET_REF = re.compile(r'((?:src|href)=")((?:js|css)/[A-Za-z0-9_.-]+\.(?:js|css))"')


def _versioned_page(name: str, _cache: dict[str, bytes] = {}) -> bytes:
    """The page with every js/ and css/ link stamped with a hash of that file (js/panel.js?v=1a2b3c4d5e).
    A deploy that changes a script changes its URL, so OBS, browsers and Cloudflare (which overrides our
    Cache-Control with its own 4-hour browser TTL) can never keep running an old copy."""
    if name not in _cache:
        html = (STATIC / name).read_text(encoding="utf-8")

        def stamp(m: re.Match[str]) -> str:
            asset = STATIC / m.group(2)
            if not asset.is_file():
                return m.group(0)
            digest = hashlib.sha256(asset.read_bytes()).hexdigest()[:10]
            return f'{m.group(1)}{m.group(2)}?v={digest}"'

        _cache[name] = _ASSET_REF.sub(stamp, html).encode("utf-8")
    return _cache[name]


class _RevalidatedFiles(StaticFiles):
    """Scripts and styles: every browser, OBS browser source and Cloudflare checks for a newer copy on each load
    (a tiny 304 when unchanged). Without this, Cloudflare's 4-hour default kept the old panel and scenes running
    for hours after a deploy (no AI host link, new card templates not applied)."""

    async def get_response(self, path: str, scope) -> Response:
        response = await super().get_response(path, scope)
        response.headers["Cache-Control"] = "no-cache"
        return response


def mount(app: FastAPI, settings: Settings, api: GolowApi, feed: NewUserFeed, brain: HostBrain | None = None, voice: HostVoice | None = None) -> None:
    app.state.studio_signed_out = _SignedOut()
    brain = brain or HostBrain(settings)
    voice = voice or HostVoice(settings)
    app.state.host_voice = voice  # closed on shutdown
    app.state.host_brain = brain
    app.include_router(build_router(settings, api, feed, brain, voice))
    for folder in ("js", "css", "sounds", "img"):
        (STATIC / folder).mkdir(exist_ok=True)
        files = _RevalidatedFiles if folder in ("js", "css") else StaticFiles
        app.mount(f"/studio/{folder}", files(directory=STATIC / folder), name=f"studio-{folder}")
    app.add_middleware(StudioHostMiddleware, host=settings.studio_host)
