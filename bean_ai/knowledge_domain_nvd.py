"""NIST National Vulnerability Database CVE records bulk metadata connector.
Source documentation: https://nvd.nist.gov/developers/vulnerabilities
Metadata-only acquisition. External records remain draft pending source review.
"""
from __future__ import annotations
import argparse, hashlib, json, os, re, time
from datetime import datetime, timezone
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlencode, urlsplit
from urllib.request import Request, urlopen
from .knowledge_store import KnowledgeError, KnowledgeRecord, KnowledgeStore

SOURCE_ID="nvd"
SOURCE_HOST="services.nvd.nist.gov"
PUBLISHER="National Institute of Standards and Technology"
SOURCE_TITLE="NIST National Vulnerability Database CVE records"
DOMAIN="giftz"
SOURCE_CLASS="official"
DEFAULT_LICENSE="US-government-public-domain-source-review-required"
DEFAULT_QUERY="remote code execution"
MAX_PER_RUN=5000
MAX_RESPONSE_BYTES=20*1024*1024

def _now():
    return datetime.now(timezone.utc).isoformat()

def _date(value):
    value = str(value or "").strip()
    if re.fullmatch(r"\d{4}", value): return value + "-01-01"
    if re.fullmatch(r"\d{4}-\d{2}", value): return value + "-01"
    return value

def _fetch_json(url):
    parsed=urlsplit(url)
    if parsed.scheme!="https" or parsed.hostname!=SOURCE_HOST:
        raise RuntimeError("connector refused a URL outside its allow-listed HTTPS host")
    headers={"Accept":"application/json","User-Agent":"BEAN-LYF-knowledge-harvester/1.0 (+https://github.com/jon0471-dot/BEAN-LYF)"}
    for attempt in range(5):
        try:
            with urlopen(Request(url,headers=headers,method="GET"),timeout=45) as response:
                final=urlsplit(response.geturl())
                if final.scheme!="https" or final.hostname!=SOURCE_HOST:
                    raise RuntimeError("source redirected outside its allow-listed host")
                if "json" not in response.headers.get("Content-Type","").lower():
                    raise RuntimeError("source response is not JSON")
                body=response.read(MAX_RESPONSE_BYTES+1)
                if len(body)>MAX_RESPONSE_BYTES: raise RuntimeError("source response exceeded 20 MiB")
                value=json.loads(body.decode("utf-8"))
                return value,dict(response.headers.items())
        except HTTPError as exc:
            if exc.code not in (429,500,502,503,504) or attempt==4:
                raise RuntimeError(f"source returned HTTP {exc.code}") from exc
            try: delay=min(60.0,max(1.0,float(exc.headers.get("Retry-After",""))))
            except ValueError: delay=min(30.0,2.0**attempt)
            time.sleep(delay)
        except (URLError,TimeoutError) as exc:
            if attempt==4: raise RuntimeError(f"source request failed: {exc}") from exc
            time.sleep(min(30.0,2.0**attempt))
    raise RuntimeError("source request exhausted retries")

def _clean(value, maximum=2000):
    if value is None: return ""
    if isinstance(value,(list,tuple)): value="; ".join(str(x) for x in value if x is not None)
    return re.sub(r"\s+"," ",str(value)).strip()[:maximum]

def _record(external_id,title,content,url,retrieved_at,*,license_id=DEFAULT_LICENSE,published_at="",tags=(),language="en"):
    stable=hashlib.sha256(f"{SOURCE_ID}:{external_id}".encode()).hexdigest()[:32]
    record=KnowledgeRecord(
        record_id=f"{SOURCE_ID}-{stable}",title=_clean(title,300) or f"{SOURCE_TITLE} {external_id}",
        domain=DOMAIN,content=_clean(content,16000) or f"Source record ID: {external_id}",
        source_class=SOURCE_CLASS,source_title=f"{SOURCE_TITLE} record {external_id}",
        publisher=PUBLISHER,license_id=_clean(license_id,120) or "source-terms-review-required",
        canonical_url=url,published_at=_date(published_at),retrieved_at=retrieved_at,
        language=_clean(language,24) or "und",kind="reference",
        tags=tuple(dict.fromkeys((SOURCE_ID,*tags)))[:64],status="draft",
        sensitivity="public",license_reviewed=False)
    record.validate()
    return record

