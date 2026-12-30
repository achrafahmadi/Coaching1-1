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
    'en': ('Achraf Ahmadi · TRT Coaching', '1-on-1 TRT coaching with Achraf: bloodwork, nutrition plan and weekly WhatsApp follow-up. Plans from $650.'),
    'fr': ('Achraf Ahmadi · Coaching TRT', 'Coaching TRT 1-1 avec Achraf : analyses, plan nutritionnel et suivi WhatsApp chaque semaine. Dès 650 €.'),
  },
  'trtprotocol.html': {
    'en': ('Achraf Ahmadi · TRT Protocol', '1-on-1 TRT coaching with Achraf. Plans from $650.'),
    'fr': ('Achraf Ahmadi · Protocole TRT', 'Coaching TRT 1-1 avec Achraf. Dès 650 €.'),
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

STRIPE_30 = 'https://buy.stripe.com/dR65ob86kg3t8Ew7sN'  # 30-minute consultation; None = the button books on WhatsApp

# Skool on the English site: off since 2026-12-25 at Achraf's request. True brings it back on
# /en/ and /en/trtprotocol. Also set EN_SKOOL in offers.html, and restore the Skool section of
# start/en/index.html from git (commit 'Remove Skool from the English site').
EN_SKOOL = False

# English-only edits. Plans: 90 / 180-day challenge at $650 / $970 (French 650 / 970 €, Arabic 3470 / 6500 DH).
def _sub(t, old, new, count=1, regex=False):
    n = len(re.findall(old, t, flags=re.S)) if regex else t.count(old)
    assert n == count, f'en_plans: expected {count} match(es) for {old[:60]!r}, found {n}'
    return re.sub(old, new, t, flags=re.S) if regex else t.replace(old, new)

def en_plans(src, t):
    if src == 'index.html':
        t = _sub(t, '</style>', '.vids{grid-template-columns:1fr 1fr!important;max-width:560px}\n</style>')
    # English site only: Skool is a separate option, $949 one-time for 6 months of coaching
    if src == 'index.html':
        for old, new in [('"47$": ["$47"', '"47$": ["$949"'),
                         ('"47$ / شهر": ["$47 / month"', '"47$ / شهر": ["$949 one-time"'),
                         ('"47$ فالشهر ←": ["$47 / month →"', '"47$ فالشهر ←": ["$949 one-time →"'),
                         ('["TRT videos and community · at your own pace"', '["6 months of coaching · one payment"'),
                         ('["Educational TRT videos and a community of men like you. Learn at your own pace."',
                          '["6 months of coaching inside the Skool community, with the TRT video courses and men like you. One payment, no monthly fee."'),
                         ('["Your budget is tight right now"', '["You prefer to pay once for 6 months"')]:
            t = _sub(t, old, new)
        t = _sub(t, '<div class="price">47$ <small>فالشهر</small></div>', '<div class="price">47$ <small>one-time · 6 months</small></div>')
        t = _sub(t, '<img src="/files/home/card-skool-2.jpg" width="700" height="395"', '<img src="/files/home/card-skool-en.jpg" width="700" height="395"')
        t = _sub(t, 'src="/files/home/card-call30.jpg?v=1500"', 'src="/files/home/card-call30-en.jpg?v=149"')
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
        if STRIPE_30:
            t = _sub(t, r'<a class="btn" data-wa="c30" href="[^"]*">احجز على واتساب</a>',
                        '<a class="btn" href="%s" target="_blank" rel="noopener">Pay $150 &amp; book</a>' % STRIPE_30, regex=True)
    else:
        for old, new in [('"sk_h": "Or start on your own on Skool"', '"sk_h": "Or join the 6-month coaching on Skool"'),
                         ('"v_p": "A Skool community with educational video courses about TRT, so you learn at your own pace."',
                          '"v_p": "6 months of coaching inside the Skool community, with the TRT video courses. One payment, no monthly fee."'),
                         ('"v_price": "$47 per month"', '"v_price": "$949 one-time · 6 months"')]:
            t = _sub(t, old, new)
        t = _sub(t, '<img class="vimg" src="/files/skool-cover-2.jpg" alt="Testosterone Strategy · Skool" width="765" height="432"',
                    '<img class="vimg" src="/files/skool-cover-en.jpg" alt="Testosterone Strategy · Skool" width="765" height="432"')
        t = _sub(t, '<video src="/files/feedback-trt-3.mp4" poster="/files/feedback-trt-3.jpg" controls playsinline preload="none"></video>', '')
        t = _sub(t, '<video src="/files/feedback-trt-2.mp4" poster="/files/feedback-trt-2.jpg"', '<video src="/files/feedback-trt-2-en.mp4" poster="/files/feedback-trt-2-en.jpg"')
        if STRIPE_30:
            t = _sub(t, '<a class="btn" href="#" data-cwa="30" target="_blank" rel="noopener" data-i="cs_btn"></a>',
                        '<a class="btn" href="%s" target="_blank" rel="noopener">Pay $150 &amp; book</a>' % STRIPE_30)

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
    # 30-minute call: $149 in English, the price on the Stripe page (the source says $150)
    t = _sub(t, '$150', '$149', count=5 if src == 'index.html' else 3)
    return t if EN_SKOOL else en_no_skool(src, t)

def en_no_skool(src, t):
    if src == 'trtprotocol.html':
        return _sub(t, r'<section class="skoolsec" id="skool">.*?</section>\s*', '', regex=True)
    t = _sub(t, r'\s*<button class="cd" data-go="2">.*?</button>', '', regex=True)
    t = _sub(t, r'\s*<button class="tab"[^>]*data-t="2">Skool</button>', '', regex=True)
    t = _sub(t, r'\s*<div class="panel" data-p="2">.*?</a></div>\s*</div>\s*</div>(?=\s*</div></section>)', '', regex=True)
    t = _sub(t, "'#skool':2,", '')
    t = _sub(t, '"sameAs": ["https://www.skool.com/testosterone-strategy-6585/about"]', '"sameAs": ["https://instagram.com/hightachraf"]')
    # comparison table: drop the last column
    table = re.search(r'<table class="cmp">.*?</table>', t, flags=re.S).group(0)
    t = _sub(t, table, re.sub(r'<t([hd])(?: [^>]*)?>[^<]*</t\1></tr>', '</tr>', table))
    t = _sub(t, 'The difference between <g>the three</g>', 'The difference between <g>the two</g>')
    t = _sub(t, '</style>', '.cards{grid-template-columns:1fr 1fr;max-width:820px}\n@media(max-width:900px){.cards{grid-template-columns:1fr}}\n</style>')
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
        # tracked value (MAD) of the plans: en and fr cost more than the Arabic page
        t = _sub(t, "{'1':3470,'2':6500}", "{'1':6500,'2':9700}")
        if src == 'index.html':
            t = _sub(t, '1500–6500 MAD', '1500–9700 MAD')
        if lang == 'en':
            t = en_plans(src, t)
        os.makedirs(os.path.dirname(out), exist_ok=True)
        open(out, 'w').write(t)
        print('wrote', out)
