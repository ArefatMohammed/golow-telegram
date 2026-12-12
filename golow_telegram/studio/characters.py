"""The AI host's characters: who is on stream (look, name, personality and voice). The panel switches between them
live; HOST_CHARACTER picks the one on stream at start. Every character follows the same rules (host_texts.PERSONA);
only the personality line, the voice and the drawing differ. All of them are invented: none depicts a real person.

Voices: Addis AI voice ids (Addis Voices 2 catalog) and Azure neural voices. ADDIS_VOICE_ID / AZURE_VOICE_AM /
AZURE_VOICE_EN override every character's own voice when set.
"""

from dataclasses import dataclass


@dataclass(frozen=True)
class Character:
    id: str
    name: str
    #: How it is drawn in host.html: "photo" (the AI-generated portrait in img/host.webp) or a drawn avatar.
    look: str
    gender: str
    #: One line added to the shared persona prompt.
    style: str
    addis_voice: str
    azure_am: str
    azure_en: str
    #: Browser voice tuning for the fallback voice (the PC's own speech engine).
    pitch: float = 1.0
    rate: float = 1.0
    #: Accent colour of the caption and badge.
    accent: str = "#f5b81c"

    def public(self, name: str | None = None) -> dict:
        """What the browser may know (no voice ids are secret, but nothing else is needed)."""
        return {"id": self.id, "name": name or self.name, "look": self.look, "gender": self.gender,
                "pitch": self.pitch, "rate": self.rate, "accent": self.accent}


CHARACTERS: dict[str, Character] = {c.id: c for c in [
    Character("selam", "Selam", "photo", "female",
              "Warm, upbeat and welcoming, like a favourite TV presenter.",
              addis_voice="am-hamen", azure_am="am-ET-MekdesNeural", azure_en="en-US-JennyNeural", pitch=1.1, rate=1.03),
    Character("abel", "Abel", "abel", "male",
              "Energetic sports-commentator style: quick, punchy lines that build excitement.",
              addis_voice="am-tesfa", azure_am="am-ET-AmehaNeural", azure_en="en-US-GuyNeural", pitch=0.9, rate=1.08,
              accent="#38bdf8"),
    Character("hana", "Hana", "hana", "female",
              "Calm, friendly and clear, like a patient teacher who explains how things work.",
              addis_voice="am-nejat", azure_am="am-ET-MekdesNeural", azure_en="en-US-AriaNeural", pitch=1.05, rate=0.98,
              accent="#f472b6"),
    Character("golo", "GOLO", "golo", "robot",
              "GOLOW's playful robot mascot: cheerful, a little funny, says 'beep' at most once in a while.",
              addis_voice="am-roba", azure_am="am-ET-AmehaNeural", azure_en="en-US-AndrewNeural", pitch=1.3, rate=1.05,
              accent="#22c55e"),
]}


def character(cid: str | None, default: str = "selam") -> Character:
    return CHARACTERS.get((cid or "").strip().lower()) or CHARACTERS[default]