def _import_records(db_path,records,limit):
    if not 1<=limit<=MAX_PER_RUN: raise ValueError(f"limit must be from 1 to {MAX_PER_RUN}")
    store=KnowledgeStore(db_path); stored=0; batch=[]
    try:
        for record in records:
            batch.append(record)
            if len(batch)>=250:
                stored+=store.add_records(batch,batch_limit=250); batch=[]
            if stored+len(batch)>=limit: break
        if batch:
            stored+=store.add_records(batch[:max(0,limit-stored)],batch_limit=250)
        print(json.dumps({"source":SOURCE_ID,"records_stored":stored,"per_run_limit":limit,"database":store.stats(),"status":"draft"},indent=2))
        return stored
    finally: store.close()

def main(argv=None):
    parser=argparse.ArgumentParser(description=f"Import real {SOURCE_TITLE} records into BEAN LYF.")
    parser.add_argument("--query",default=DEFAULT_QUERY)
    parser.add_argument("--limit",type=int,default=5000)
    parser.add_argument("--db",default="data/knowledge/knowledge.sqlite3")
    args=parser.parse_args(argv)
    if not 1<=args.limit<=MAX_PER_RUN: parser.error(f"--limit must be from 1 to {MAX_PER_RUN}")
    _import_records(args.db,iter_records(args.query,args.limit),args.limit)
    return 0

def parse_item(item,retrieved_at=None):
    cve=item.get("cve") if isinstance(item,dict) else None
    if not isinstance(cve,dict):return None
    meta=cve.get("cveMetadata") or {}
    cve_id=meta.get("cveId")
    descriptions=cve.get("descriptions") or []
    english=next((x.get("value","") for x in descriptions if x.get("lang")=="en"),"")
    if not cve_id:return None
    refs=cve.get("references") or []
    ref_urls=[x.get("url","") for x in refs[:8] if x.get("url")]
    content="\n".join([f"CVE: {cve_id}",f"Description: {_clean(english,3500)}",f"Published: {_clean(meta.get('datePublished'),40)}",f"Last modified: {_clean(meta.get('dateUpdated'),40)}",f"Status: {_clean(meta.get('state'),80)}",f"References: {'; '.join(ref_urls)}"])
    return _record(cve_id,cve_id,content,f"https://nvd.nist.gov/vuln/detail/{cve_id}",retrieved_at or _now(),published_at=meta.get("datePublished",""),tags=("cve","vulnerability"))
def iter_records(query,limit):
    fetched=0;offset=0;stamp=_now()
    while fetched<limit:
        size=min(2000,limit-fetched)
        params={"resultsPerPage":size,"startIndex":offset}
        if query:params["keywordSearch"]=query
        key=os.environ.get("NVD_API_KEY","").strip()
        headers={}
        # _fetch_json adds the standard User-Agent; NVD API key is sent as a header.
        url="https://services.nvd.nist.gov/rest/json/cves/2.0?"+urlencode(params)
        parsed=urlsplit(url)
        if parsed.hostname!=SOURCE_HOST:raise RuntimeError("NVD host rejected")
        from urllib.request import Request,urlopen
        request=Request(url,headers={"Accept":"application/json","User-Agent":"BEAN-LYF-knowledge-harvester/1.0"}|({"apiKey":key} if key else {}))
        with urlopen(request,timeout=60) as response:
            if urlsplit(response.geturl()).hostname!=SOURCE_HOST:raise RuntimeError("NVD redirect rejected")
            body=response.read(MAX_RESPONSE_BYTES+1)
        if len(body)>MAX_RESPONSE_BYTES:raise RuntimeError("NVD response too large")
        data=json.loads(body.decode("utf-8"))
        items=data.get("vulnerabilities") or []
        if not items:break
        for item in items:
            record=parse_item(item,stamp)
            if record:
                yield record;fetched+=1
                if fetched>=limit:return
        offset+=len(items)
        if offset>=int(data.get("totalResults",0)):break
if __name__=="__main__":raise SystemExit(main())
