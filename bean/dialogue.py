"""Conservative handoff from an opt-in voice loop to a tool-free chat endpoint.

No file, desktop, model, microphone or dispatch imports belong in this module.
An accepted turn only permits a chat reply. It never authorizes an action.
"""
from __future__ import annotations

import unicodedata

_NAMES = {"english": "en", "tamil": "ta", "hindi": "hi", "malayalam": "ml",
          "telugu": "te", "kannada": "kn"}

# Match the whole utterance. Avoid open-ended slots for names, topics, quoted
# speech or follow-ups: those could smuggle a second request past the gate.
_CHAT = {
    "en": (
        "hi", "hey", "hello", "hi there", "hello there", "good morning",
        "good afternoon", "good evening", "good night", "nice to meet you",
        "how are you", "how are you today", "how are you feeling",
        "how are you feeling today", "how is your day", "how's your day",
        "how was your day", "how is it going", "how's it going",
        "hello, how are you", "hi, how are you", "hello how are you",
        "who are you", "what is your name", "what's your name",
        "what do you like", "what makes you happy", "what are your hobbies",
        "what are you thinking about", "what is your favorite color",
        "what's your favorite color", "what is your favourite colour",
        "what's your favourite colour", "do you like music", "do you like cats",
        "do you like dogs", "i like music", "i feel happy", "i feel sad",
        "i am happy", "i'm happy", "i am fine", "i'm fine", "i'm doing well",
        "i'm feeling tired", "i'm tired", "i am tired", "i had a good day",
        "thanks", "thank you", "thank you very much", "good job", "well done",
        "that was funny", "that's funny", "you're welcome", "nice to see you",
    ),
    "ta": (
        "வணக்கம்", "காலை வணக்கம்", "மாலை வணக்கம்", "இனிய இரவு",
        "எப்படி இருக்கிறாய்", "எப்படி இருக்கிறீர்கள்", "எப்படி இருக்கீங்க",
        "நீ எப்படி இருக்கிறாய்", "நீங்கள் எப்படி இருக்கிறீர்கள்",
        "நீ யார்", "நீங்கள் யார்", "உன் பெயர் என்ன", "உங்கள் பெயர் என்ன",
        "உனக்கு என்ன பிடிக்கும்", "உனக்கு இசை பிடிக்குமா",
        "எனக்கு இசை பிடிக்கும்", "நான் நலமாக இருக்கிறேன்", "நான் மகிழ்ச்சியாக இருக்கிறேன்",
        "நன்றி", "மிக்க நன்றி", "நன்றாக இருக்கிறது",
    ),
    "hi": (
        "नमस्ते", "नमस्कार", "सुप्रभात", "शुभ संध्या", "शुभ रात्रि",
        "कैसे हो", "कैसी हो", "कैसे हैं आप", "आप कैसे हैं", "आप कैसी हैं",
        "तुम कैसे हो", "तुम कैसी हो", "आपका दिन कैसा रहा",
        "आप कौन हैं", "तुम कौन हो", "आपका नाम क्या है", "तुम्हारा नाम क्या है",
        "आपको क्या पसंद है", "तुम्हें क्या पसंद है", "क्या आपको संगीत पसंद है",
        "मुझे संगीत पसंद है", "मैं ठीक हूँ", "मैं ठीक हूं", "मैं खुश हूँ",
        "धन्यवाद", "बहुत धन्यवाद", "शुक्रिया", "बहुत अच्छा",
    ),
    "ml": (
        "നമസ്കാരം", "സുപ്രഭാതം", "ശുഭരാത്രി", "സുഖമാണോ", "എന്തൊക്കെയുണ്ട്",
        "എങ്ങനെയുണ്ട്", "നിനക്ക് സുഖമാണോ", "നിങ്ങൾക്ക് സുഖമാണോ", "നീ ആരാണ്",
        "നിങ്ങൾ ആരാണ്", "നിന്റെ പേരെന്താണ്", "നിന്റെ പേര് എന്താണ്",
        "നിങ്ങളുടെ പേര് എന്താണ്", "നിനക്ക് എന്താണ് ഇഷ്ടം", "നിനക്ക് സംഗീതം ഇഷ്ടമാണോ",
        "എനിക്ക് സംഗീതം ഇഷ്ടമാണ്", "എനിക്ക് സുഖമാണ്", "എനിക്ക് സന്തോഷമാണ്",
        "നന്ദി", "വളരെ നന്ദി", "നന്നായിട്ടുണ്ട്",
    ),
    "te": (
        "నమస్కారం", "నమస్తే", "శుభోదయం", "శుభ రాత్రి", "ఎలా ఉన్నావు",
        "ఎలా ఉన్నారు", "నువ్వు ఎలా ఉన్నావు", "మీరు ఎలా ఉన్నారు", "బాగున్నావా",
        "నువ్వు ఎవరు", "మీరు ఎవరు", "నీ పేరు ఏమిటి", "నీ పేరేంటి", "మీ పేరు ఏమిటి",
        "నీకు ఏమి ఇష్టం", "నీకు సంగీతం ఇష్టమా", "నాకు సంగీతం ఇష్టం",
        "నేను బాగున్నాను", "నేను సంతోషంగా ఉన్నాను", "ధన్యవాదాలు", "చాలా బాగుంది",
    ),
    "kn": (
        "ನಮಸ್ಕಾರ", "ಶುಭೋದಯ", "ಶುಭ ರಾತ್ರಿ", "ಹೇಗಿದ್ದೀಯ", "ಹೇಗಿದ್ದೀಯಾ",
        "ಹೇಗಿದ್ದೀರಿ", "ನೀನು ಹೇಗಿದ್ದೀಯ", "ನೀವು ಹೇಗಿದ್ದೀರಿ", "ಚೆನ್ನಾಗಿದ್ದೀರಾ",
        "ನೀನು ಯಾರು", "ನೀವು ಯಾರು", "ನಿನ್ನ ಹೆಸರೇನು", "ನಿನ್ನ ಹೆಸರು ಏನು",
        "ನಿಮ್ಮ ಹೆಸರೇನು", "ನಿಮ್ಮ ಹೆಸರು ಏನು", "ನಿನಗೆ ಏನು ಇಷ್ಟ",
        "ನಿನಗೆ ಸಂಗೀತ ಇಷ್ಟವೇ", "ನನಗೆ ಸಂಗೀತ ಇಷ್ಟ", "ನಾನು ಚೆನ್ನಾಗಿದ್ದೇನೆ",
        "ನಾನು ಸಂತೋಷವಾಗಿದ್ದೇನೆ", "ಧನ್ಯವಾದಗಳು", "ತುಂಬಾ ಧನ್ಯವಾದಗಳು", "ಚೆನ್ನಾಗಿದೆ",
    ),
}
_PHRASES = {unicodedata.normalize("NFC", phrase): code
            for code, phrases in _CHAT.items() for phrase in phrases}


def classify_transcript(text: str, language: str = "auto") -> dict:
    """Accept a single unambiguous social turn. Preserve the transcript verbatim."""
    original = text if isinstance(text, str) else ""

    def hold(reason: str) -> dict:
        return {"review": True, "reason": reason, "text": original}

    if not original.strip():
        return hold("No words recognized. Try again.")
    if len(original) > 160 or any(unicodedata.category(c)[0] == "C"
                                  or c in "\u2028\u2029" for c in original):
        return hold("Review the complete transcript before sending.")
    code = str(language).strip().lower().replace("_", "-").split("-", 1)[0]
    code = _NAMES.get(code, code)
    if code != "auto" and code not in _CHAT:
        return hold("Choose a supported language and check the transcript.")
    phrase = unicodedata.normalize("NFC", original).lower().replace("’", "'")
    phrase = " ".join(phrase.split())
    if phrase[-1] in ".?!।":
        phrase = phrase[:-1].rstrip()
    matched = _PHRASES.get(phrase)
    if not matched:
        return hold("Hands-free chat paused. Check the words before sending a request.")
    if code not in ("auto", matched):
        return hold("The transcript and selected language differ. Check the words.")
    return {"review": False, "reason": "", "text": original}
