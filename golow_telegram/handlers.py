"""Chat handlers: /start (with deep links), phone sharing → account link, /help, /tutorial (how-to video)."""

import logging

from aiogram import F, Router
from aiogram.filters import Command, CommandObject, CommandStart
from aiogram.types import Message, ReplyKeyboardRemove

from . import keyboards
from .api import GolowApi
from .config import Settings
from .referrals import PendingReferrals, referral_code
from .texts import TEXTS, lang_of

log = logging.getLogger(__name__)

_LINK_REPLY = {
    "LinkedExisting": "linked_existing",
    "CreatedAccount": "created_account",
    "AlreadyLinked": "already_linked",
    "conflict": "conflict",
    "invalid": "invalid_phone",
    "error": "error",
}


async def on_start(
    message: Message, command: CommandObject, settings: Settings, pending_referrals: PendingReferrals | None = None
) -> None:
    """Welcome + "Open GOLOW". A deep link (t.me/GolowBidBot?start=auction_11) opens the Mini App on that auction;
    a friend's invite (start=ref_CODE) is remembered until the phone is shared, so the friend gets the credit."""
    lang = lang_of(message.from_user.language_code if message.from_user else None)
    start = command.args
    code = referral_code(start)
    if code is not None:
        if pending_referrals is not None and message.from_user is not None:
            pending_referrals.remember(message.from_user.id, code)
        start = None  # not a Mini App page
    await message.answer(TEXTS[lang]["welcome"], reply_markup=keyboards.open_app(settings.miniapp_url, lang, start, settings.golow_tutorial_youtube_url))
    await message.answer(TEXTS[lang]["share_prompt"], reply_markup=keyboards.share_phone(lang))


async def on_help(message: Message, settings: Settings) -> None:
    lang = lang_of(message.from_user.language_code if message.from_user else None)
    await message.answer(TEXTS[lang]["help"], reply_markup=keyboards.open_app(settings.miniapp_url, lang, tutorial_url=settings.golow_tutorial_youtube_url))


async def on_tutorial(message: Message, settings: Settings) -> None:
    """/tutorial: the how-to-use video (falls back to the help text if no video is configured)."""
    lang = lang_of(message.from_user.language_code if message.from_user else None)
    if not settings.golow_tutorial_youtube_url:
        await on_help(message, settings)
        return
    await message.answer(TEXTS[lang]["tutorial"], reply_markup=keyboards.tutorial(settings.golow_tutorial_youtube_url, lang))


async def on_contact(
    message: Message, api: GolowApi, settings: Settings, welcome_feed=None, pending_referrals: PendingReferrals | None = None
) -> None:
    """Links the GOLOW account. Only the sender's own number is accepted: Telegram sets contact.user_id when the
    contact is the user's own (request_contact), so a forwarded or typed contact is refused."""
    user = message.from_user
    contact = message.contact
    lang = lang_of(user.language_code if user else None)
    if user is None or contact is None or contact.user_id is None or contact.user_id != user.id:
        log.warning("Rejected a contact that isn't the sender's own (from %s).", user.id if user else None)
        await message.answer(TEXTS[lang]["not_own_contact"], reply_markup=keyboards.share_phone(lang))
        return

    # The backend only uses the code when this creates a new account (an existing user can't be "referred").
    code = pending_referrals.get(user.id) if pending_referrals is not None else None
    result = await api.link(
        user.id, contact.phone_number, user.first_name, user.last_name, user.username, user.language_code, referral_code=code
    )
    if pending_referrals is not None and result.outcome in ("LinkedExisting", "CreatedAccount", "AlreadyLinked"):
        pending_referrals.forget(user.id)
    reply = TEXTS[lang][_LINK_REPLY[result.outcome]]
    if result.outcome == "CreatedAccount" and welcome_feed is not None:
        # A brand-new GOLOW account: welcome it on the live stream (first name + last initial only).
        from .studio.feed import display_name

        welcome_feed.push(result.user_id, display_name(user.first_name, user.last_name), "telegram")
    if result.outcome in ("LinkedExisting", "CreatedAccount", "AlreadyLinked"):
        await message.answer(reply, reply_markup=ReplyKeyboardRemove())
        await message.answer(TEXTS[lang]["help"], reply_markup=keyboards.open_app(settings.miniapp_url, lang, tutorial_url=settings.golow_tutorial_youtube_url))
    else:
        await message.answer(reply)


async def on_anything_else(message: Message, settings: Settings) -> None:
    lang = lang_of(message.from_user.language_code if message.from_user else None)
    await message.answer(TEXTS[lang]["help"], reply_markup=keyboards.open_app(settings.miniapp_url, lang, tutorial_url=settings.golow_tutorial_youtube_url))


def build_router() -> Router:
    """A fresh router per dispatcher (aiogram attaches a router to one dispatcher only). Order matters: the
    catch-all comes last."""
    router = Router(name="golow")
    router.message.register(on_start, CommandStart())
    router.message.register(on_help, Command("help"))
    router.message.register(on_tutorial, Command("tutorial"))
    router.message.register(on_contact, F.contact)
    router.message.register(on_anything_else)
    return router
