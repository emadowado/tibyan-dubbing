"""«مثال» seed data (prompt §13). Every record is clearly an example: placeholder sheikhs «الشيخ (مثال) ١…»,
synthetic «مثال» media (web/public/examples, made by web/scripts/make-examples.sh) on the first two lectures and
none on the rest (poster state), generic educational wording only — no Quran, hadith or fatwa text.

    python -m app.seed           # seed an empty database
    python -m app.seed --reset   # delete all content first, then seed (staff accounts and sessions are kept)
"""
import sys
from datetime import datetime, timedelta, timezone

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from .arabic import normalize_arabic
from .models import (
    AttendanceRecord, Base, MetricCounter, Recommendation, Chapter, Clip, MaajemConversation, MaajemMessage, MaajemQuestionLog, ViewEvent, DubbingAudio, Language, LanguageTrack, Lecture, LectureTopic, MediaAsset, Place, ScheduleSlot, Sheikh,
    Quiz, QuizOption, QuizQuestion, Topic, TranscriptSegment, Zubda, ZubdaPoint,
)

LANGUAGES = [  # code, native, english, dir, usage
    ("ar", "العربية", "Arabic", "rtl", ["ui", "captions"]),
    ("en", "English", "English", "ltr", ["ui", "captions", "dubbing"]),
    ("ur", "اردو", "Urdu", "rtl", ["ui", "captions", "dubbing"]),
    ("id", "Bahasa Indonesia", "Indonesian", "ltr", ["ui", "captions"]),
    ("tr", "Türkçe", "Turkish", "ltr", ["ui", "captions"]),
    ("fr", "Français", "French", "ltr", ["ui", "captions"]),
]
TOPICS = [  # slug, ar, en
    ("aqeedah", "عقيدة", "Creed"), ("fiqh", "فقه", "Jurisprudence"), ("hadith", "حديث", "Hadith"),
    ("tafsir", "تفسير", "Tafsir"), ("seerah", "سيرة", "Seerah"), ("adab", "آداب", "Manners"),
]
EXAMPLE_SECONDS = 90  # length of the synthetic example media
EX = "/examples/example-lecture"
AR_DIGITS = "٠١٢٣٤٥٦٧٨٩"
ar_num = lambda n: str(n).translate(str.maketrans("0123456789", AR_DIGITS))  # noqa: E731

# Generic, content-free wording: demonstrates layout only.
SEGMENTS_AR = [
    "هذا نص توضيحي (مثال) يبيّن شكل النص المفرّغ للدرس.",
    "يظهر كل سطر مع وقته، ويمكن الضغط عليه للانتقال إلى ذلك الموضع.",
    "سيُستبدل هذا النص بالنص الحقيقي بعد مراجعته ونشره.",
    "هذه جملة توضيحية أخرى (مثال) لعرض تتابع الأسطر.",
]
SEGMENTS_EN = [
    "This is example caption text (Example) showing how subtitles appear.",
    "Each line has its own time and can be tapped to jump there.",
    "This text will be replaced by the real reviewed translation.",
    "Another illustrative line (Example) to show the sequence.",
]


KEEP = {"staff_user", "staff_session"}  # a reset must never lock the team out


def reset(db: Session) -> None:
    for table in reversed(Base.metadata.sorted_tables):
        if table.name not in KEEP:
            db.execute(delete(table))
    db.commit()


