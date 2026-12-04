from unittest.mock import AsyncMock

import pytest
from aiogram.filters import CommandObject

from golow_telegram import handlers
from golow_telegram.api import LinkResult
from golow_telegram.referrals import PendingReferrals, referral_code
from golow_telegram.texts import TEXTS

from .conftest import make_message


def buttons(call) -> list:
    markup = call.kwargs.get("reply_markup")
    return [b for row in getattr(markup, "inline_keyboard", []) for b in row]


@pytest.mark.asyncio
async def test_start_shows_open_button_and_share_prompt(settings):
    msg = make_message()
    await handlers.on_start(msg, CommandObject(prefix="/", command="start", args=None), settings)
    first, second = msg.answer.call_args_list
    assert first.args[0] == TEXTS["am"]["welcome"]
    assert buttons(first)[0].web_app.url == "https://app.test/tg"
    assert second.kwargs["reply_markup"].keyboard[0][0].request_contact is True


@pytest.mark.asyncio
async def test_start_deep_link_opens_that_auction(settings):
    msg = make_message()
    await handlers.on_start(msg, CommandObject(prefix="/", command="start", args="auction_11"), settings)
    assert buttons(msg.answer.call_args_list[0])[0].web_app.url == "https://app.test/tg?start=auction_11"


@pytest.mark.asyncio
async def test_start_ignores_unknown_payload(settings):
    msg = make_message()
    await handlers.on_start(msg, CommandObject(prefix="/", command="start", args="javascript:alert(1)"), settings)
    assert buttons(msg.answer.call_args_list[0])[0].web_app.url == "https://app.test/tg"


@pytest.mark.asyncio
async def test_amharic_user_gets_amharic(settings):
    msg = make_message(lang="am")
    await handlers.on_help(msg, settings)
    assert msg.answer.call_args.args[0] == TEXTS["am"]["help"]


@pytest.mark.asyncio
async def test_own_contact_links_account(settings):
    api = AsyncMock()
    api.link.return_value = LinkResult("LinkedExisting", 2)
    msg = make_message(user_id=42, contact={"user_id": 42, "phone_number": "+251911222333"})
    await handlers.on_contact(msg, api, settings)
    api.link.assert_awaited_once_with(42, "+251911222333", "Abebe", "Kebede", "abebe_k", "en", referral_code=None)
    assert msg.answer.call_args_list[0].args[0] == TEXTS["am"]["linked_existing"]


@pytest.mark.parametrize("contact", [{"user_id": 999, "phone_number": "+251911000000"}, {"user_id": None, "phone_number": "+251911000000"}])
@pytest.mark.asyncio
async def test_someone_elses_contact_is_refused(settings, contact):
    api = AsyncMock()
    msg = make_message(user_id=42, contact=contact)
    await handlers.on_contact(msg, api, settings)
    api.link.assert_not_awaited()
    assert msg.answer.call_args.args[0] == TEXTS["am"]["not_own_contact"]


@pytest.mark.parametrize(("outcome", "key"), [("conflict", "conflict"), ("invalid", "invalid_phone"), ("error", "error"), ("CreatedAccount", "created_account")])
@pytest.mark.asyncio
async def test_link_outcomes_are_explained(settings, outcome, key):
    api = AsyncMock()
    api.link.return_value = LinkResult(outcome)
    msg = make_message(user_id=7, contact={"user_id": 7, "phone_number": "0911999888"})
    await handlers.on_contact(msg, api, settings)
    assert msg.answer.call_args_list[0].args[0] == TEXTS["am"][key]


# ─── Referral invites (t.me/<bot>?start=ref_CODE) ───────────────────────────


def test_referral_code_parsing():
    assert referral_code("ref_ab12cd3") == "AB12CD3"
    assert referral_code("auction_11") is None
    assert referral_code("ref_") is None
    assert referral_code("ref_bad code!") is None
    assert referral_code(None) is None


