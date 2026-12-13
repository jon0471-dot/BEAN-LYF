"""NOAA NCEI observations bulk importer.
Docs: https://www.ncei.noaa.gov/access/search/documentation/data-service/
Uses the official Access Data Service JSON endpoint. Station ID and date range
must be supplied explicitly; no broad unbounded request is made.
"""
from __future__ import annotations
import argparse,hashlib,json,re
from datetime import datetime,timezone
from urllib.parse import urlencode,urlsplit
from urllib.request import Request,urlopen
from .knowledge_store import KnowledgeRecord,KnowledgeStore
HOST="www.ncei.noaa.gov";LIMIT=5000
def _now():return datetime.now(timezone.utc).isoformat()
def _clean(v,n=1000):return re.sub(r"\s+"," ",str(v or "")).strip()[:n]
def parse_item(item,stamp=None):
 if not isinstance(item,dict):return None
 station=_clean(item.get("STATION"),80);date=_clean(item.get("DATE"),40)
 if not station or not date:return None
 name=_clean(item.get("NAME"),200);external=f"{station}:{date}"
 fields=("TEMP","DEWP","SLP","STP","VISIB","WDSP","MXSPD","GUST","MAX","MIN","PRCP","SNDP","FRSHTT")
 facts=[f"{k}: {item[k]}" for k in fields if item.get(k) not in (None,"","9999.9","999.9")]
 content="\n".join([f"Station: {station}",f"Station name: {name}",f"Observation date: {date}",f"Latitude: {_clean(item.get('LATITUDE'),30)}",f"Longitude: {_clean(item.get('LONGITUDE'),30)}",*facts])
 h=hashlib.sha256(("noaa:"+external).encode()).hexdigest()[:32]
 r=KnowledgeRecord(record_id="noaa-"+h,title=f"NOAA daily weather {name or station} {date}",domain="shared",content=content,source_class="official",source_title=f"NCEI Global Summary of the Day {external}",publisher="NOAA National Centers for Environmental Information",license_id="NOAA-source-and-contributor-rights-review-required",canonical_url="https://www.ncei.noaa.gov/access/services/data/v1?"+urlencode({"dataset":"global-summary-of-the-day","stations":station,"startDate":date,"endDate":date,"format":"json"}),published_at=date,retrieved_at=stamp or _now(),language="en",kind="reference",tags=("noaa","weather","climate-observation"),status="draft",sensitivity="public",license_reviewed=False)
 r.validate();return r
def iter_records(station,limit,start_date,end_date):
 if not station.strip():raise ValueError("--query must contain one or more NCEI station IDs")
 if not re.fullmatch(r"\d{4}-\d{2}-\d{2}",start_date) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}",end_date) or start_date>end_date:raise ValueError("valid start/end dates are required")
 url="https://www.ncei.noaa.gov/access/services/data/v1?"+urlencode({"dataset":"global-summary-of-the-day","stations":station,"startDate":start_date,"endDate":end_date,"format":"json","includeStationName":"true","units":"metric"})
 if urlsplit(url).hostname!=HOST:raise RuntimeError("NCEI source host rejected")
 with urlopen(Request(url,headers={"Accept":"application/json","User-Agent":"BEAN-LYF-knowledge-harvester/1.0"}),timeout=120) as resp:
  if urlsplit(resp.geturl()).hostname!=HOST:raise RuntimeError("NCEI redirect rejected")
  body=resp.read(50*1024*1024+1)
 if len(body)>50*1024*1024:raise RuntimeError("NCEI response over 50 MiB")
 rows=json.loads(body.decode("utf-8"))
 if not isinstance(rows,list):raise RuntimeError("NCEI JSON result is not an array")
 stamp=_now()
 for item in rows[:limit]:
  record=parse_item(item,stamp)
  if record:yield record
def main(argv=None):
 p=argparse.ArgumentParser(description="Import NOAA daily climate observations")
 p.add_argument("--query",required=True,help="NCEI station ID, or comma-separated station IDs")
 p.add_argument("--start-date",required=True);p.add_argument("--end-date",required=True)
 p.add_argument("--limit",type=int,default=5000);p.add_argument("--db",default="data/knowledge/knowledge.sqlite3")
 a=p.parse_args(argv)
 if not 1<=a.limit<=LIMIT:p.error("--limit must be 1..5000")
 store=KnowledgeStore(a.db);n=0;b=[]
 try:
  for r in iter_records(a.query,a.limit,a.start_date,a.end_date):
   b.append(r)
   if len(b)>=250:n+=store.add_records(b,batch_limit=250);b=[]
  if b:n+=store.add_records(b,batch_limit=250)
  print(json.dumps({"source":"noaa","records_stored":n,"status":"draft","database":store.stats()},indent=2))
 finally:store.close()
 return 0
if __name__=="__main__":raise SystemExit(main())
