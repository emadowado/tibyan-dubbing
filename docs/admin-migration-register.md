# سجل نقل لوحات الإدارة القديمة — Admin migration register

Every widget of the old «منظومة مَقَام التشغيلية» (`legacy/index.html`, `EmployeeDashboard` + employee `SplitAuthScreen`)
and where it lives in «بوابة الإدارة». Nothing is dropped silently: each row is **migrated**, **migrated (redefined data)**
(same widget, the number now has a documented definition from real data), **retired state** (widget present, its
feature was removed with the student/teacher portals, so it shows «لا يوجد مصدر بيانات لهذه الميزة في النسخة الحالية»)
or **removed by design** (with the reason).

| # | Old widget (tab) | New home | Status |
|---|---|---|---|
| L1 | Employee login: email, password | `/admin/login` A-01 | migrated |
| L2 | 2FA code field | A-01 step «رمز التحقق» when the staff member enrolled TOTP (A-10 «حسابي») | migrated |
| L3 | Hard-coded captcha 7394 + refresh | — (login rate limiting instead) | removed by design: a fixed captcha protects nothing |
| L4 | «خروج» | side nav «تسجيل الخروج» | migrated |
| T1-a | Q1 return rate after 7 days + 7 bars | `/admin/analytics/performance` A-13 | retired state in production until a returning-visitor signal is approved (C-1); «مثال» on staging |
| T1-b | Q17 active visitors «مباشر» | A-13 + A-02 | migrated (redefined data: plays in the last 15 minutes; no "Haram servers" claim, no pulsing dot) |
| T1-c | Q7 average quiz score | A-13 | migrated (anonymous quiz results) |
| T1-d | Top 10 languages | A-13 ranked table | migrated (captions + dubbing selections) |
| T1-e | Top 10 nationalities | A-13 «الدول» | redefined: coarse country only if the host sends one (C-2); otherwise empty state |
| T1-f | MQ-01 lectures & live | A-13 panel | migrated (redefined data) |
| T1-g | MQ-02 students & homework | A-13 panel | retired state |
| T1-h | MQ-03 chatbot | A-13 panel «معاجم» | migrated (redefined data: answered share, citation-correct share from the quality queue) |
| T1-i | MQ-04 visitors / languages / «ومضات» | A-13 panel «الزوار واللغات والملخصات» | migrated («ومضات» → «الزبدة والمقاطع») |
| T2-a | 12 service switches | `/admin/health` A-11 tab «الخدمات» | migrated (real flags read by the visitor site) |
| T2-b | Translation channel status | A-11 tab «قنوات الترجمة» | migrated (سليم/خلل/عطل → يعمل/متدهور/متوقف) |
| T3-a | Nawazil box | `/admin/maajem` A-07 tab «صندوق النوازل» | migrated (human reply, source required, second approver, internal only) |
| T4-a | Vector matrix 20×40 + filter | `/admin/maajem/knowledge-map` A-15 | migrated (redefined data: topic share per bucket of published segments) |
| T5-a | Semantic search grid | `/admin/maajem/knowledge-search` A-16 | migrated (real retrieval over published segments) |
| T5-b | Select, «ربط المتجهات», «حذف البيانات» | A-16 selection bar | migrated («حذف» → «استبعاد من الفهرسة», reversible, audited) |
| T5-c | «تقسيم المتجهات» clustering | A-16 cluster cards | migrated (TF-IDF k-means over retrieved segments) |
| T6-a | Report sections 1–2 | `/admin/analytics/report` A-09 | migrated |
| T6-b | 10 strategic recommendations | A-09 «التوصيات المرفوعة للرئاسة» | migrated (human-authored list; seeds «مثال» in neutral wording) |
| T6-c | «اعتماد وتصدير ملف التقرير» | A-09 «اعتماد التقرير» + print/CSV | migrated (no "sent to senior management" alert: nothing is sent) |
| T7-a | 4 top counters | `/admin/analytics/control-room` A-14 | migrated (homework counter: retired state) |
| T7-b | Subject donut | A-14 «المحاضرات والعلوم» | migrated |
| T7-c | Listening hours per sheikh | A-14 | migrated |
| T7-d | Top 5 lessons by completion | A-14 | migrated |
| T7-e | 24 h attendance curve + prayer markers | A-14 «تدفق الزوار» | migrated (peak computed) |
| T7-f | 24-bar hourly histogram + "97.6%" | A-14 | migrated; the undefined 97.6% is removed |
| T7-g | Geographic distribution + "142 countries" | A-14 | needs country data (C-2); empty state otherwise |
| T7-h | 6 SLA gauges | A-14 «كفاءة الخدمة» | 3 migrated (redefined), 3 retired state |
| T7-i | Stream server panel (180 ms, 99.8%, 24 Teams halls) | A-14 | latency from service health; sync not measured (empty); Teams halls retired state |
| T7-j | Homework / certificates / Tarteel / Ihsan + 5 bars | A-14 «الواجبات والمقررات» | retired state |
| T7-k | Chatbot radar summary | A-14 «معاجم واللغات» | migrated (redefined data) |
| T7-l | Most-searched questions | A-14 | migrated (anonymised) |
| T7-m | Language matrix | A-14 | migrated |
| T7-n | «تحديث اللوحات اللحظي ↻» | A-14 «تحديث» + «آخر تحديث» | migrated (real refetch) |
| E-1 | Teacher lecture upload form | A-04 lecture editor (media) | migrated (already existed) |
| E-2 | Teacher live broadcast launcher | A-02 / A-05 | migrated (real live URL only) |
| E-3 | Teacher roster, assignments, rewards | — | not migrated: student/teacher portals removed (C-4) |
