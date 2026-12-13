"""PubMed E-utilities metadata bulk importer (no abstracts/full text).
Docs: https://www.ncbi.nlm.nih.gov/books/NBK25499/
Uses ESearch plus batched ESummary requests, throttled to 3 requests/second
without an API key. The optional NCBI_API_KEY may be supplied by the operator.
"""
from __future__ import annotations
import argparse,hashlib,json,re,time
from datetime import datetime,timezone
from urllib.parse import urlencode,urlsplit
from urllib.request import Request,urlopen
from .knowledge_store import KnowledgeRecord,KnowledgeStore
HOST="eutils.ncbi.nlm.nih.gov";LIMIT=5000
def _now():return datetime.now(timezone.utc).isoformat()
def _clean(v,n=1000):return re.sub(r"\s+"," ",str(v or "")).strip()[:n]
def _get(url):
 if urlsplit(url).scheme!="https" or urlsplit(url).hostname!=HOST:raise RuntimeError("NCBI host rejected")
 with urlopen(Request(url,headers={"User-Agent":"BEAN-LYF-knowledge-harvester/1.0 (contact: github.com/jon0471-dot/BEAN-LYF)","Accept":"application/json"}),timeout=60) as r:
  if urlsplit(r.geturl()).hostname!=HOST:raise RuntimeError("NCBI redirect rejected")
  b=r.read(20*1024*1024+1)
 if len(b)>20*1024*1024:raise RuntimeError("NCBI response too large")
 return json.loads(b.decode("utf-8"))
def parse_item(item,stamp=None):
 if not isinstance(item,dict) or not item.get("uid"):return None
 pmid=str(item["uid"]);title=_clean(item.get("title"),300)
 if not title:return None
 authors=[_clean(x.get("name"),100) for x in (item.get("authors") or [])[:12] if isinstance(x,dict)]
 ids=item.get("articleids") or []
 doi=next((_clean(x.get("value"),160) for x in ids if x.get("idtype")=="doi"),"")
 journal=_clean(item.get("fulljournalname") or item.get("source"),200)
 pubdate=_clean(item.get("pubdate"),40)
 content="\n".join([f"PMID: {pmid}",f"Title: {title}",f"Authors: {', '.join(authors)}",f"Journal: {journal}",f"Publication date: {pubdate}",f"DOI: {doi}",f"Publication type: {_clean(item.get('pubtype'),300)}"])
 h=hashlib.sha256(("pubmed:"+pmid).encode()).hexdigest()[:32]
 r=KnowledgeRecord(record_id="pubmed-"+h,title=title,domain="shared",content=content,source_class="research",source_title=f"PubMed bibliographic metadata PMID {pmid}",publisher="U.S. National Library of Medicine / NCBI",license_id="bibliographic-metadata-and-record-terms-review-required",canonical_url=f"https://pubmed.ncbi.nlm.nih.gov/{pmid}/",published_at="",retrieved_at=stamp or _now(),language="en",kind="reference",tags=("pubmed","biomedical-literature"),status="draft",sensitivity="public",license_reviewed=False)
 r.validate();return r
def iter_records(query,limit):
 params={"db":"pubmed","term":query,"retmode":"json","retmax":limit}
 key=__import__("os").environ.get("NCBI_API_KEY","").strip()
 if key:params["api_key"]=key
 search=_get("https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?"+urlencode(params))
 ids=(search.get("esearchresult") or {}).get("idlist") or []
 stamp=_now()
 for i in range(0,min(len(ids),limit),200):
  batch=ids[i:i+200]
  ep={"db":"pubmed","id":",".join(batch),"retmode":"json"}
  if key:ep["api_key"]=key
  data=_get("https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?"+urlencode(ep))
  result=data.get("result") or {}
  for uid in result.get("uids") or []:
   record=parse_item(result.get(uid),stamp)
   if record:yield record
  time.sleep(0.34 if not key else 0.12)
def main(argv=None):
 p=argparse.ArgumentParser(description="Import PubMed bibliographic metadata; abstracts and full text are excluded.")
 p.add_argument("--query",default="artificial intelligence");p.add_argument("--limit",type=int,default=5000);p.add_argument("--db",default="data/knowledge/knowledge.sqlite3")
 a=p.parse_args(argv)
 if not 1<=a.limit<=LIMIT:p.error("--limit must be 1..5000")
 s=KnowledgeStore(a.db);n=0;b=[]
 try:
  for r in iter_records(a.query,a.limit):
   b.append(r)
   if len(b)>=250:n+=s.add_records(b,batch_limit=250);b=[]
  if b:n+=s.add_records(b,batch_limit=250)
  print(json.dumps({"source":"pubmed","records_stored":n,"status":"draft","database":s.stats()},indent=2))
 finally:s.close()
 return 0
if __name__=="__main__":raise SystemExit(main())
