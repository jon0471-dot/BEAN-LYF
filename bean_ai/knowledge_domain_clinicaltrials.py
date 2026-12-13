"""ClinicalTrials.gov study registry metadata bulk metadata connector.
Source documentation: https://clinicaltrials.gov/data-api/about-api
Metadata-only acquisition. External records remain draft pending source review.
"""
from __future__ import annotations
import argparse, hashlib, json, os, re, time
from datetime import datetime, timezone
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlencode, urlsplit
from urllib.request import Request, urlopen
from .knowledge_store import KnowledgeError, KnowledgeRecord, KnowledgeStore

SOURCE_ID="clinicaltrials"
SOURCE_HOST="clinicaltrials.gov"
PUBLISHER="U.S. National Library of Medicine"
SOURCE_TITLE="ClinicalTrials.gov study registry metadata"
DOMAIN="shared"
SOURCE_CLASS="official"
DEFAULT_LICENSE="us-government-public-data-source-review-required"
DEFAULT_QUERY="cancer"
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

def parse_item(study,retrieved_at=None):
    if not isinstance(study,dict): return None
    protocol=study.get("protocolSection") or {}
    ident=protocol.get("identificationModule") or {}
    nct=ident.get("nctId")
    title=_clean(ident.get("briefTitle") or ident.get("officialTitle"),300)
    if not nct or not title: return None
    status=protocol.get("statusModule") or {}
    design=protocol.get("designModule") or {}
    conditions=(protocol.get("conditionsModule") or {}).get("conditions") or []
    sponsor=(protocol.get("sponsorCollaboratorsModule") or {}).get("leadSponsor") or {}
    phases=design.get("phases") or []
    content="\n".join([f"NCT ID: {nct}",f"Study title: {title}",f"Overall status: {_clean(status.get('overallStatus'),80)}",f"Study type: {_clean(design.get('studyType'),80)}",f"Phases: {_clean(phases,200)}",f"Conditions: {_clean(conditions,1000)}",f"Lead sponsor: {_clean(sponsor.get('name'),300)}",f"Last update: {_clean(status.get('studyFirstSubmitDate'),40)}"])
    return _record(nct,title,content,f"https://clinicaltrials.gov/study/{nct}",retrieved_at or _now(),tags=("clinical-study",))
def iter_records(query,limit):
    fetched=0; token=""; stamp=_now()
    while fetched<limit:
        params={"pageSize":min(1000,limit-fetched),"format":"json"}
        if query: params["query.term"]=query
        if token: params["pageToken"]=token
        data,_=_fetch_json("https://clinicaltrials.gov/api/v2/studies?"+urlencode(params))
        studies=data.get("studies") or []
        if not studies: break
        for item in studies:
            record=parse_item(item,stamp)
            if record:
                yield record; fetched+=1
                if fetched>=limit: return
        token=data.get("nextPageToken") or ""
        if not token: break
if __name__=="__main__": raise SystemExit(main())