def seed(db: Session, now: datetime | None = None) -> None:
    now = (now or datetime.now(timezone.utc)).replace(minute=0, second=0, microsecond=0)

    for i, (code, native, english, d, usage) in enumerate(LANGUAGES):
        db.add(Language(code=code, native_name=native, english_name=english, direction=d, order=i, usage=usage))
    topics = [Topic(slug=s, name_ar=ar, name_translations={"en": en}, order=i) for i, (s, ar, en) in enumerate(TOPICS)]
    db.add_all(topics)

    sheikhs = [
        Sheikh(name_ar=f"الشيخ (مثال) {ar_num(i)}", name_translations={"en": f"Sheikh (Example) {i}"}, is_example=True)
        for i in range(1, 5)
    ]
    db.add_all(sheikhs)
    haram = Place(mosque="makkah", name="المسجد الحرام (مثال)", floor="الدور الأرضي (مثال)", nearest_gate="باب (مثال)",
                  directions_text="وصف توضيحي للموقع (مثال). سيُستبدل بالوصف الحقيقي.", is_example=True)
    nabawi = Place(mosque="madinah", name="المسجد النبوي (مثال)", floor="الدور الأرضي (مثال)", nearest_gate="باب (مثال)",
                   directions_text="وصف توضيحي للموقع (مثال). سيُستبدل بالوصف الحقيقي.", is_example=True)
    db.add_all([haram, nabawi])
    db.flush()

    # (topic index, sheikh index, place, days from now, status). Past = recorded lectures; future = timetable.
    plan = [
        (1, 0, haram, -1, "published"), (0, 1, nabawi, -2, "published"), (3, 2, haram, -3, "published"),
        (2, 3, nabawi, -5, "published"), (4, 0, haram, -8, "published"), (5, 1, nabawi, -12, "published"),
        (1, 2, haram, -15, "draft"),  # never visible to visitors
        (0, 0, haram, 1, "published"), (3, 1, nabawi, 2, "published"), (2, 2, haram, 4, "published"),
    ]
    lectures = []
    for n, (ti, si, place, days, status) in enumerate(plan, start=1):
        t = topics[ti]
        title = f"محاضرة في {t.name_ar} (مثال) {ar_num(n)}"
        sh = sheikhs[si]
        when = (now + timedelta(days=days)).replace(hour=17 if n % 2 else 13)
        lec = Lecture(
            slug=f"example-{n}", title_ar=title, title_translations={"en": f"Lecture on {t.name_translations['en']} (Example) {n}"},
            search_text=normalize_arabic(f"{title} {sh.name_ar} {t.name_ar}"), sheikh_id=sh.id, place_id=place.id,
            scheduled_at=when, duration_seconds=None if days > 0 else 2400 + n * 300, kind="recorded", status=status,
            description="وصف توضيحي للمحاضرة (مثال). لا يحتوي على مضمون حقيقي.", tags=["مثال"], is_example=True,
        )
        db.add(lec)
        db.flush()
        db.add(LectureTopic(lecture_id=lec.id, topic_id=t.id))
        db.add(ScheduleSlot(lecture_id=lec.id, starts_at=when, ends_at=when + timedelta(minutes=60)))
        lectures.append(lec)
    db.flush()

    # Example media: lecture 1 = video + audio + English dubbing, lecture 2 = audio only; the rest have none → poster state.
    # Each lecture has its own media rows; no media reference is shared with a fictional lecture of another sheikh.
    lectures[0].media = [
        MediaAsset(type="video", source="url", url=f"{EX}.mp4", duration_seconds=EXAMPLE_SECONDS, size_bytes=634_638),
        MediaAsset(type="audio", source="url", url=f"{EX}.m4a", duration_seconds=EXAMPLE_SECONDS, size_bytes=315_419),
        MediaAsset(type="poster", source="url", url="/examples/example-poster.jpg"),
    ]
    lectures[1].media = [MediaAsset(type="audio", source="url", url=f"{EX}.m4a", duration_seconds=EXAMPLE_SECONDS, size_bytes=315_419)]
    for lec in lectures[:2]:
        lec.duration_seconds = EXAMPLE_SECONDS
    db.add(DubbingAudio(lecture_id=lectures[0].id, language_code="en", url="/examples/example-dub-en.m4a", status="published"))

    # Language tracks + transcripts on the past published lectures.
    for k, lec in enumerate(lectures[:6]):
        db.add(LanguageTrack(lecture_id=lec.id, language_code="ar", arabic_transcript_status="published",
                             captions_status="published", is_example=True))
        segs = [("ar", SEGMENTS_AR)]
        if k < 3:  # English captions published
            db.add(LanguageTrack(lecture_id=lec.id, language_code="en", arabic_transcript_status="published",
                                 captions_status="published", translation_status="published",
                                 dubbing_status="published" if k == 0 else "not_available", is_example=True))
            segs.append(("en", SEGMENTS_EN))
        if k == 0:  # Urdu still in review → hidden from visitors
            db.add(LanguageTrack(lecture_id=lec.id, language_code="ur", arabic_transcript_status="published",
                                 captions_status="in_review", translation_status="in_review", is_example=True))
        # lectures with media: a 6s line across the whole example length; others: the 4 lines once
        n_segs = EXAMPLE_SECONDS // 6 if k < 2 else len(SEGMENTS_AR)
        for code, lines in segs:
            for j in range(n_segs):
                text = lines[j % len(lines)]
                db.add(TranscriptSegment(lecture_id=lec.id, language_code=code, start_ms=j * 6000, end_ms=j * 6000 + 5500,
                                         speaker_label="الشيخ" if code == "ar" else "Sheikh", text=text,
                                         search_text=normalize_arabic(text), status="published", is_example=True))
        step = 30_000 if k < 2 else 600_000
        for j in range(3):
            db.add(Chapter(lecture_id=lec.id, start_ms=j * step, title=f"فصل توضيحي (مثال) {ar_num(j + 1)}", order=j, is_example=True))

    first = lectures[0]
    z = Zubda(lecture_id=first.id, status="published", generated_at=now, is_example=True, key_terms=["مصطلح توضيحي (مثال)", "ملخص", "نص مفرّغ"])
    z.points = [ZubdaPoint(order=j, text=f"نقطة توضيحية (مثال) {ar_num(j + 1)}: تبيّن شكل ملخص الدرس.", start_ms=j * 6000)
                for j in range(3)]
    db.add(z)
    # One example quiz (generic comprehension of the example wording; no rulings, no Quran/hadith). Lecture 2+ have none.
    qz = Quiz(lecture_id=first.id, status="published", is_example=True)
    qs = [  # question, options (first is correct), source second
        ("ما الغرض من النص الوارد في هذا الدرس التوضيحي؟", ["بيان شكل النص المفرّغ للدرس", "عرض حكم شرعي", "الإعلان عن موعد جديد"], 0),
        ("ماذا يحدث عند الضغط على سطر في النص المفرّغ؟", ["ينتقل التشغيل إلى موضع السطر", "يُحذف السطر", "يُغلق الدرس"], 1),
        ("بماذا سيُستبدل هذا النص بعد المراجعة؟", ["بالنص الحقيقي المنشور", "بإعلان", "لا يُستبدل"], 2),
        ("كيف يُوصف هذا المحتوى في الدرس؟", ["توضيحي (مثال)", "نهائي ومعتمد", "غير متاح"], 3),
    ]
    qz.questions = [QuizQuestion(order=i, text=f"{q} (مثال)", source_start_ms=src * 6000,
                                 options=[QuizOption(order=k, text=o, is_correct=k == 0) for k, o in enumerate(opts)])
                    for i, (q, opts, src) in enumerate(qs)]
    db.add(qz)
    for j, lec in enumerate(lectures[:2]):
        db.add(Clip(lecture_id=lec.id, start_ms=30_000, end_ms=60_000, title=f"مقطع توضيحي (مثال) {ar_num(j + 1)}",
                    published=True, is_example=True))
    seed_analytics(db, lectures, topics, now)
    seed_dashboards(db, now)
    db.commit()


