"""Referral codes from deep links (t.me/GolowBidBot?start=ref_CODE), remembered until the user shares their phone.

The account is only created when the user shares their phone number, which can happen a while after /start, so
the code is kept here in the meantime. In memory, bounded and with an expiry: a restart forgets pending codes (the
user can open the friend's link again), and nothing grows without limit.
"""

import re
import time
from collections import OrderedDict

#: "ref_" + the code as the backend creates it (letters/digits). Anything else is ignored.
REF_PAYLOAD = re.compile(r"^ref_([A-Za-z0-9]{4,16})$")


def referral_code(start_payload: str | None) -> str | None:
    """The referral code in a /start payload ("ref_AB12CD3" → "AB12CD3"), or None."""
    match = REF_PAYLOAD.match(start_payload or "")
    return match.group(1).upper() if match else None


class PendingReferrals:
    """telegram_user_id → referral code, until used or expired. The latest link a user opened wins."""

    def __init__(self, max_entries: int = 50_000, ttl_seconds: float = 7 * 24 * 3600, clock=time.monotonic) -> None:
        self._items: OrderedDict[int, tuple[str, float]] = OrderedDict()
        self._max = max_entries
        self._ttl = ttl_seconds
        self._clock = clock

    def remember(self, telegram_user_id: int, code: str) -> None:
        self._items.pop(telegram_user_id, None)
        self._items[telegram_user_id] = (code, self._clock() + self._ttl)
        while len(self._items) > self._max:
            self._items.popitem(last=False)  # oldest first

    def get(self, telegram_user_id: int) -> str | None:
        item = self._items.get(telegram_user_id)
        if item is None:
            return None
        code, expires = item
        if self._clock() >= expires:
            del self._items[telegram_user_id]
            return None
        return code

    def forget(self, telegram_user_id: int) -> None:
        self._items.pop(telegram_user_id, None)

    def __len__(self) -> int:
        return len(self._items)
