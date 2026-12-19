"""Build /en/ and /fr/ copies of the homepage and /trtprotocol.
Run from the repo root after editing index.html or trtprotocol.html:  python3 tools/langpages.py
Root files stay Arabic; language buttons link between the three URLs."""
import re, os
SITE = 'https://achrafahmadi.com'
PAGES = {  # source file -> (url path per lang, output file per lang)
  'index.html':       ({'ar': '/', 'en': '/en/', 'fr': '/fr/'}, {'en': 'en/index.html', 'fr': 'fr/index.html'}),
  'trtprotocol.html': ({'ar': '/trtprotocol', 'en': '/en/trtprotocol', 'fr': '/fr/trtprotocol'}, {'en': 'en/trtprotocol.html', 'fr': 'fr/trtprotocol.html'}),
}
META = {
  'index.html': {
    'en': ('Achraf Ahmadi · TRT Coaching', '1-on-1 TRT coaching with Achraf: bloodwork, nutrition plan and weekly WhatsApp follow-up. Plans from $550.'),
    'fr': ('Achraf Ahmadi · Coaching TRT', 'Coaching TRT 1-1 avec Achraf : analyses, plan nutritionnel et suivi WhatsApp chaque semaine. Dès 150 €.'),
  },
  'trtprotocol.html': {
    'en': ('Achraf Ahmadi · TRT Protocol', '1-on-1 TRT coaching with Achraf. Plans from $550.'),
    'fr': ('Achraf Ahmadi · Protocole TRT', 'Coaching TRT 1-1 avec Achraf. Dès 150 €.'),
  },
}
LANGMAP = "var LANG_URLS=%s;"

def alt_links(urls):
    out = ''.join(f'<link rel="alternate" hreflang="{l}" href="{SITE}{u}">' for l, u in urls.items())
    return out + f'<link rel="alternate" hreflang="x-default" href="{SITE}{urls["ar"]}">'

ALT = {  # Arabic image alt text -> (en, fr); "{n}" is the client number
  'عميل {n} قبل البرنامج': ('Client {n} before the program', 'Client {n} avant le programme'),
  'عميل {n} بعد البرنامج': ('Client {n} after the program', 'Client {n} après le programme'),
  'تحويل عميل': ('Client transformation', 'Transformation client'),
  'فيديو فيدباك ديال عميل': ('Client feedback video', 'Vidéo témoignage client'),
  'أشرف الأحمدي': ('Achraf Ahmadi', 'Achraf Ahmadi'),
}

def alt_tr(a, lang):
    n = re.search(r'\d+', a)
    key = re.sub(r'\d+', '{n}', a)
    if key not in ALT:
        return a
    return ALT[key]['en fr'.split().index(lang)].replace('{n}', n.group() if n else '')

STRIPE_60 = 'https://buy.stripe.com/6oU9ASgJPh1n2SQ4S77Re0z'  # 1-hour consultation, $90
STRIPE_30 = 'https://buy.stripe.com/8x23cu3X3eTf8dagAP7Re0A'  # 30-minute consultation, $59

# English site only: two plans, 3 months $550 and 6 months $947 (no 1-month plan).
# The Arabic source keeps 1 / 3 / 12 months; these edits apply to the /en/ copies only.
def _sub(t, old, new, count=1, regex=False):
    n = len(re.findall(old, t, flags=re.S)) if regex else t.count(old)
    assert n == count, f'en_plans: expected {count} match(es) for {old[:60]!r}, found {n}'
    return re.sub(old, new, t, flags=re.S) if regex else t.replace(old, new)

