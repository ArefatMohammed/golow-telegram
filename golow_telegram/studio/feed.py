"""New-user feed for the overlay's welcome popup.

Two sources, merged and de-duplicated by GOLOW user id:
* The bot itself: a Telegram user whose phone share created a GOLOW account (instant).
* GET /internal/telegram/new-users on the backend (with the bot's internal key), polled at most every POLL_SECONDS
  while a scene is asking. It returns display names only and a cursor, so this service keeps no admin session and
  no list of everyone who ever registered.

Memory stays fixed: the last 100 events, the last RECENT_IDS user ids (for de-duplication) and one cursor.
Only a display name leaves this module: first name + last initial ("Abebe K."). Never a phone number.
"""

import asyncio
import logging
import time
from collections import deque
from dataclasses import dataclass

from ..api import GolowApi

log = logging.getLogger(__name__)

POLL_SECONDS = 5.0
#: When the API is unreachable, wait up to this many POLL_SECONDS between tries (5 s → 60 s).
MAX_BACKOFF_STEPS = 12
PAGE_LIMIT = 20
RECENT_IDS = 2000


def display_name(first: str | None, last: str | None = None) -> str | None:
    """'Abebe Kebede' → 'Abebe K.'; a single name stays as it is. None when there is nothing usable."""
    parts = " ".join(p for p in (first, last) if p).split()
    if not parts:
        return None
    name = parts[0][:24]
    return f"{name} {parts[1][0]}." if len(parts) > 1 else name


@dataclass(frozen=True)
class Welcome:
    seq: int
    name: str | None
    source: str


class NewUserFeed:
    def __init__(self, api: GolowApi) -> None:
        self.api = api
        self.status = "starting"  # starting | ok | error
        self._events: deque[Welcome] = deque(maxlen=100)
        self._seq = 0
        self._cursor: int | None = None  # newest backend user id already handled
        self._recent: deque[int] = deque(maxlen=RECENT_IDS)
        self._recent_set: set[int] = set()
        self._failures = 0
        self._last_poll = 0.0
        self._lock = asyncio.Lock()

    # ---------- events ----------
    def _first_time(self, user_id: int) -> bool:
        """True the first time a user id is seen (bounded: only the most recent RECENT_IDS are remembered)."""
        if user_id in self._recent_set:
            return False
        if len(self._recent) == self._recent.maxlen:
            self._recent_set.discard(self._recent[0])
        self._recent.append(user_id)
        self._recent_set.add(user_id)
        return True

    def push(self, user_id: int | None, name: str | None, source: str) -> None:
        if user_id is not None and not self._first_time(user_id):
            return
        self._seq += 1
        self._events.append(Welcome(self._seq, name, source))

    def since(self, after: int) -> tuple[int, list[Welcome]]:
        """Events after `after`. A negative `after` (a scene that just loaded) gets only the current position."""
        if after < 0:
            return self._seq, []
        return self._seq, [e for e in self._events if e.seq > after]

    # ---------- polling the backend ----------
    def _interval(self) -> float:
        return POLL_SECONDS * min(2 ** self._failures, MAX_BACKOFF_STEPS)

    async def maybe_poll(self) -> None:
        if time.monotonic() - self._last_poll < self._interval():
            return
        async with self._lock:
            if time.monotonic() - self._last_poll < self._interval():
                return
            self._last_poll = time.monotonic()
            data = await self.api.new_users(self._cursor, PAGE_LIMIT)
            if data is None or not isinstance(data.get("latestId"), int):
                self._failures = min(self._failures + 1, 8)
                self.status = "error"
                return
            self._failures = 0
            self.status = "ok"
            if self._cursor is None:  # first look: these are already registered, welcome nobody
                self._cursor = data["latestId"]
                return
            for u in data.get("users") or []:
                if isinstance(u.get("id"), int):
                    self.push(u["id"], u.get("displayName"), str(u.get("signupSource") or "website").lower())
            self._cursor = max(self._cursor, data["latestId"])
