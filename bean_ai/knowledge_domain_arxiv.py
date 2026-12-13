"""arXiv research metadata harvester (abstracts/full text intentionally excluded).

Docs: https://info.arxiv.org/help/api/user-manual.html
The API recommends 3-second pauses for sequential requests and caps a query at
30,000 results in slices no larger than 2,000.
"""
from __future__ import annotations
import argparse, hashlib, json, re, time, xml.etree.ElementTree as ET
from datetime import datetime, timezone
from urllib.parse import quote, urlencode, urlsplit
from urllib.request import Request, urlopen
from .knowledge_store import KnowledgeRecord, KnowledgeStore

HOST="export.arxiv.org"; LIMIT=5000
def _now(): return datetime.now(timezone.utc).isoformat()
def _clean(v,n=2000): return re.sub(r"\s+"," ",str(v or "")).strip()[:n]
def parse_entry(entry,retrieved_at=None):
    ns={"a":"http://www.w3.org/2005/Atom"}
    identifier=entry.findtext("a:id",default="",namespaces=ns)
    title=_clean(entry.findtext("a:title",default="",namespaces=ns),300)
    if not identifier or not title: return None
    key=identifier.rsplit("/",1)[-1]
    authors=[_clean(x.findtext("a:name",default="",namespaces=ns),120) for x in entry.findall("a:author",ns)]
    categories=[x.attrib.get("term","") for x in entry.findall("a:category",ns)]
    published=_clean(entry.findtext("a:published",default="",namespaces=ns),40)
    content="\n".join([f"arXiv ID: {key}",f"Title: {title}",f"Authors: {', '.join(x for x in authors if x)}",f"Categories: {', '.join(categories)}",f"Submitted: {published}"])
    stamp=retrieved_at or _now()
    record_id=hashlib.sha256(("arxiv:"+key).encode()).hexdigest()[:32]
    record=KnowledgeRecord(record_id="arxiv-"+record_id,title=title,domain="shared",content=content,source_class="research",source_title=f"arXiv record {key}",publisher="arXiv",license_id="per-paper-license-review-required",canonical_url=identifier,published_at=published,retrieved_at=stamp,language="en",kind="reference",tags=("arxiv","research",*categories[:20]),status="draft",sensitivity="public",license_reviewed=False)
    record.validate()
    return record
def iter_records(query,limit):
    if not 1<=limit<=LIMIT: raise ValueError("limit must be 1..5000")
    fetched=0; start=0; stamp=_now()
    while fetched<limit:
        size=min(2000,limit-fetched)
        search=query.strip()
        if ":" not in search: search="all:"+search
        url="https://export.arxiv.org/api/query?"+urlencode({"search_query":search,"start":start,"max_results":size,"sortBy":"submittedDate","sortOrder":"descending"})
        if urlsplit(url).hostname!=HOST: raise RuntimeError("invalid arXiv host")
        request=Request(url,headers={"User-Agent":"BEAN-LYF-knowledge-harvester/1.0 (+https://github.com/jon0471-dot/BEAN-LYF)"})
        with urlopen(request,timeout=90) as response:
            if urlsplit(response.geturl()).hostname!=HOST: raise RuntimeError("arXiv redirect rejected")
            xml=response.read(20*1024*1024+1)
        if len(xml)>20*1024*1024: raise RuntimeError("arXiv response too large")
        root=ET.fromstring(xml)
        entries=root.findall("{http://www.w3.org/2005/Atom}entry")
        if not entries: break
        for entry in entries:
            record=parse_entry(entry,stamp)
            if record:
                yield record; fetched+=1
                if fetched>=limit: return
        start+=len(entries)
        if len(entries)<size: break
        time.sleep(3)
def main(argv=None):
    p=argparse.ArgumentParser(description="Import arXiv research metadata as draft records.")
    p.add_argument("--query",default="all:computer science")
    p.add_argument("--limit",type=int,default=5000)
    p.add_argument("--db",default="data/knowledge/knowledge.sqlite3")
    a=p.parse_args(argv)
    if not 1<=a.limit<=LIMIT:p.error("limit must be 1..5000")
    store=KnowledgeStore(a.db); n=0; batch=[]
    try:
        for r in iter_records(a.query,a.limit):
            batch.append(r)
            if len(batch)>=250:n+=store.add_records(batch,batch_limit=250);batch=[]
        if batch:n+=store.add_records(batch,batch_limit=250)
        print(json.dumps({"source":"arxiv","records_stored":n,"status":"draft","database":store.stats()},indent=2))
    finally:store.close()
    return 0
if __name__=="__main__":raise SystemExit(main())
