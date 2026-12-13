"""Wikimedia English Wikipedia dump importer.

Download the current pages-articles dump from:
https://dumps.wikimedia.org/enwiki/latest/enwiki-latest-pages-articles-multistream.xml.bz2

Streaming XML import; the dump is not downloaded by this command and is never
committed to Git. Content is kept with article/revision attribution and the
CC BY-SA 4.0 / GFDL 1.3-or-later notice. This is a source corpus, not a fact check.
"""
from __future__ import annotations
import argparse,bz2,hashlib,json,re,xml.etree.ElementTree as ET
from datetime import datetime,timezone
from pathlib import Path
from .knowledge_store import KnowledgeRecord,KnowledgeStore
LIMIT=5000;NS="{http://www.mediawiki.org/xml/export-0.11/}"
def _now():return datetime.now(timezone.utc).isoformat()
def _clean_markup(text):
 text=re.sub(r"<!--.*?-->"," ",text,flags=re.S)
 text=re.sub(r"<ref\b[^>]*>.*?</ref>"," ",text,flags=re.I|re.S)
 text=re.sub(r"<ref\b[^>]*/>"," ",text,flags=re.I)
 text=re.sub(r"\{\{[^{}]*\}\}"," ",text)
 for _ in range(4):text=re.sub(r"\{\{[^{}]*\}\}"," ",text)
 text=re.sub(r"\[\[([^]|]+)\|([^]]+)\]\]",r"\2",text)
 text=re.sub(r"\[\[([^]]+)\]\]",r"\1",text)
 text=re.sub(r"\[(https?://\S+)\s+([^]]+)\]",r"\2",text)
 text=re.sub(r"<[^>]+>"," ",text)
 text=re.sub(r"^\s*[=]{2,6}\s*(.*?)\s*[=]{2,6}\s*$",r"\1",text,flags=re.M)
 text=re.sub(r"'{2,5}","",text)
 text=re.sub(r"\[https?://[^]]+\]"," ",text)
 text=re.sub(r"\s+"," ",text).strip()
 return text[:14000]
def parse_page(page,stamp=None):
 title=page.findtext(NS+"title") or "";ns=page.findtext(NS+"ns") or "0"
 if not title or ns!="0":return None
 revision=page.find(NS+"revision")
 if revision is None:return None
 rev_id=revision.findtext(NS+"id") or ""
 timestamp=revision.findtext(NS+"timestamp") or ""
 text_node=revision.find(NS+"text")
 raw=text_node.text if text_node is not None and text_node.text else ""
 text=_clean_markup(raw)
 if not rev_id or len(text)<120:return None
 url="https://en.wikipedia.org/wiki/"+title.replace(" ","_")
 attribution=f"Wikipedia article: {title}; revision: {rev_id}; revision timestamp: {timestamp}; source: {url}; license: CC BY-SA 4.0 and GFDL 1.3-or-later."
 content=attribution+"\n\n"+text
 if len(content.encode("utf-8"))>1048576:content=content[:1000000]
 key=hashlib.sha256(("wikipedia:"+title+":"+rev_id).encode()).hexdigest()[:32]
 r=KnowledgeRecord(record_id="wikipedia-"+key,title=title[:300],domain="shared",content=content,source_class="dataset",source_title=f"Wikipedia article {title} revision {rev_id}",publisher="Wikimedia Foundation and Wikipedia contributors",license_id="CC-BY-SA-4.0; GFDL-1.3-or-later",canonical_url=url,published_at=timestamp,retrieved_at=stamp or _now(),language="en",kind="reference",tags=("wikipedia","encyclopedia"),status="draft",sensitivity="public",license_reviewed=False)
 r.validate();return r
def iter_dump(path,limit):
 opener=bz2.open if str(path).endswith(".bz2") else open
 stamp=_now();count=0
 with opener(path,"rb") as f:
  for event,elem in ET.iterparse(f,events=("end",)):
   if elem.tag==NS+"page":
    r=parse_page(elem,stamp)
    elem.clear()
    if r:
     yield r;count+=1
     if count>=limit:return
def main(argv=None):
 p=argparse.ArgumentParser(description="Import Wikipedia pages from a locally downloaded Wikimedia XML dump.")
 p.add_argument("--dump",type=Path,required=True);p.add_argument("--limit",type=int,default=5000);p.add_argument("--db",default="data/knowledge/knowledge.sqlite3")
 a=p.parse_args(argv)
 if not a.dump.is_file():p.error("--dump must be an existing dump file")
 if not 1<=a.limit<=LIMIT:p.error("--limit must be 1..5000")
 s=KnowledgeStore(a.db);n=0;b=[]
 try:
  for r in iter_dump(a.dump,a.limit):
   b.append(r)
   if len(b)>=100:n+=s.add_records(b,batch_limit=100);b=[]
  if b:n+=s.add_records(b,batch_limit=100)
  print(json.dumps({"source":"wikipedia","records_stored":n,"status":"draft","database":s.stats(),"dump_bytes":a.dump.stat().st_size},indent=2))
 finally:s.close()
 return 0
if __name__=="__main__":raise SystemExit(main())
