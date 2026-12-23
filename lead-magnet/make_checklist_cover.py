#!/usr/bin/env python3
"""Cover (1600x900) for the free AEO checklist Gumroad listing ($0, ID zxbqia).

Same visual language as products/aeo-checker/cover.png (AEO Fix Pack):
dark ground, mint accents, EN headline with a Korean sub-line,
and the "no ranking or citation promises" wording kept explicit.
Text widths are measured so nothing runs into the side card.
"""
import os
from PIL import Image, ImageDraw, ImageFont

BOLD = "/usr/local/lib/python3.12/site-packages/matplotlib/mpl-data/fonts/ttf/DejaVuSans-Bold.ttf"
REG = "/usr/local/lib/python3.12/site-packages/matplotlib/mpl-data/fonts/ttf/DejaVuSans.ttf"
KR = "/usr/share/fonts/pickle-hwp/NotoSansCJKkr-Regular.ttf"

INK = (11, 16, 22)
INK2 = (18, 25, 31)
MINT = (63, 210, 178)
WHITE = (247, 250, 251)
GREY = (176, 191, 201)
GREY_D = (110, 128, 139)
LINE = (38, 52, 62)

W, H = 1600, 900


def f(path, size):
    if not os.path.exists(path):
        path = REG
    return ImageFont.truetype(path, size)


def rounded(d, box, r, fill=None, outline=None, width=1):
    d.rounded_rectangle(box, radius=r, fill=fill, outline=outline, width=width)


def bg(w, h):
    img = Image.new("RGB", (w, h), INK)
    d = ImageDraw.Draw(img)
    for y in range(h):
        t = y / h
        c = (int(11 + 8 * t), int(16 + 10 * t), int(22 + 12 * t))
        d.line([(0, y), (w, y)], fill=c)
    d.rectangle([0, 0, w, 10], fill=MINT)
    return img, d


def fit(d, text, path, size, max_w):
    while size > 10:
        font = f(path, size)
        if d.textlength(text, font=font) <= max_w:
            return font
        size -= 1
    return f(path, size)


def main():
    img, d = bg(W, H)
    left = 90
    text_max = 940  # left column width, ends before the side card

    eyebrow = f(BOLD, 25)
    d.text((left, 104), "FREE CHECKLIST", font=eyebrow, fill=MINT)
    d.text((left + 252, 104), "·  $0+  ·  15 ITEMS  ·  EN / KO", font=eyebrow, fill=MINT)

    n = 1
    for line, color in (("AI Search Readiness", WHITE), ("Checklist", MINT)):
        h1 = fit(d, line, BOLD, 72, text_max)
        d.text((left, 170 + (n - 1) * 86), line, font=h1, fill=color)
        n += 1

    sub = f(REG, 31)
    d.text((left, 360), "15 items in priority order: crawler access, JSON-LD,", font=sub, fill=GREY)
    d.text((left, 402), "answer-first content, bilingual EN/KO signals.", font=sub, fill=GREY)

    ko_line = "AI 검색 대비 15항목 체크리스트 · 영·한 동시 대응"
    d.text((left, 468), ko_line, font=fit(d, ko_line, KR, 27, text_max), fill=GREY_D)

    chips = ["OAI-SearchBot · Bingbot", "JSON-LD", "Answer first"]
    x = left
    for text in chips:
        chip_font = f(BOLD, 24)
        tw = d.textlength(text, font=chip_font)
        pad = 24
        rounded(d, [x, 526, x + tw + pad * 2, 526 + 50], 25, fill=INK2, outline=LINE, width=2)
        d.text((x + pad, 526 + 12), text, font=chip_font, fill=WHITE)
        x += tw + pad * 2 + 16

    d.text((left, 620), "No ranking or citation promises.", font=f(REG, 28), fill=GREY)
    d.text((left, 662), "\u201c확인 불가\u201d is not a failure — 확인 불가 ≠ 실패.", font=f(KR, 25), fill=GREY_D)

    d.text((left, 800), "odongho.gumroad.com", font=f(BOLD, 27), fill=GREY_D)

    # right-hand card: what's inside
    cx0, cy0, cx1, cy1 = 1090, 150, W - 80, 700
    rounded(d, [cx0, cy0, cx1, cy1], 28, fill=INK2, outline=LINE, width=2)
    d.text((cx0 + 36, cy0 + 32), "WHAT IT COVERS", font=f(BOLD, 21), fill=MINT)

    rows = [
        ("robots.txt", "AI search + Korean bots"),
        ("JSON-LD", "matches the page text"),
        ("Answer first", "paragraph one answers"),
        ("NAP + hreflang", "same facts, 2 languages"),
        ("llms.txt", "optional, step 4, 5 min"),
    ]
    ty = cy0 + 84
    for title, desc in rows:
        d.ellipse([cx0 + 36, ty + 8, cx0 + 58, ty + 30], outline=MINT, width=3)
        d.line([(cx0 + 41, ty + 19), (cx0 + 47, ty + 25), (cx0 + 54, ty + 13)], fill=MINT, width=3)
        d.text((cx0 + 76, ty), title, font=f(BOLD, 27), fill=WHITE)
        d.text((cx0 + 76, ty + 36), desc, font=f(REG, 21), fill=GREY)
        ty += 98

    out = os.path.join(os.path.dirname(__file__), "aeo-checklist-cover.png")
    img.save(out, "PNG")
    print(out, img.size)


if __name__ == "__main__":
    main()
