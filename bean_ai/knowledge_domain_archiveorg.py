"""Internet Archive public catalog metadata metadata connector. Official source docs: https://archive.org/developers/. Draft-only ingestion."""
from __future__ import annotations
import argparse,hashlib,json,re,time
from datetime import datetime,timezone
from urllib.error import HTTPError,URLError
from urllib.parse import quote,urlencode,urlsplit
from urllib.request import Request,urlopen
from .knowledge_store import KnowledgeRecord,KnowledgeStore
SOURCE_ID="internetarchive";SOURCE_HOST="archive.org";SOURCE_TITLE="Internet Archive public catalog metadata";PUBLISHER="Internet Archive";DOMAIN="shared";SOURCE_CLASS="dataset";DEFAULT_LICENSE="per-item-rights-and-license-review-required";DEFAULT_QUERY="science"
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
def _fetch_json(url):
 p=urlsplit(url)
 if p.scheme!="https" or p.hostname!=SOURCE_HOST:raise RuntimeError("unapproved HTTPS host")
 req=Request(url,headers={"Accept":"application/json","User-Agent":"BEAN-LYF-knowledge-harvester/1.0 (+https://github.com/jon0471-dot/BEAN-LYF)"})
 for attempt in range(5):
  try:
   with urlopen(req,timeout=60) as r:
    if urlsplit(r.geturl()).hostname!=SOURCE_HOST or urlsplit(r.geturl()).scheme!="https":raise RuntimeError("redirect to unapproved host")
    if "json" not in r.headers.get("Content-Type","").lower():raise RuntimeError("source did not return JSON")
    body=r.read(MAX_RESPONSE_BYTES+1)
    if len(body)>MAX_RESPONSE_BYTES:raise RuntimeError("response over 20 MiB")
    obj=json.loads(body.decode("utf-8"))
    if not isinstance(obj,dict):raise RuntimeError("JSON root is not an object")
    return obj,dict(r.headers.items())
  except HTTPError as e:
   if e.code not in (429,500,502,503,504) or attempt==4:raise RuntimeError(f"source HTTP {e.code}") from e
   try:d=min(60,max(1,float(e.headers.get("Retry-After",""))))
   except ValueError:d=min(30,2**attempt)
   time.sleep(d)
  except (URLError,TimeoutError) as e:
   if attempt==4:raise RuntimeError(str(e)) from e
   time.sleep(min(30,2**attempt))
def _record(ext,title,content,url,stamp=None,license_id=None,published="",tags=()):
 h=hashlib.sha256(f"{SOURCE_ID}:{ext}".encode()).hexdigest()[:32]
 r=KnowledgeRecord(record_id=f"{SOURCE_ID}-{h}",title=_clean(title,300) or str(ext),domain=DOMAIN,content=_clean(content,16000) or f"Source ID: {ext}",source_class=SOURCE_CLASS,source_title=f"{SOURCE_TITLE} record {ext}",publisher=PUBLISHER,license_id=_clean(license_id or DEFAULT_LICENSE,120),canonical_url=url,published_at=_date(published),retrieved_at=stamp or _now(),language="en",kind="reference",tags=tuple(dict.fromkeys((SOURCE_ID,*tags)))[:64],status="draft",sensitivity="public",license_reviewed=False)
 r.validate();return r
def _import(db,records,limit):
 if not 1<=limit<=MAX_PER_RUN:raise ValueError("limit must be 1..5000")
 s=KnowledgeStore(db);n=0;b=[]
 try:
  for x in records:
   b.append(x)
   if len(b)>=250:n+=s.add_records(b,batch_limit=250);b=[]
   if n+len(b)>=limit:break
  if b:n+=s.add_records(b[:max(0,limit-n)],batch_limit=250)
  print(json.dumps({"source":SOURCE_ID,"records_stored":n,"limit":limit,"status":"draft","database":s.stats()},indent=2))
  return n
 finally:s.close()
def main(argv=None):
 p=argparse.ArgumentParser(description=f"Import {SOURCE_TITLE} metadata")
 p.add_argument("--query",default=DEFAULT_QUERY);p.add_argument("--limit",type=int,default=5000);p.add_argument("--db",default="data/knowledge/knowledge.sqlite3")
 a=p.parse_args(argv)
 if not 1<=a.limit<=5000:p.error("--limit must be 1..5000")
 _import(a.db,iter_records(a.query,a.limit),a.limit);return 0

def parse_item(item,stamp=None):
 if not isinstance(item,dict) or not item.get("identifier"):return None
 ext=str(item["identifier"]);title=_clean(item.get("title"),300)
 if not title:return None
 creator=_clean(item.get("creator"),500);license_url=_clean(item.get("licenseurl"),500)
 content="\n".join([f"Archive identifier: {ext}",f"Title: {title}",f"Creator: {creator}",f"Date: {_clean(item.get('date'),80)}",f"Media type: {_clean(item.get('mediatype'),80)}",f"Collection: {_clean(item.get('collection'),500)}",f"License URL: {license_url or 'not supplied; review item rights'}"])
 return _record(ext,title,content,f"https://archive.org/details/{quote(ext,safe='')}",stamp,license_id=license_url or "per-item-rights-review-required",published_at=_clean(item.get("date"),40),tags=("digital-archive",_clean(item.get("mediatype"),60)))
def iter_records(query,limit):
 n=0;page=1;stamp=_now()
 while n<limit:
  params=[("q",query),("fl[]","identifier"),("fl[]","title"),("fl[]","creator"),("fl[]","date"),("fl[]","mediatype"),("fl[]","collection"),("fl[]","licenseurl"),("rows",min(100,limit-n)),("page",page),("output","json")]
  data,_=_fetch_json("https://archive.org/advancedsearch.php?"+urlencode(params))
  docs=((data.get("response") or {}).get("docs")) or []
  if not docs:break
  for item in docs:
   r=parse_item(item,stamp)
   if r:
    yield r;n+=1
    if n>=limit:return
  total=int((data.get("response") or {}).get("numFound",0))
  if page*100>=total:break
  page+=1;time.sleep(1.0)
if __name__=="__main__":raise SystemExit(main())