def en_plans(src, t):
    if src == 'index.html':
        t = _sub(t, r'<div class="pl"><span class="nm">بداية صحيحة</span>.*?</a></div>\s*', '', regex=True)
        t = _sub(t, '<option value="1" data-m="o1"></option>', '')
        for old, new in [('"12 شهر": ["12 months"', '"12 شهر": ["6 months"'),
                         ('"3500": ["$350"', '"3500": ["$550"'),
                         ('"9700": ["$970"', '"9700": ["$947"'),
                         ('["Only $117 / month"', '["Only $183 / month"'),
                         ('["Only $81 / month · save $830"', '["Only $158 / month · save $153"'),
                         ('["From $150"', '["From $550"'),
                         ('["From $150 →"', '["From $550 →"'),
                         ('["Coaching with Achraf · from $150"', '["Coaching with Achraf · from $550"'),
                         ('"o2": "3 months - $350"', '"o2": "3 months - $550"'),
                         ('"o3": "12 months - $970"', '"o3": "6 months - $947"')]:
            t = _sub(t, old, new)
        # "Most popular" highlight on the 6-month plan instead of 3 months
        t = _sub(t, '<div class="pl best"><span class="note">أغلب الناس كيختارو هادا</span><span class="nm">تحويل</span>',
                    '<div class="pl"><span class="nm">تحويل</span>')
        t = _sub(t, '<div class="pl"><span class="nm">تحويل كامل + صيانة</span>',
                    '<div class="pl best"><span class="note">أغلب الناس كيختارو هادا</span><span class="nm">تحويل كامل + صيانة</span>')
        t = _sub(t, '<a class="btn" href="#" data-open data-pick="2">', '<a class="btn gh" href="#" data-open data-pick="2">')
        t = _sub(t, '<a class="btn gh" href="#" data-open data-pick="3">', '<a class="btn" href="#" data-open data-pick="3">')
        t = _sub(t, '<option value="2" data-m="o2" selected>', '<option value="2" data-m="o2">')
        t = _sub(t, '<option value="3" data-m="o3">', '<option value="3" data-m="o3" selected>')
        t = _sub(t, '</style>', '@media(min-width:901px){.plans{grid-template-columns:1fr 1fr;max-width:820px}}\n.pl .note{position:static;display:block;margin:-6px 0 8px;transform:rotate(-3deg);transform-origin:left}\n.vids{grid-template-columns:1fr 1fr!important;max-width:560px}\n</style>')
    elif src == 'trtprotocol.html':
        t = _sub(t, r'<article class="card reveal"><div class="m">1<small data-i="u1">.*?</article>\s*', '', regex=True)
        t = _sub(t, '<div class="m">12<small data-i="u12">', '<div class="m">6<small data-i="u12">')
        t = _sub(t, '<option value="1" data-i="o1" selected></option>', '')
        t = _sub(t, '<option value="3" data-i="o3">', '<option value="3" data-i="o3" selected>')
        # "Most popular" badge on the 6-month plan instead of 3 months
        t = _sub(t, '<article class="card best reveal"><span class="badge" data-i="pop"></span><div class="m">3',
                    '<article class="card reveal"><div class="m">3')
        t = _sub(t, '<article class="card reveal"><div class="m">6<small data-i="u12">',
                    '<article class="card best reveal"><span class="badge" data-i="pop"></span><div class="m">6<small data-i="u12">')
        for old, new in [('"pr2": "$350"', '"pr2": "$550"'),
                         ('"pr3": "$970"', '"pr3": "$947"'),
                         ('"pm2": "Only $117 a month"', '"pm2": "Only $183 a month"'),
                         ('"pm3": "Only $81 a month · save $830"', '"pm3": "Only $158 a month · save $153"'),
                         ('"btn3": "I want the 12-month plan"', '"btn3": "I want the 6-month plan"'),
                         ('"o2": "3 months - $350"', '"o2": "3 months - $550"'),
                         ('"o3": "12 months - $970"', '"o3": "6 months - $947"'),
                         ('"hp": "Plans from $150"', '"hp": "Plans from $550"'),
                         ('"a2": "1 month to start and see how your body responds. 3 months for a clear transformation, our most popular. 12 months for a full transformation you keep, at the lowest monthly price."',
                          '"a2": "3 months for a clear transformation. 6 months for a full transformation you keep, our most popular, at the lowest monthly price."')]:
            t = _sub(t, old, new)
        t = _sub(t, '</style>', '.plans .cards{max-width:820px;margin-inline:auto}\n</style>')
    # English site only: Skool is a separate option, $947 one-time for 6 months of coaching
    if src == 'index.html':
        for old, new in [('"27$": ["$49"', '"27$": ["$947"'),
                         ('"27$ / شهر": ["$49 / month"', '"27$ / شهر": ["$947 one-time"'),
                         ('"27$ فالشهر ←": ["$49 / month →"', '"27$ فالشهر ←": ["$947 one-time →"'),
                         ('["TRT videos and community · at your own pace"', '["6 months of coaching · one payment"'),
                         ('["Educational TRT videos and a community of men like you. Learn at your own pace."',
                          '["6 months of coaching inside the Skool community, with the TRT video courses and men like you. One payment, no monthly fee."'),
                         ('["Your budget is tight right now"', '["You prefer to pay once for 6 months"')]:
            t = _sub(t, old, new)
        t = _sub(t, '<div class="price">27$ <small>فالشهر</small></div>', '<div class="price">27$ <small>one-time · 6 months</small></div>')
        t = _sub(t, '<img src="/files/home/card-skool.jpg" width="700" height="391"', '<img src="/files/home/card-skool-en.jpg" width="700" height="395"')
        t = _sub(t, 'src="/files/home/card-call30.jpg"', 'src="/files/home/card-call30-en.jpg"')
        t = _sub(t, 'src="/files/home/card-call60.jpg"', 'src="/files/home/card-call60-en.jpg"')
        # hero: Achraf's own before / after
        t = _sub(t, r'<div class="bgph ba2"><div><img src="/files/home/result1-before.jpg" alt="[^"]*"',
                    '<div class="bgph ba2"><div><img src="/files/home/hero-en-before.jpg" alt="Before"', regex=True)
        t = _sub(t, r'<div><img src="/files/home/result1-after.jpg" alt="[^"]*" width="520" height="924" fetchpriority="high">',
                    '<div><img src="/files/home/hero-en-after.jpg" alt="After" width="520" height="924" fetchpriority="high">', regex=True)
        t = _sub(t, 'rel="preload" as="image" href="/files/home/result1-before.jpg"', 'rel="preload" as="image" href="/files/home/hero-en-before.jpg"')
        t = _sub(t, 'rel="preload" as="image" href="/files/home/result1-after.jpg"', 'rel="preload" as="image" href="/files/home/hero-en-after.jpg"')
        t = _sub(t, '<li class="no">ما فيهش متابعة شخصية معايا</li>', '')
        # feedback videos: keep the two English ones (Luca's without the Arabic title), drop the Darija one
        t = _sub(t, r'<div class="vd" role="button" tabindex="0" data-v="/files/feedback-trt-3.mp4">.*?</div>', '', regex=True)
        t = _sub(t, 'data-v="/files/feedback-trt-2.mp4"', 'data-v="/files/feedback-trt-2-en.mp4"')
        t = _sub(t, 'src="/files/home/video-thumb-2.jpg"', 'src="/files/home/video-thumb-2-en.jpg"')
        # consultations: 30 min $59, 1 hour $90
        for old, new in [('"350": ["$35"', '"350": ["$59"'),
                         ('"350 درهم ←": ["$35 →"', '"350 درهم ←": ["$59 →"'),
                         ('"350 / 500 درهم": ["$35 / $50"', '"350 / 500 درهم": ["$59 / $90"'),
                         ('"500": ["$50"', '"500": ["$90"'),
                         ('"500 درهم ←": ["$50 →"', '"500 درهم ←": ["$90 →"'),
                         ('30-minute consultation ($35).', '30-minute consultation ($59).'),
                         ('1-hour consultation ($50).', '1-hour consultation ($90).')]:
            t = _sub(t, old, new)
        # 1-hour consultation: pay on Stripe instead of booking on WhatsApp
        t = _sub(t, r'<a class="btn" data-wa="c60" href="[^"]*">احجز على واتساب</a>',
                    '<a class="btn" href="%s" target="_blank" rel="noopener">Pay $90 &amp; book</a>' % STRIPE_60, regex=True)
        t = _sub(t, r'<a class="btn gh" data-wa="c30" href="[^"]*">احجز على واتساب</a>',
                    '<a class="btn gh" href="%s" target="_blank" rel="noopener">Pay $59 &amp; book</a>' % STRIPE_30, regex=True)
    else:
        for old, new in [('"sk_h": "Or start on your own on Skool"', '"sk_h": "Or join the 6-month coaching on Skool"'),
                         ('"v_p": "A Skool community with educational video courses about TRT, so you learn at your own pace."',
                          '"v_p": "6 months of coaching inside the Skool community, with the TRT video courses. One payment, no monthly fee."'),
                         ('"v_price": "$49 per month"', '"v_price": "$947 one-time · 6 months"')]:
            t = _sub(t, old, new)
        t = _sub(t, '<img class="vimg" src="/files/skool-cover.jpg" alt="Testosterone Strategy · Skool" width="765" height="427"',
                    '<img class="vimg" src="/files/skool-cover-en.jpg" alt="Testosterone Strategy · Skool" width="765" height="432"')
        t = _sub(t, '<video src="/files/feedback-trt-3.mp4" poster="/files/feedback-trt-3.jpg" controls playsinline preload="none"></video>', '')
        t = _sub(t, '<video src="/files/feedback-trt-2.mp4" poster="/files/feedback-trt-2.jpg"', '<video src="/files/feedback-trt-2-en.mp4" poster="/files/feedback-trt-2-en.jpg"')
        for old, new in [('"pr30": "$35"', '"pr30": "$59"'), ('"pr60": "$50"', '"pr60": "$90"'),
                         ('30-minute consultation ($35).', '30-minute consultation ($59).'),
                         ('1-hour consultation ($50).', '1-hour consultation ($90).')]:
            t = _sub(t, old, new)
        t = _sub(t, '<a class="btn" href="#" data-cwa="60" target="_blank" rel="noopener" data-i="cs_btn"></a>',
                    '<a class="btn" href="%s" target="_blank" rel="noopener">Pay $90 &amp; book</a>' % STRIPE_60)
        t = _sub(t, '<a class="btn ghost" href="#" data-cwa="30" target="_blank" rel="noopener" data-i="cs_btn"></a>',
                    '<a class="btn ghost" href="%s" target="_blank" rel="noopener">Pay $59 &amp; book</a>' % STRIPE_30)

    # English site only: payment by bank transfer, card through Stripe, or PayPal
    line = 'Payment: bank transfer, card (Visa, Mastercard, Apple Pay, Google Pay) or PayPal.'
    faq = 'Bank transfer, card through Stripe (Visa, Mastercard, Apple Pay, Google Pay) or PayPal.'
    opts = '"pay1": "Bank transfer", "pay2": "Card / Apple Pay / Google Pay (Stripe)", "pay3": "PayPal"'
    t = _sub(t, '"pay1": "Bank transfer", "pay2": "CIH", "pay3": "Card", "pay4": "CashPlus"', opts)
    t = _sub(t, '"Payment: bank transfer, CIH, card or CashPlus."', '"%s"' % line)
    if src == 'index.html':
        t = _sub(t, '<option value="4" data-m="pay4"></option>', '')
        t = _sub(t, '"Bank transfer, CIH, card or CashPlus. We send you the payment details on WhatsApp."',
                    '"%s We send you the payment details on WhatsApp."' % faq)
    else:
        t = _sub(t, '<option value="4" data-i="pay4"></option>', '')
        t = _sub(t, '"a6": "Bank transfer, CIH, card or CashPlus. Payment details are sent to you on WhatsApp after you apply."',
                    '"a6": "%s Payment details are sent to you on WhatsApp after you apply."' % faq)
    return t