QUESTIONS = [  # (text, topic index, answered, times asked, language)
    ("ما معنى المصطلح التوضيحي (مثال) ١؟", 0, True, 9, "ar"), ("كيف أستفيد من الدرس التوضيحي (مثال) ٢؟", 1, True, 7, "ar"),
    ("ما موعد الدرس القادم (مثال)؟", 5, True, 6, "ar"), ("سؤال توضيحي (مثال) عن أحد المواضيع", 2, True, 5, "ar"),
    ("هل يوجد درس عن موضوع توضيحي (مثال) ٣؟", 3, False, 8, "ar"), ("أين أجد شرحاً لمسألة توضيحية (مثال) ٤؟", 1, False, 6, "ar"),
    ("هل توجد دروس للأطفال (مثال)؟", 5, False, 4, "ar"), ("Is there an example lesson (Example) in English?", 4, False, 3, "en"),
    ("What is the example topic (Example) about?", 0, True, 3, "en"),
]


def seed_analytics(db: Session, lectures: list[Lecture], topics: list[Topic], now: datetime) -> None:
    """Clearly-example analytics rows (every row is_example, attendance_source «مثال» or unknown → «غير محدد»): they exist only so the
    dashboard has something to show locally. Deterministic, no randomness."""
    past = lectures[:6]
    for idx, lec in enumerate(past):
        day0 = lec.scheduled_at.replace(hour=0)
        days = (now - day0).days
        for k in range(days + 1):  # attendance keeps accruing (replays) after the lecture day
            start = day0 + timedelta(days=k)
            val = max(3, (160 - idx * 17) * 100 // (100 + 60 * k) + (idx * 7 + k * 3) % 9)
            db.add(AttendanceRecord(lecture_id=lec.id, source="example" if idx % 3 else "unknown", value=val, period_start=start,
                                    period_end=min(start + timedelta(days=1), now), is_example=True))
            for j in range(max(1, val // 12)):  # plays, spread over the day
                t = start + timedelta(hours=(7 + j * 5 + idx) % 24)
                if t <= now:
                    db.add(ViewEvent(lecture_id=lec.id, event="play", created_at=t, is_example=True))
            if k < 4:
                for c, n in (("ar", 5), ("en", 4 - k), ("ur", 3), ("id", 2), ("tr", 1), ("fr", idx % 2)):
                    for j in range(n):
                        db.add(ViewEvent(lecture_id=lec.id, event="caption_lang", language_code=c, created_at=min(start + timedelta(hours=9 + j), now), is_example=True))
                for c, n in (("en", 3), ("ur", 1 + idx % 2)):
                    for j in range(n):
                        db.add(ViewEvent(lecture_id=lec.id, event="dub_lang", language_code=c, created_at=min(start + timedelta(hours=11 + j), now), is_example=True))
    n = 0
    for text, ti, answered, times, lang in QUESTIONS:
        for j in range(times):
            n += 1
            at = now - timedelta(days=(n * 5) % 28, hours=n % 11)
            conv = MaajemConversation(id=f"example-conv-{n}", created_at=at, title=text[:200])
            db.add(conv)
            db.flush()
            u = MaajemMessage(conversation_id=conv.id, role="user", text=text, language=lang, created_at=at)
            a = MaajemMessage(conversation_id=conv.id, role="assistant", language=lang, created_at=at + timedelta(seconds=3),
                              text="رد توضيحي (مثال)." if answered else "لم أجد ما يدعم الإجابة في الدروس المنشورة (مثال).",
                              response_type="grounded" if answered else "not_found")
            db.add_all([u, a])
            db.flush()
            db.add(MaajemQuestionLog(message_id=a.id, normalised_question=normalize_arabic(text), topic_id=topics[ti].id, answered=answered, is_example=True))


# ---------- admin dashboards migration (admin prompt §7.3): example rows only, all is_example / «مثال», deterministic ----------

RECOMMENDATIONS = [  # neutral editorial suggestions (Appendix B-4): none states a ruling
    ("توسيع الترجمة إلى الأردو (مثال)", "دراسة زيادة الدروس المترجمة إلى الأردو بحسب طلب الزوار في الفترة."),
    ("محتوى موجّه لزوار إندونيسيا (مثال)", "دراسة باقة دروس مترجمة إلى الإندونيسية في مواسم الذروة."),
    ("مراجعة إعداد «الزبدة» (مثال)", "مراجعة طريقة إعداد الملخصات والتحقق من استشهاداتها قبل النشر."),
    ("عرض مسألة على الجهة المختصة (مثال)", "عرض مسألة (استخدام الكراسي الكهربائية ذاتية القيادة في المسعى) على الجهة المختصة لتحديد الإجابة المعتمدة."),
    ("عرض مسألة على الجهة المختصة (مثال)", "عرض مسألة (استخدام الأساور الذكية لتتبع الأشواط) على الجهة المختصة لتحديد الإجابة المعتمدة."),
    ("مؤشرات التحصيل العلمي (مثال)", "متابعة مؤشرات التحصيل عند توفر مصدر بيانات معتمد لها في النسخة القادمة."),
    ("وضع المركبة (مثال)", "دراسة الحاجة إلى وضع استماع مبسّط لركاب حافلات المشاعر."),
    ("قنوات الترجمة (مثال)", "متابعة القنوات المتدهورة في «قنوات الترجمة» وتوثيق أسبابها."),
    ("لغة الإشارة (مثال)", "تشكيل فريق لدراسة تقديم الدروس بلغة الإشارة."),
    ("جدولة دروس الفدية (مثال)", "دراسة جدولة دروس عن أحكام الفدية بحسب أسئلة الزوار غير المُجابة."),
]
NAWAZIL = [  # pending visitor questions for «صندوق النوازل» (questions, not answers)
    "ما حكم استخدام الأساور الذكية لعدّ أشواط الطواف؟ (مثال)",
    "من يقيم في جدة ويعمل في المشاعر، من أين يُحرم؟ (مثال)",
    "ما حكم استخدام الكراسي الكهربائية ذاتية القيادة في المسعى؟ (مثال)",
]
COUNTRIES = [("SA", 40), ("ID", 22), ("PK", 17), ("EG", 12), ("IN", 10), ("TR", 8), ("NG", 6), ("BD", 5), ("DZ", 4), ("MA", 3)]


def seed_dashboards(db: Session, now: datetime) -> None:
    """Example rows for A-13/A-14/A-07/A-09: completions, zubda/clip opens, quiz results, coarse countries, the 7-day return
    curve, the 10 recommendations and 3 «صندوق النوازل» questions. Skipped when example dashboard rows already exist."""
    if db.scalar(select(MetricCounter.id).where(MetricCounter.is_example.is_(True)).limit(1)):
        return
    plays = list(db.scalars(select(ViewEvent).where(ViewEvent.event == "play", ViewEvent.is_example.is_(True)).order_by(ViewEvent.id)))
    for i, e in enumerate(plays):
        if i % 5 in (0, 1, 3):  # 60% of example plays finish
            db.add(ViewEvent(lecture_id=e.lecture_id, event="complete", created_at=e.created_at + timedelta(minutes=50), is_example=True))
    for d in range(28):
        day = (now - timedelta(days=d)).date().isoformat()
        for metric, dim, v in (("zubda_open", "", 6 + d % 5), ("clip_open", "", 4 + d % 3), ("quiz_count", "", 3 + d % 2), ("quiz_score", "", (3 + d % 2) * (70 + d % 17))):
            db.add(MetricCounter(day=day, hour=12, metric=metric, dimension=dim, value=v, is_example=True))
        for code, w in COUNTRIES:
            db.add(MetricCounter(day=day, hour=12, metric="country", dimension=code, value=max(1, w * (10 + d % 4) // 10), is_example=True))
    for k, v in enumerate((38, 41, 40, 47, 49, 52, 55), start=1):  # share of first-week visitors back on day k
        db.add(MetricCounter(day=now.date().isoformat(), hour=0, metric="return_7d", dimension=str(k), value=v, is_example=True))
    for i, (title, body) in enumerate(RECOMMENDATIONS):
        db.add(Recommendation(order=i, title=title, body=body, author_name="مثال", is_example=True))
    for n, text in enumerate(NAWAZIL):
        for j in range(3 - n):
            at = now - timedelta(days=2 + n + j, hours=n)
            conv = MaajemConversation(id=f"example-nawazil-{n}-{j}", created_at=at, title=text[:200])
            db.add(conv)
            db.flush()
            u = MaajemMessage(conversation_id=conv.id, role="user", text=text, language="ar", created_at=at)
            a = MaajemMessage(conversation_id=conv.id, role="assistant", language="ar", created_at=at + timedelta(seconds=2),
                              text="لم أجد هذا في الدروس المنشورة (مثال).", response_type="not_found")
            db.add_all([u, a])
            db.flush()
            db.add(MaajemQuestionLog(message_id=a.id, normalised_question=normalize_arabic(text), answered=False, is_example=True))
    db.flush()


def main() -> None:
    from .db import SessionLocal

    with SessionLocal() as db:
        if "--reset" in sys.argv:
            reset(db)
        elif db.scalar(select(Lecture.id).limit(1)):
            sys.exit("Database already has content. Use --reset to replace it with example data.")
        seed(db)
        print(f"Seeded example data: {db.query(Lecture).count()} lectures.")


if __name__ == "__main__":
    main()
