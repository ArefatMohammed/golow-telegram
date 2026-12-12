"""Settings from environment variables (or a local .env). Secrets are SecretStr so they never end up in logs.

ENVIRONMENT=dev|prod picks every GOLOW address at once (API, Mini App, bot, website, studio host). Any of them can
still be set explicitly; an explicit value always wins over the preset.
"""

import logging
import re
from functools import lru_cache
from typing import Literal

from pydantic import SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

log = logging.getLogger(__name__)

Environment = Literal["dev", "prod"]

#: Addresses per environment (see the table in the README).
PRESETS: dict[str, dict[str, str | int]] = {
    "dev": {
        "golow_api_url": "https://api-dev.golow.et/api/v1",
        "public_api_url": "https://api-dev.golow.et",
        "miniapp_url": "https://dev.golow.et/tg",
        "website_url": "https://dev.golow.et",
        "bot_username": "GolowBidDevBot",
        "studio_host": "live-dev.golow.et",
        "studio_scene_key_days": 30,
    },
    "prod": {
        "golow_api_url": "https://api.golow.et/api/v1",
        "public_api_url": "https://api.golow.et",
        "miniapp_url": "https://golow.et/tg",
        "website_url": "https://golow.et",
        "bot_username": "GolowBidBot",
        "studio_host": "live.golow.et",
        # Shorter on production: a leaked OBS link stops working within a week.
        "studio_scene_key_days": 7,
    },
}


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    #: dev or prod: sets the defaults below.
    environment: Environment = "dev"
    #: Bot token from @BotFather (@GolowBidDevBot for dev, @GolowBidBot for production).
    bot_token: SecretStr
    #: Shared with the backend (Telegram__InternalKey): the bot sends it to /internal/telegram/*, and the backend
    #: sends it to this service's /internal/notify.
    internal_key: SecretStr

    # Preset per environment unless set explicitly.
    #: GOLOW backend API, including /api/v1, as this service reaches it (may be an internal Docker address such as
    #: http://wagago-prod-backend:8080/api/v1).
    golow_api_url: str = ""
    #: The same API as browsers reach it (no /api/v1): the studio pages connect to its live-events hub.
    public_api_url: str = ""
    #: The Mini App the "Open GOLOW" buttons launch.
    miniapp_url: str = ""
    #: The public website (shown on stream).
    website_url: str = ""
    #: The bot's @username without @, for t.me deep links (the studio's QR code).
    bot_username: str = ""

    #: YouTube video showing new users how GOLOW works ("Watch tutorial" button). Empty hides the button.
    golow_tutorial_youtube_url: str = "https://youtu.be/ay50HplC3Uc"

    #: Public HTTPS URL of /telegram/webhook. Unset: long polling (local development).
    webhook_url: str | None = None
    #: Telegram echoes this in X-Telegram-Bot-Api-Secret-Token on every webhook call.
    webhook_secret: SecretStr | None = None
    #: Set the bot's commands and menu button on start-up.
    setup_bot_profile: bool = True
    #: Without WEBHOOK_URL, receive updates by long polling inside the web app (so /internal/notify keeps working).
    polling: bool = True

    # --- GOLOW Live Studio -------------------------------------------------------------------------------------
    #: Signs studio sessions and OBS scene links. Unset: the studio is off. Rotating it signs everyone out and
    #: invalidates every scene link. Use a different value per environment.
    studio_secret: SecretStr | None = None
    #: Requests with this Host are served the studio at / (and nothing else of this service). Preset per environment.
    studio_host: str = ""
    #: How long an admin stays signed in to the control panel.
    studio_session_hours: int = 12
    #: How long an OBS scene link (overlay/board/reveal with ?key=) keeps working, in days. Preset: 30 on dev,
    #: 7 on prod (0 = use the preset).
    studio_scene_key_days: int = 0
    #: Send the session cookie over HTTPS only. Turn off only for local development over http.
    studio_cookie_secure: bool = True

    # --- AI live host (an OBS scene that talks about the on-air auction) ---------------------------------------
    #: Who writes the host's lines: claude, addis (Addis AI's Amharic LLM, no Claude needed) or templates (free,
    #: offline). Empty: Claude when ANTHROPIC_API_KEY is set, else Addis AI when ADDIS_API_KEY is set, else templates.
    #: Whatever is chosen, a failed call falls back to the other AI (if it has a key), then to the templates.
    host_brain: Literal["", "claude", "addis", "templates"] = ""
    anthropic_api_key: SecretStr | None = None
    host_claude_model: str = "claude-opus-5-5"
    host_claude_effort: Literal["low", "medium", "high"] = "low"
    #: The character on stream at start (selam, abel, hana, meron or golo; the panel switches live) and the language:
    #: am, en or mix (alternates; replies follow the viewer's language). HOST_NAME renames that character.
    host_character: str = "selam"
    host_name: str = ""
    host_language: Literal["am", "en", "mix"] = "am"
    #: Voice per language: addis (Addis AI, Amharic), azure (Azure Speech) or browser (the PC's own voice, which OBS
    #: can't capture from the source). Empty: the first provider with a key, else browser.
    host_tts_amharic: Literal["", "addis", "azure", "browser"] = ""
    host_tts_english: Literal["", "azure", "browser"] = ""
    #: One Addis AI key (platform.addisassistant.com) powers both the Amharic voice and, without Claude, the lines.
    addis_api_key: SecretStr | None = None
    #: Voice ids override every character's own voice when set (e.g. am-hamen); empty: each character's voice.
    addis_voice_id: str = ""
    addis_api_url: str = "https://api.addisassistant.com"
    addis_temperature: float = 0.8
    azure_speech_key: SecretStr | None = None
    azure_speech_region: str = "eastus"
    azure_voice_am: str = ""
    azure_voice_en: str = ""
    #: Paid calls (lines and voice, each) allowed per admin per minute, so a leaked scene link can't run up a bill.
    host_calls_per_minute: int = 30

    @field_validator("environment", mode="before")
    @classmethod
    def _env_alias(cls, v: str) -> str:
        v = str(v or "dev").strip().lower()
        return {"development": "dev", "production": "prod"}.get(v, v)

    @field_validator("golow_tutorial_youtube_url")
    @classmethod
    def _tutorial_is_youtube(cls, v: str) -> str:
        """Only an https YouTube link: the button is shown to every user, so a typo must not send them elsewhere."""
        v = (v or "").strip()
        if v and not re.match(r"^https://(www\.|m\.)?(youtube\.com|youtu\.be)/\S+$", v):
            raise ValueError("GOLOW_TUTORIAL_YOUTUBE_URL must be an https://youtube.com/… or https://youtu.be/… link")
        return v

    @field_validator("internal_key")
    @classmethod
    def _key_long_enough(cls, v: SecretStr) -> SecretStr:
        if len(v.get_secret_value()) < 32:
            raise ValueError("INTERNAL_KEY must be at least 32 characters (same value as the backend's Telegram__InternalKey)")
        return v

    @field_validator("studio_secret")
    @classmethod
    def _studio_secret_long_enough(cls, v: SecretStr | None) -> SecretStr | None:
        if v is not None and not v.get_secret_value():
            return None
        if v is not None and len(v.get_secret_value()) < 32:
            raise ValueError("STUDIO_SECRET must be at least 32 characters")
        return v

    @field_validator("anthropic_api_key", "addis_api_key", "azure_speech_key")
    @classmethod
    def _empty_key_is_none(cls, v: SecretStr | None) -> SecretStr | None:
        return v if v is not None and v.get_secret_value().strip() else None

    @model_validator(mode="after")
    def _host_voices(self) -> "Settings":
        """Pick each voice provider (first one with a key) and refuse to start when a chosen one has no key."""
        if not self.host_tts_amharic:
            self.host_tts_amharic = "addis" if self.addis_api_key else "azure" if self.azure_speech_key else "browser"
        if not self.host_tts_english:
            self.host_tts_english = "azure" if self.azure_speech_key else "browser"
        if self.host_tts_amharic == "addis" and not self.addis_api_key:
            raise ValueError("HOST_TTS_AMHARIC=addis needs ADDIS_API_KEY")
        if "azure" in (self.host_tts_amharic, self.host_tts_english) and not self.azure_speech_key:
            raise ValueError("HOST_TTS_*=azure needs AZURE_SPEECH_KEY")
        if self.host_calls_per_minute < 1:
            raise ValueError("HOST_CALLS_PER_MINUTE must be at least 1")
        if self.host_brain == "claude" and not self.anthropic_api_key:
            raise ValueError("HOST_BRAIN=claude needs ANTHROPIC_API_KEY")
        if self.host_brain == "addis" and not self.addis_api_key:
            raise ValueError("HOST_BRAIN=addis needs ADDIS_API_KEY")
        from .studio.characters import CHARACTERS  # noqa: PLC0415 - avoids an import cycle

        self.host_character = self.host_character.strip().lower() or "selam"
        if self.host_character not in CHARACTERS:
            raise ValueError(f"HOST_CHARACTER must be one of: {', '.join(CHARACTERS)}")
        if not 0 <= self.addis_temperature <= 2:
            raise ValueError("ADDIS_TEMPERATURE must be between 0 and 2")
        self.addis_api_url = self.addis_api_url.rstrip("/")
        self.host_name = self.host_name.strip()[:40]
        return self

    @model_validator(mode="after")
    def _apply_preset(self) -> "Settings":
        for name, value in PRESETS[self.environment].items():
            if not getattr(self, name):
                setattr(self, name, value)
        self.golow_api_url = self.golow_api_url.rstrip("/")
        self.public_api_url = self.public_api_url.rstrip("/")
        self.miniapp_url = self.miniapp_url.rstrip("/")
        self.website_url = self.website_url.rstrip("/")
        self.bot_username = self.bot_username.lstrip("@")
        self.studio_host = self.studio_host.strip().lower()
        if self.studio_scene_key_days < 1:
            raise ValueError("STUDIO_SCENE_KEY_DAYS must be at least 1")
        # The costly mistake is a production bot or studio showing dev data (or the reverse): refuse to start.
        other = "dev" if self.environment == "prod" else "prod"
        if self.golow_api_url == PRESETS[other]["golow_api_url"]:
            raise ValueError(f"ENVIRONMENT={self.environment} but GOLOW_API_URL is the {other} API ({self.golow_api_url})")
        if self.public_api_url == PRESETS[other]["public_api_url"]:
            raise ValueError(f"ENVIRONMENT={self.environment} but PUBLIC_API_URL is the {other} API ({self.public_api_url})")
        return self

    @property
    def golow_api_origin(self) -> str:
        """The public API origin browsers use, e.g. https://api-dev.golow.et (the SignalR hub lives there)."""
        return self.public_api_url


@lru_cache
def get_settings() -> Settings:
    return Settings()  # type: ignore[call-arg]
