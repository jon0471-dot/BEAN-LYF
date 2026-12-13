import unittest
from bean_ai.knowledge_domain_usgs import parse_item

class KnowledgeDomainParserTests(unittest.TestCase):
    def test_usgs_parser_converts_event_time_and_keeps_public_event_metadata(self):
     r=parse_item({"id":"us7000abcd","properties":{"title":"M 5.0 - Example region","mag":5.0,"time":1704067200000,"place":"Example region","type":"earthquake","status":"reviewed","url":"https://earthquake.usgs.gov/earthquakes/eventpage/us7000abcd"},"geometry":{"coordinates":[0,0,12.5]}})
     assert r is not None and r.status=="draft"
     assert r.published_at=="2024-01-01"
     assert "Depth kilometres: 12.5" in r.content

