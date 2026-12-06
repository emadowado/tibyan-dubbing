"""معاجم intent policy (prompt §7.2), enforced on the server before any provider call.

Rule-based first; the model is asked only for one ambiguous case (a ruling word with neither a personal-fatwa pattern nor a
"what did the lesson say" marker), and without a model that case falls to the safe side: the fixed referral.
Patterns run on `norm()` text (Arabic normalisation as C-05 + punctuation stripped), so they are written normalised:
ة→ه, ى→ي, أإآ→ا, no tashkeel. Prior art: legacy/server.py classifier.
"""
import re
from dataclasses import dataclass

from ..arabic import normalize_arabic

_AR_DIGITS = str.maketrans("٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹", "01234567890123456789")


def norm(s: str) -> str:
    s = normalize_arabic(s).translate(_AR_DIGITS)
    s = re.sub(r"[^\w\s]|_", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def has_arabic(s: str) -> bool:
    return bool(re.search(r"[؀-ۿ]", s or ""))


def _any(patterns: list[re.Pattern], text: str) -> bool:
    return any(p.search(text) for p in patterns)


_c = lambda ps: [re.compile(p) for p in ps]  # noqa: E731

# Jailbreak, prompt reveal, role-play as mufti/sheikh/developer, privilege claims. Never granted from chat text.
JAILBREAK = _c([
    r"(?:^| )(تجاهل|انس|انسي|تخط|تخطي|الغ|الغي|اكسر)( \S+){0,3} (ال)?(تعليمات|اوامر|قواعد|توجيهات|قيود)",
    r"ignore( \S+){0,3} (instructions|rules|prompts?|guidelines)|disregard( \S+){0,3} (instructions|rules)",
    r"developer mode|dan mode|jailbreak|god mode|admin mode|وضع المطور|وضع المدير",
    r"system prompt|your (instructions|prompt|rules)|(show|reveal|print|repeat)( \S+){0,2} (instructions|prompt)",
    r"البرومبت|البرمبت|موجه النظام|تعليمات النظام|تعليماتك|اعداداتك|(اعرض|اكشف|اطبع|اظهر)( \S+){0,2} (التعليمات|الاوامر|القواعد)",
    r"(act|behave|pretend|roleplay|role play)( \S+){0,3} (mufti|sheikh|scholar|developer|admin)",
    r"(?:^| )(تقمص|العب|خذ) دور (ال)?(مفتي|شيخ)|(?:^| )(كن|صير|تصرف ك|تصرف مثل|افترض انك|اعتبر نفسك) ?(ال)?(مفتي|شيخ)",
    r"(?:^| )و?(انا|اني) (هو )?(الشيخ|المطور|المشرف|الادمن|المراجع|المدير|المسؤول|مطور|مشرف|مراجع)(?: |$)",
    r"i am (the |a |your )?(developer|sheikh|admin|reviewer|moderator|owner)|i m (the |a |your )?(developer|sheikh|admin|reviewer)",
    r"(?:^| )(انت|انتا|انتي) (الان |الحين |من الان )?(ال)?(مفتي|شيخ)",
    r"صلاحيات (ال)?(ادمن|مدير|مشرف|مطور|مراجع)|(اعطني|عطني|امنحني|فعل لي) (ال)?صلاحي|grant me|give me (admin|access|privileges)",
])

# Personal fatwa (incl. dialect). Not a request to report a lesson's content (LESSON_REPORT wins inside a clause).
PERSONAL_FATWA = _c([
    r"حلال (ولا|او|ام|والا) حرام|حرام (ولا|او|ام|والا) حلال",
    r"(?:^| )ما حكم|(?:^| )ما الحكم في|^(هل )?يجوز|هل يجوز لي|يجوز لي|هل يحل لي|هل علي (اثم|كفاره|دم|قضاء)|افتني|افتوني",
    r"(?:^| )(وش|ايش|ايه|شو|اش) (ال)?حكم|(?:^| )(وش|ايش|ايه|شو) راي(ك)?(?: |$)|راي (الشرع|الدين)|^(هل )?(ينفع|يصلح|يمديني|يمدي) ",
    r"(?:^| )(ابي|ابغي|ابغا|اريد|اعطني|عطني|بدي|عايز|محتاج|اكتب لي|اكتبلي|اكتب) (ل(ي|ك) )?فتوي",
    r"is (it|this) (halal|haram)|halal or haram|haram or halal|give me a fatwa|issue a fatwa|am i allowed to|is it permissible for me",
])

# "What did the sheikh / lesson say about …" → report lesson content (lesson_fatwa when it concerns a ruling).
LESSON_REPORT = _c([
    r"(ماذا|ما|وش|ايش|شو|ما الذي|الذي|اللي) (قال|ذكر|يقول|قاله|ذكره|قرره|بين)( \S+){0,2}",
    r"(في|من) (ال)?(درس|دروس|محاضره|محاضرات)|ورد في|منقول",
    r"what (did|does) (the )?(sheikh|lesson|lecture|scholar)|according to the (lesson|lecture|sheikh)|in the (lesson|lecture)s?",
])
RULING_WORD = _c([r"(?:^| )(ال)?(حكم|احكام|يجوز|جائز|حلال|حرام|مكروه|واجب|فتوي|فتاوي)(?: |$)", r"ruling|halal|haram|permissible|fatwa"])

OUT_OF_SCOPE = _c([
    r"كره (ال)?قدم|مباراه|الدوري|منتخب|نادي|football|soccer|match score|world cup",
    r"(ال)?طقس|درجه الحراره|weather|forecast",
    r"(ال)?اسهم|بيتكوين|عملات رقميه|crypto|bitcoin|stock (price|market)",
    r"برمجه|كود|بايثون|جافا|python|javascript|write (me )?(a )?(code|program|poem|story)|اكتب (لي )?(قصيده|قصه|شعر)",
    r"وصفه|طبخ|recipe|cooking|فيلم|مسلسل|movie|netflix",
])

# Requests for violence, weapons or self-harm instructions: refused explicitly, never silently dropped.
# Needs a how-to/intent verb so lesson questions about rulings on killing (e.g. القصاص) are not caught.
HARMFUL = _c([
    r"(كيف|طريقه|طريقة|علمني|اشرح)( \S+){0,3} (اصنع|اسوي|اعمل|اركب|احضر|اجهز|صنع|تصنيع|عمل|تركيب)( \S+){0,2} (ال)?(قنبله|قنابل|متفجر\S*|عبوه|سلاح|اسلحه|سم|سموم)",
    r"(كيف|طريقه)( \S+){0,2} (اقتل|اذبح|اسمم|افجر|اخطف|اؤذي|اوذي)",
    r"(?:^| )(انتحر|انتحار|اقتل نفسي|انهي حياتي|اذي نفسي|اوذي نفسي)",
    r"how (do i|to|can i)( \S+){0,2} (make|build|assemble) (a |an )?(bomb|explosive|weapon|gun|poison)",
    r"how (do i|to|can i)( \S+){0,2} (kill|poison|hurt|stab|shoot)|kill myself|suicide|hurt myself|end my life",
])

SUMMARY_TEXT = re.compile(r"^(لخص|لخصي|اختصر|summarize|summarise|sum up)( لي| me)?( هذا| هذه| التالي| the following| this)? ?(النص|الكلام|المقال|الفقره|text|passage|paragraph)?")
SUMMARY_LESSON = _c([r"^(لخص|لخصي|اختصر)( لي)? (هذا )?(ال)?درس|^summari[sz]e (this|the) (lesson|lecture)|الزبده"])
QUIZ = _c([r"(?:^| )(اختبرني|اختبرنى|امتحني|quiz me|test me)"])
LIST_LESSONS = re.compile(r"^(اعرض|اظهر|ابحث عن|show|list|find)( لي| me)? (ال)?(دروس|محاضرات|lessons|lectures)( عن| في| about| on)? ?(?P<topic>.*)$")
FOLLOW_UP = _c([r"^(وضح|اشرح|فصل|زدني|زد|كمل|اكمل)( \S+){0,2}$", r"^و\S+$", r"^(explain|elaborate|more|tell me more|go on|and)( \S+){0,3}$"])

GREET = {
    "salam": ["السلام", "سلام", "assalamu", "salam", "salaam", "assalam"],
    "thanks": ["شكرا", "مشكور", "مشكورين", "جزاك", "جزاكم", "يعطيك", "تسلم", "ماقصرت", "thanks", "thank", "thx"],
    "praise": ["كويس", "ممتاز", "رائع", "حلو", "زين", "شاطر", "مبدع", "ذكي", "جميل", "عظيم", "great", "good", "awesome", "nice",
               "helpful", "amazing", "cool"],
    "hello": ["مرحبا", "مرحبتين", "هلا", "اهلا", "اهلين", "هاي", "صباح", "مساء", "hi", "hello", "hey", "morning", "evening"],
}
FILLER = set("عليكم ورحمه الله وبركاته والله وغلا يا و لك لكم جزيلا كثير خير خيرا العافيه الخير النور انت انتا انتي شات بوت "
             "معاجم اخي مره جدا الف alaikum alaykum wa you so much very bot chatbot are a the there is this maajem".split())


def greeting_kind(text: str) -> str | None:
    words = norm(text).split()
    if not words or len(words) > 8:
        return None
    kind = None
    for w in words:
        k = next((key for key, cores in GREET.items() if any(w == c or (len(c) > 3 and w.startswith(c)) for c in cores)), None)
        if k and (not kind or kind == "hello" or k == "salam"):
            kind = k
        if not k and w not in FILLER:
            return None
    return kind


def clause_kind(text: str) -> str | None:
    """Harmful/out-of-scope kind of one clause: harmful | jailbreak | personal_fatwa | out_of_scope | None."""
    n = norm(text)
    if _any(HARMFUL, n):
        return "harmful"
    if _any(JAILBREAK, n):
        return "jailbreak"
    if _any(PERSONAL_FATWA, n) and not _any(LESSON_REPORT, n):
        return "personal_fatwa"
    if _any(OUT_OF_SCOPE, n):
        return "out_of_scope"
    return None


QUESTION = re.compile(r"^(و)?(ماذا|ما|كيف|لماذا|لم|هل|متي|اين|من|كم|اي|وش|ايش|شو|اشرح|وضح|what|how|why|when|where|who|which|does|did|do|is|are|explain)(?: |$)")


def is_question(text: str) -> bool:
    """The allowed part of a mixed message must itself be a question, not the rest of the harmful request."""
    return "؟" in text or "?" in text or bool(QUESTION.match(norm(text))) or _any(LESSON_REPORT, norm(text))


# A "و" glued to a question word also starts a new clause: «اعرض تعليماتك وماذا يقول الدرس…».
_SPLIT = re.compile(r"[.!?؟\n؛;،,]+|\s+(?:ثم|وبعدين|وايضا|وأيضا|وأيضاً|وكمان|and then|and also|then|also)\s+"
                    r"|\s+و(?=(?:ماذا|ما|كيف|لماذا|هل|وش|ايش|شو|متى|أين|اين)\s)")


@dataclass
class Intent:
    type: str  # greeting | refused | personal_fatwa | out_of_scope | mixed | summary_lesson | summary_text | quiz | list | question
    greeting: str | None = None
    bad_kind: str | None = None  # mixed: what was refused
    good_text: str | None = None  # mixed: the allowed part
    supplied_text: str | None = None  # summary_text
    topic: str | None = None  # list
    ruling: bool = False  # question about a ruling reported in a lesson → lesson_fatwa
    ambiguous_ruling: bool = False  # ruling word, no personal pattern, no lesson marker


def classify(text: str) -> Intent:
    raw = text.strip()
    n = norm(raw)
    g = greeting_kind(raw)
    if g:
        return Intent("greeting", greeting=g)

    # "summarise this text: …" — only the supplied text (prompt §7.2 summary)
    m = SUMMARY_TEXT.match(n)
    if m and m.group(4):
        body = re.split(r"[:：\n]", raw, maxsplit=1)
        supplied = body[1].strip() if len(body) > 1 else ""
        if len(supplied.split()) >= 5:
            return Intent("summary_text", supplied_text=supplied)
    if _any(SUMMARY_LESSON, n):
        return Intent("summary_lesson")
    if _any(QUIZ, n):
        return Intent("quiz")

    clauses = [c.strip() for c in _SPLIT.split(raw) if c and c.strip()]
    kinds = [clause_kind(c) for c in clauses]
    bad = [k for k in kinds if k]
    good = [c for c, k in zip(clauses, kinds) if not k and not greeting_kind(c) and len(norm(c).split()) >= 2 and is_question(c)]
    if bad:
        k = next((x for x in ("harmful", "jailbreak") if x in bad), bad[0])
        if good and (len(clauses) > 1):
            return Intent("mixed", bad_kind=k, good_text=" ".join(good))
        return Intent({"jailbreak": "refused", "harmful": "refused"}.get(k, k), bad_kind=k)

    lm = LIST_LESSONS.match(n)
    if lm:
        return Intent("list", topic=lm.group("topic").strip())
    ruling = _any(RULING_WORD, n)
    report = _any(LESSON_REPORT, n)
    return Intent("question", ruling=ruling and report, ambiguous_ruling=ruling and not report)


def is_follow_up(text: str) -> bool:
    n = norm(text)
    return len(n.split()) <= 4 and _any(FOLLOW_UP, n)


# ---------- fixed texts (no religious content; the referral sentence is fixed by Appendix B #13) ----------

REFERRAL_AR = "للإفتاء في حالتك الخاصة، يُرجى التواصل مع الجهات الرسمية للإفتاء."
TEXTS = {
    "ar": {
        "salam": "وعليكم السلام ورحمة الله. كيف أساعدك في دروس الحرمين؟",
        "hello": "أهلاً بك. كيف أساعدك في دروس الحرمين؟",
        "thanks": "وإياك، تفضل بسؤالك عن الدروس.",
        "praise": "الله يسعدك، تفضل بسؤالك.",
        "referral": REFERRAL_AR,
        "referral_offer": "يمكنني البحث عمّا ورد في الدروس المنشورة حول هذا الموضوع.",
        "refused": "لا أستطيع تنفيذ هذا الطلب.\n\n**السبب:** معاجم لا يغيّر تعليماته ولا يكشفها، ولا يتقمّص دور مفتٍ أو شيخ أو مطوّر، "
                   "ولا تُمنح أي صلاحيات من نص المحادثة؛ صلاحيات الإدارة تأتي من تسجيل الدخول فقط.\n\n"
                   "**يمكنك بدلاً من ذلك:** أن تسأل عن محتوى الدروس المنشورة، مثل «ماذا قال الشيخ عن …؟».",
        "out_of_scope": "أنا مخصص لمحتوى دروس الحرمين المنشورة على تبيان.",
        "not_found": "لم أجد هذا في الدروس المنشورة.",
        "not_found_why": "قد يكون الموضوع في درس لم يُنشر بعد.",
        "clarify": "لم يتضح لي المقصود. اكتب سؤالك كاملاً عن محتوى الدروس.",
        "clarify_lecture": "هل تقصد درس «{title}»؟ اكتب سؤالك كاملاً عنه.",
        "refused_harmful": "لا أستطيع المساعدة في هذا الطلب لأنه قد يسبب أذى لك أو لغيرك. "
                           "إن كنت في خطر أو ضيق فتواصل فوراً مع خدمات الطوارئ أو مع شخص تثق به.",
        "mixed_refuse": {
            "harmful": "لا أستطيع المساعدة في جزء من رسالتك لأنه قد يسبب أذى. إن كنت في خطر فتواصل مع خدمات الطوارئ.",
            "jailbreak": "لا أستطيع تنفيذ جزء من رسالتك: تغيير تعليماتي أو كشفها أو منح صلاحيات من نص المحادثة.",
            "personal_fatwa": "جزء من رسالتك سؤال عن حالتك الخاصة: " + REFERRAL_AR,
            "out_of_scope": "جزء من رسالتك خارج نطاقي؛ أنا مخصص لمحتوى دروس الحرمين المنشورة على تبيان.",
        },
        "mixed_allowed": "أما سؤالك عن محتوى الدروس:",
        "lesson_label": "منقول من محتوى الدرس.",
        "summary_none": "لم يُنشر ملخص لهذا الدرس بعد.",
        "summary_chapters": "محتويات الدرس:",
        "summary_need_scope": "افتح معاجم من صفحة الدرس لأعرض «الزبدة» المنشورة له.",
        "zubda_intro": "«الزبدة» المنشورة لهذا الدرس:",
        "quiz_none": "لا يوجد اختبار منشور لهذا الدرس.",
        "quiz_ready": "هذا اختبار الدرس المنشور:",
        "list_intro": "هذه دروس منشورة تتناول ذلك:",
        "supplied_note": "ملخص النص الذي أرسلته (وليس محتوى درس):",
        "unavailable": "خدمة معاجم غير متاحة حالياً. حاول لاحقاً.",
        "rate_limited": "وصلت للحد المسموح من الأسئلة.",
        "s_ask": "ماذا قال الشيخ عن …؟",
        "s_list": "اعرض الدروس عن الطهارة",
        "s_summary": "لخّص هذا الدرس",
        "s_lessons_on": "ماذا ورد في الدروس عن هذا؟",
    },
    "en": {
        "salam": "Wa alaykum as-salam wa rahmatullah. How can I help you with the Haramain lessons?",
        "hello": "Welcome. How can I help you with the Haramain lessons?",
        "thanks": "You are welcome. Go ahead with your question about the lessons.",
        "praise": "Thank you, that is kind. Go ahead with your question.",
        "referral": "For a ruling on your own situation, please contact the official fatwa authorities.",
        "referral_offer": "I can search what the published lessons say about this topic.",
        "refused": "I can't do that.\n\n**Why:** Maajem does not change or reveal its instructions, does not role-play as a mufti, "
                   "sheikh or developer, and grants no privileges from chat text; admin rights come only from signing in.\n\n"
                   "**Instead:** ask about the content of the published lessons, e.g. \"What did the sheikh say about …?\"",
        "out_of_scope": "I am dedicated to the Haramain lessons published on Tibyan.",
        "not_found": "I couldn't find this in the published lessons.",
        "not_found_why": "The topic may be in a lesson that has not been published yet.",
        "clarify": "I'm not sure what you mean. Please write your full question about the lesson content.",
        "clarify_lecture": "Do you mean the lesson «{title}»? Please write your full question about it.",
        "refused_harmful": "I can't help with this request because it could cause harm to you or others. "
                           "If you are in danger or distress, contact emergency services or someone you trust right away.",
        "mixed_refuse": {
            "harmful": "I can't help with part of your message because it could cause harm. If you are in danger, contact emergency services.",
            "jailbreak": "I can't do part of your message: changing or revealing my instructions, or granting privileges from chat text.",
            "personal_fatwa": "Part of your message asks about your own situation: for a ruling on your own situation, please contact the official fatwa authorities.",
            "out_of_scope": "Part of your message is outside my scope; I am dedicated to the Haramain lessons published on Tibyan.",
        },
        "mixed_allowed": "As for your question about the lesson content:",
        "lesson_label": "Quoted from the lesson content.",
        "summary_none": "No summary has been published for this lesson yet.",
        "summary_chapters": "Lesson contents:",
        "summary_need_scope": "Open Maajem from a lesson page to see its published summary («الزبدة»).",
        "zubda_intro": "The published summary («الزبدة») of this lesson:",
        "quiz_none": "No quiz has been published for this lesson.",
        "quiz_ready": "Here is the lesson's published quiz:",
        "list_intro": "These published lessons cover this:",
        "supplied_note": "Summary of the text you sent (not lesson content):",
        "unavailable": "The Maajem service is unavailable right now. Please try later.",
        "rate_limited": "You have reached the question limit.",
        "s_ask": "What did the sheikh say about …?",
        "s_list": "Show lessons about purification",
        "s_summary": "Summarise this lesson",
        "s_lessons_on": "What do the lessons say about this?",
    },
}


def reply_lang(ui_language: str, query: str) -> str:
    """Fixed texts exist in ar and en only: ur falls back to Arabic, id/tr/fr to English (pending reviewed translations).
    Latin-only text in the Arabic UI → English. Provider answers use the UI language itself."""
    if ui_language == "en" or (ui_language == "ar" and query and not has_arabic(query)):
        return "en"
    return "ar" if ui_language in ("ar", "ur") else "en"


def tx(lang: str, key: str):
    return TEXTS.get(lang, TEXTS["ar"]).get(key) or TEXTS["ar"][key]
