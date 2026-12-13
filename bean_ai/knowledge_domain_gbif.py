"""GBIF biodiversity occurrence records bulk metadata connector. Source docs: https://techdocs.gbif.org/en/openapi/v1/occurrence. Draft-only import."""
from __future__ import annotations
import argparse,hashlib,json,os,re,time
from datetime import datetime,timezone
from urllib.error import HTTPError,URLError
from urllib.parse import quote,urlencode,urlsplit
from urllib.request import Request,urlopen
from .knowledge_store import KnowledgeRecord,KnowledgeStore
SOURCE_ID="gbif";SOURCE_HOST="api.gbif.org";SOURCE_TITLE="GBIF biodiversity occurrence records";PUBLISHER="Global Biodiversity Information Facility";DOMAIN="shared";SOURCE_CLASS="dataset";DEFAULT_LICENSE="per-occurrence-CC0-CC-BY-or-CC-BY-NC";DEFAULT_QUERY="Aves"
MAX_PER_RUN=5000;MAX_RESPONSE_BYTES=20*1024*1024
def _now():return datetime.now(timezone.utc).isoformat()
def _date(v):
 v=str(v or "").strip()
 if re.fullmatch(r"\d{4}",v):return v+"-01-01"
 if re.fullmatch(r"\d{4}-\d{2}",v):return v+"-01"
 return v
def _clean(v,n=2000):
 if v is None:return ""
 if isinstance(v,(list,tuple)):v="; ".join(str(x) for x in v if x is not None)
 return re.sub(r"\s+"," ",str(v)).strip()[:n]
def _fetch_json(url,extra_headers=None):
 p=urlsplit(url)
 if p.scheme!="https" or p.hostname!=SOURCE_HOST:raise RuntimeError("unapproved HTTPS source host")
 h={"Accept":"application/json","User-Agent":"BEAN-LYF-knowledge-harvester/1.0 (+https://github.com/jon0471-dot/BEAN-LYF)"}
 h.update(extra_headers or {})
 for attempt in range(5):
  try:
   with urlopen(Request(url,headers=h),timeout=60) as r:
    if urlsplit(r.geturl()).scheme!="https" or urlsplit(r.geturl()).hostname!=SOURCE_HOST:raise RuntimeError("redirect to unapproved host")
    if "json" not in r.headers.get("Content-Type","").lower():raise RuntimeError("non-JSON source response")
    b=r.read(MAX_RESPONSE_BYTES+1)
    if len(b)>MAX_RESPONSE_BYTES:raise RuntimeError("source response exceeds 20 MiB")
    obj=json.loads(b.decode("utf-8"))
    if not isinstance(obj,dict):raise RuntimeError("source JSON root is not an object")
    return obj,dict(r.headers.items())
  except HTTPError as e:
   if e.code not in (429,500,502,503,504) or attempt==4:raise RuntimeError(f"source HTTP {e.code}") from e
   try:d=min(60,max(1,float(e.headers.get("Retry-After",""))))
   except ValueError:d=min(30,2**attempt)
   time.sleep(d)
  except (URLError,TimeoutError) as e:
   if attempt==4:raise RuntimeError(f"network error: {e}") from e
   time.sleep(min(30,2**attempt))
def _record(ext,title,body,url,stamp=None,license_id=None,published="",tags=()):
 h=hashlib.sha256(f"{SOURCE_ID}:{ext}".encode()).hexdigest()[:32]
 r=KnowledgeRecord(record_id=f"{SOURCE_ID}-{h}",title=_clean(title,300) or f"{SOURCE_TITLE} {ext}",domain=DOMAIN,content=_clean(body,16000) or f"Source ID: {ext}",source_class=SOURCE_CLASS,source_title=f"{SOURCE_TITLE} record {ext}",publisher=PUBLISHER,license_id=_clean(license_id or DEFAULT_LICENSE,120),canonical_url=url,published_at=_date(published),retrieved_at=stamp or _now(),language="en",kind="reference",tags=tuple(dict.fromkeys((SOURCE_ID,*tags)))[:64],status="draft",sensitivity="public",license_reviewed=False)
 r.validate();return r
def _import(db,records,limit):
 if not 1<=limit<=MAX_PER_RUN:raise ValueError("limit must be 1..5000")
 s=KnowledgeStore(db);n=0;b=[]
 try:
  for r in records:
   b.append(r)
   if len(b)>=250:n+=s.add_records(b,batch_limit=250);b=[]
   if n+len(b)>=limit:break
  if b:n+=s.add_records(b[:max(0,limit-n)],batch_limit=250)
  print(json.dumps({"source":SOURCE_ID,"records_stored":n,"limit":limit,"status":"draft","stats":s.stats()},indent=2));return n
 finally:s.close()
def main(argv=None):
 p=argparse.ArgumentParser(description=f"Import {SOURCE_TITLE} metadata")
 p.add_argument("--query",default=DEFAULT_QUERY);p.add_argument("--limit",type=int,default=5000);p.add_argument("--db",default="data/knowledge/knowledge.sqlite3")
 a=p.parse_args(argv)
 if not 1<=a.limit<=5000:p.error("--limit must be 1..5000")
 _import(a.db,iter_records(a.query,a.limit),a.limit);return 0

def parse_item(item,stamp=None):
 if not isinstance(item,dict) or not item.get("key"):return None
 key=str(item["key"]);scientific=_clean(item.get("scientificName") or item.get("vernacularName"),300)
 if not scientific:return None
 taxonomy=[_clean(item.get(k),100) for k in ("kingdom","phylum","class","order","family","genus","species")]
 taxonomy=[x for x in taxonomy if x]
 content="\n".join([f"GBIF occurrence key: {key}",f"Scientific name: {scientific}",f"Taxonomy: {' > '.join(taxonomy)}",f"Country: {_clean(item.get('country'),120)}",f"Year: {_clean(item.get('year'),10)}",f"Basis of record: {_clean(item.get('basisOfRecord'),80)}",f"Occurrence status: {_clean(item.get('occurrenceStatus'),60)}",f"Dataset: {_clean(item.get('datasetName'),300)}",f"Publisher: {_clean(item.get('publishingOrg'),150)}"])
 license_id=_clean(item.get("license"),80) or "per-occurrence-license-not-supplied"
 return _record(key,scientific,content,f"https://www.gbif.org/occurrence/{key}",stamp,license_id,_clean(item.get("eventDate") or item.get("year"),40),tuple(taxonomy[:10]))
def iter_records(query,limit):
 count=0;offset=0;stamp=_now()
 while count<limit and offset<100000:
  size=min(300,limit-count,100000-offset)
  params={"limit":size,"offset":offset}
  if query:params["q"]=query
  data,_=_fetch_json("https://api.gbif.org/v1/occurrence/search?"+urlencode(params))
  rows=data.get("results") or []
  if not rows:break
  for x in rows:
   r=parse_item(x,stamp)
   if r:
    yield r;count+=1
    if count>=limit:return
  offset+=len(rows)
  if offset>=int(data.get("count",0)):break
  time.sleep(0.25)
if __name__=="__main__":raise SystemExit(main())
