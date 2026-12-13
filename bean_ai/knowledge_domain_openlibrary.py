"""Open Library monthly data dump importer.

Dump documentation: https://openlibrary.org/developers/dumps
Expected source lines: type<TAB>key<TAB>revision<TAB>last_modified<TAB>JSON.
Use the official monthly dump, not repeated API requests for bulk access.
"""
from __future__ import annotations
import argparse,gzip,hashlib,json,re
from datetime import datetime,timezone
from pathlib import Path
from .knowledge_store import KnowledgeRecord,KnowledgeStore
LIMIT=5000
def _now():return datetime.now(timezone.utc).isoformat()
def _clean(v,n=2000):
 if isinstance(v,dict):v=v.get("value","")
 if isinstance(v,list):v="; ".join(_clean(x,150) for x in v[:30])
 return re.sub(r"\s+"," ",str(v or "")).strip()[:n]
def parse_dump_line(line,stamp=None):
 parts=line.rstrip("\n").split("\t",4)
 if len(parts)!=5:return None
 kind,key,revision,modified,payload=parts
 if kind not in ("/type/work","/type/edition") or not key.startswith(("/works/","/books/")):return None
 try:item=json.loads(payload)
 except json.JSONDecodeError:return None
 title=_clean(item.get("title"),300)
 if not title:return None
 authors=item.get("authors") or []
 author_keys=[]
 for a in authors[:12]:
  if isinstance(a,dict):author_keys.append(_clean(a.get("author") or a.get("key"),100))
 subjects=_clean(item.get("subjects") or [],1200)
 year=item.get("first_publish_year") or item.get("publish_date") or ""
 external=key
 content="\n".join([f"Open Library key: {key}",f"Record type: {kind}",f"Title: {title}",f"Authors: {', '.join(author_keys)}",f"First publish year/date: {_clean(year,60)}",f"Subjects: {subjects}",f"Revision: {revision}",f"Last modified: {modified}"])
 url="https://openlibrary.org"+key
 h=hashlib.sha256(("openlibrary:"+key).encode()).hexdigest()[:32]
 r=KnowledgeRecord(record_id="openlibrary-"+h,title=title,domain="shared",content=content,source_class="dataset",source_title=f"Open Library {kind} record {key}",publisher="Internet Archive / Open Library community",license_id="Open-Database-License-and-individual-contribution-terms-review-required",canonical_url=url,published_at="",retrieved_at=stamp or _now(),language="en",kind="reference",tags=("openlibrary","books","bibliographic-metadata",kind.rsplit("/",1)[-1]),status="draft",sensitivity="public",license_reviewed=False)
 r.validate();return r
def iter_dump(path,limit):
 opener=gzip.open if str(path).endswith(".gz") else open
 stamp=_now();n=0
 with opener(path,"rt",encoding="utf-8",errors="replace") as f:
  for line in f:
   r=parse_dump_line(line,stamp)
   if r:
    yield r;n+=1
    if n>=limit:return
def main(argv=None):
 p=argparse.ArgumentParser(description="Import Open Library records from the official local data dump.")
 p.add_argument("--dump",type=Path,required=True);p.add_argument("--limit",type=int,default=5000);p.add_argument("--db",default="data/knowledge/knowledge.sqlite3")
 a=p.parse_args(argv)
 if not a.dump.is_file():p.error("--dump must be an existing Open Library dump")
 if not 1<=a.limit<=LIMIT:p.error("--limit must be 1..5000")
 s=KnowledgeStore(a.db);n=0;b=[]
 try:
  for r in iter_dump(a.dump,a.limit):
   b.append(r)
   if len(b)>=250:n+=s.add_records(b,batch_limit=250);b=[]
  if b:n+=s.add_records(b,batch_limit=250)
  print(json.dumps({"source":"openlibrary","records_stored":n,"status":"draft","dump_bytes":a.dump.stat().st_size,"database":s.stats()},indent=2))
 finally:s.close()
 return 0
if __name__=="__main__":raise SystemExit(main())
