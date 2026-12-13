"""UniProt protein knowledgebase records bulk metadata connector. Source docs: https://www.uniprot.org/help/api_queries. Draft-only import."""
from __future__ import annotations
import argparse,hashlib,json,os,re,time
from datetime import datetime,timezone
from urllib.error import HTTPError,URLError
from urllib.parse import quote,urlencode,urlsplit
from urllib.request import Request,urlopen
from .knowledge_store import KnowledgeRecord,KnowledgeStore
SOURCE_ID="uniprot";SOURCE_HOST="rest.uniprot.org";SOURCE_TITLE="UniProt protein knowledgebase records";PUBLISHER="UniProt Consortium";DOMAIN="shared";SOURCE_CLASS="research";DEFAULT_LICENSE="CC-BY-4.0-source-attribution-review-required";DEFAULT_QUERY="reviewed:true"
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
 if not isinstance(item,dict) or not item.get("primaryAccession"):return None
 accession=item["primaryAccession"];protein=item.get("proteinDescription") or {}
 rec=protein.get("recommendedName") or {}
 title=((rec.get("fullName") or {}).get("value")) or item.get("uniProtkbId") or accession
 org=item.get("organism") or {};name=_clean(org.get("scientificName"),200)
 length=item.get("sequence",{}).get("length")
 genes=item.get("genes") or []
 gene_names=[]
 for g in genes[:6]:
  primary=(g.get("geneName") or {}).get("value")
  if primary:gene_names.append(primary)
 funcs=[]
 for comment in item.get("comments") or []:
  if comment.get("commentType")=="FUNCTION":
   funcs.extend(x.get("value","") for x in comment.get("texts",[])[:4])
 content="\n".join([f"UniProt accession: {accession}",f"Entry name: {_clean(item.get('uniProtkbId'),100)}",f"Protein: {_clean(title,300)}",f"Organism: {name}",f"Taxonomy ID: {_clean(org.get('taxonId'),40)}",f"Sequence length: {length}",f"Gene names: {', '.join(gene_names)}",f"Function annotation: {_clean(funcs,1200)}"])
 return _record(accession,title,content,f"https://www.uniprot.org/uniprotkb/{accession}",stamp,DEFAULT_LICENSE,"",("protein",))
def iter_records(query,limit):
 count=0;url="https://rest.uniprot.org/uniprotkb/search?"+urlencode({"query":query or "reviewed:true","format":"json","size":500,"fields":"accession,id,protein_name,organism_name,length,gene_names,cc_function"})
 stamp=_now()
 while url and count<limit:
  data,headers=_fetch_json(url)
  for item in data.get("results") or []:
   r=parse_item(item,stamp)
   if r:
    yield r;count+=1
    if count>=limit:return
  link=headers.get("Link") or headers.get("link") or ""
  match=re.search(r'<([^>]+)>;\s*rel="next"',link)
  url=match.group(1) if match else ""
  if url and urlsplit(url).hostname!=SOURCE_HOST:raise RuntimeError("UniProt next-page host rejected")
if __name__=="__main__":raise SystemExit(main())
