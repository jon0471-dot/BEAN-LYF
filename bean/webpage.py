"""GIFTZ offline page writer. The model supplies copy, never executable markup."""
from __future__ import annotations

import base64
from html import escape
from html.parser import HTMLParser
import json
from pathlib import Path

from .engines import complete, checkpoint

FIELDS = ("brand","headline","lead","first_title","first_body","second_title","second_body","third_title","third_body")
SCHEMA = {"type":"object","properties":{k:{"type":"string"} for k in FIELDS},
          "required":list(FIELDS),"additionalProperties":False}
SYSTEM = ("Write original copy for a one-page website. Return only JSON. Short brand name, engaging headline, "
          "a one-sentence lead, and three sections with titles and two concise sentences each. Use the user's "
          "topic. Do not invent contact details, metrics or endorsements. No links, code or HTML.")
STYLE = """
*{box-sizing:border-box}body{margin:0;background:#faf8ee;color:#16362d;font:18px/1.55 system-ui,sans-serif}
main,header,footer{max-width:1180px;margin:auto;padding:1.4rem clamp(1rem,5vw,4rem)}
header,footer{display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid #b3c6b7;gap:1rem}
a{color:inherit;text-underline-offset:.25em}strong{letter-spacing:-.04em;font-size:1.4rem}
section{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,16rem),1fr));gap:1.7rem;align-items:start}
section:first-child{align-items:center;padding:5vw 0 7vw}h1,h2{margin:0;line-height:1.05;letter-spacing:-.045em;text-wrap:balance}
h1{font:normal clamp(3rem,6.5vw,6rem)/1 Georgia,serif;letter-spacing:-.055em}
img{border-radius:50% 50% 2rem 2rem;width:100%}p{max-width:56ch}b{display:block;color:#527862;margin-bottom:2rem}
article{border-top:2px solid;padding-top:1.4rem}footer{border:0;padding-block:3rem;font-size:.9rem}
"""


class PageCheck(HTMLParser):
    def __init__(self):
        super().__init__()
        self.tags = []

    def handle_starttag(self, tag, attrs):
        if tag not in {"html","head","meta","title","style","body","header","strong","a","main","section",
                       "div","h1","h2","p","img","article","b","footer"}:
            raise ValueError("Unexpected markup.")
        for k,v in attrs:
            if k.startswith("on") or (k=="href" and v not in ("#top","#details")) or (
                    k=="src" and not v.startswith("data:image/png;base64,")):
                raise ValueError("Unexpected page action or resource.")
        self.tags.append(tag)


def page(copy, image=None):
    if set(copy)!=set(FIELDS) or not all(type(v) is str and 0<len(v.strip())<=1000 for v in copy.values()):
        raise ValueError("Website copy is missing or too long.")
    safe = {k:escape(v.strip()) for k,v in copy.items()}
    picture = ""
    if image:
        picture = '<img alt="" src="data:image/png;base64,'+base64.b64encode(image).decode("ascii")+'">'
    items = "".join("<article><b>0%d</b><h2>%s</h2><p>%s</p></article>" %
                    (n,safe[k+"_title"],safe[k+"_body"]) for n,k in enumerate(("first","second","third"),1))
    return f"""<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>{safe['brand']}</title>
<style>{STYLE}</style></head><body><header id="top"><strong>{safe['brand']}</strong><a href="#details">Explore ↓</a></header>
<main><section><div><h1>{safe['headline']}</h1><p>{safe['lead']}</p></div>{picture}</section>
<section id="details">{items}</section></main><footer>{safe['brand']}<a href="#top">Back to top ↑</a></footer></body></html>"""


def build(text: str, dest: Path, stop, *, image=None):
    copy = json.loads(complete(SYSTEM, text[:2600], stop, limit=680, schema=SCHEMA))
    document = page(copy,(dest/"image.png").read_bytes() if image=="image.png" else None)
    check = PageCheck()
    check.feed(document)
    check.close()
    if check.tags.count("article")!=3 or check.tags.count("h1")!=1:
        raise ValueError("Incomplete page.")
    checkpoint(stop)
    (dest/"index.html").write_text(document,encoding="utf-8")
    return {"sections":3,"external_resources":0,"scripts":0}