def test_pending_referrals_expire_and_stay_bounded():
    now = [0.0]
    pending = PendingReferrals(max_entries=2, ttl_seconds=10, clock=lambda: now[0])
    pending.remember(1, "AAAA1")
    pending.remember(2, "BBBB2")
    pending.remember(3, "CCCC3")  # the oldest (1) is dropped
    assert len(pending) == 2 and pending.get(1) is None and pending.get(3) == "CCCC3"
    now[0] = 11
    assert pending.get(2) is None  # expired


@pytest.mark.asyncio
async def test_invite_link_is_remembered_and_sent_when_the_phone_is_shared(settings):
    pending = PendingReferrals()
    start = make_message(user_id=42)
    await handlers.on_start(start, CommandObject(prefix="/", command="start", args="ref_ab12cd3"), settings, pending)
    # The invite isn't a Mini App page: the Open button goes to the Mini App home.
    assert buttons(start.answer.call_args_list[0])[0].web_app.url == "https://app.test/tg"

    api = AsyncMock()
    api.link.return_value = LinkResult("CreatedAccount", 9)
    contact = make_message(user_id=42, contact={"user_id": 42, "phone_number": "+251911222333"})
    await handlers.on_contact(contact, api, settings, None, pending)
    api.link.assert_awaited_once_with(42, "+251911222333", "Abebe", "Kebede", "abebe_k", "en", referral_code="AB12CD3")
    assert pending.get(42) is None  # used once, then forgotten


@pytest.mark.asyncio
async def test_failed_link_keeps_the_invite_for_a_retry(settings):
    pending = PendingReferrals()
    pending.remember(7, "AB12CD3")
    api = AsyncMock()
    api.link.return_value = LinkResult("error")
    await handlers.on_contact(make_message(user_id=7, contact={"user_id": 7, "phone_number": "0911999888"}), api, settings, None, pending)
    assert pending.get(7) == "AB12CD3"


# --- Tutorial video ------------------------------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_start_offers_the_tutorial_video_under_open(settings):
    msg = make_message()
    await handlers.on_start(msg, CommandObject(prefix="/", command="start", args=None), settings)
    open_btn, tutorial_btn = buttons(msg.answer.call_args_list[0])
    assert open_btn.web_app.url == "https://app.test/tg"
    assert tutorial_btn.url == settings.golow_tutorial_youtube_url
    assert tutorial_btn.text == TEXTS["am"]["tutorial_button"]


@pytest.mark.asyncio
async def test_referral_start_keeps_attribution_and_shows_the_tutorial(settings):
    pending = PendingReferrals()
    msg = make_message()
    await handlers.on_start(msg, CommandObject(prefix="/", command="start", args="ref_ab12cd3"), settings, pending)
    open_btn, tutorial_btn = buttons(msg.answer.call_args_list[0])
    assert open_btn.web_app.url == "https://app.test/tg"  # a referral code is not a Mini App page
    assert tutorial_btn.url == settings.golow_tutorial_youtube_url
    assert pending.get(msg.from_user.id) == referral_code("ref_ab12cd3")  # attribution kept for the phone-share step


@pytest.mark.asyncio
async def test_tutorial_command_sends_the_video_link(settings):
    msg = make_message()
    await handlers.on_tutorial(msg, settings)
    (call,) = msg.answer.call_args_list
    assert call.args[0] == TEXTS["am"]["tutorial"]
    assert buttons(call)[0].url == settings.golow_tutorial_youtube_url


@pytest.mark.asyncio
async def test_no_tutorial_configured_hides_the_button(settings):
    settings.golow_tutorial_youtube_url = ""
    msg = make_message()
    await handlers.on_start(msg, CommandObject(prefix="/", command="start", args=None), settings)
    assert len(buttons(msg.answer.call_args_list[0])) == 1
    msg2 = make_message()
    await handlers.on_tutorial(msg2, settings)
    assert msg2.answer.call_args_list[0].args[0] == TEXTS["am"]["help"]