def strip_ours(s):
    s = re.sub(r'<!--lp-->.*?<!--/lp-->', '', s, flags=re.S)
    return s

def head_block(urls, lang):
    js = "<script>window.FORCE_LANG=%s;%s</script>" % (repr(lang) if lang != 'ar' else 'null', LANGMAP % repr(urls).replace("'", '"'))
    return f'<!--lp--><link rel="canonical" href="{SITE}{urls[lang]}">{alt_links(urls)}{js}<!--/lp-->'

for src, (urls, outs) in PAGES.items():
    s = strip_ours(open(src).read())
    s = re.sub(r'(<head>)', lambda m: m.group(1) + head_block(urls, 'ar'), s, count=1)
    open(src, 'w').write(s)
    for lang, out in outs.items():
        t = s.replace(head_block(urls, 'ar'), head_block(urls, lang), 1)
        t = re.sub(r'<html lang="[^"]*" dir="rtl">', f'<html lang="{lang}" dir="ltr">', t, count=1)
        title, desc = META[src][lang]
        t = re.sub(r'<title>.*?</title>', f'<title>{title}</title>', t, count=1, flags=re.S)
        t = re.sub(r'<meta name="description" content="[^"]*">', f'<meta name="description" content="{desc}">', t, count=1)
        t = re.sub(r'<meta property="og:url" content="[^"]*">', f'<meta property="og:url" content="{SITE}{urls[lang]}">', t, count=1)
        t = re.sub(r'<meta property="og:description" content="[^"]*">', f'<meta property="og:description" content="{desc}">', t, count=1)
        t = re.sub(r'<meta property="og:title" content="[^"]*">', f'<meta property="og:title" content="{title}">', t, count=1)
        t = re.sub(r'alt="([^"]+)"', lambda m: 'alt="%s"' % alt_tr(m.group(1), lang), t)
        if lang == 'en':
            t = en_plans(src, t)
        os.makedirs(os.path.dirname(out), exist_ok=True)
        open(out, 'w').write(t)
        print('wrote', out)
