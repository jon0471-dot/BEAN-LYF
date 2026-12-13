import unittest
from bean_ai.knowledge_domain_noaa import parse_item

class KnowledgeDomainParserTests(unittest.TestCase):
    def test_noaa_parser_maps_observation_fields_to_a_draft_record(self):
     r=parse_item({"STATION":"USW00094728","DATE":"2024-06-01","NAME":"NEW YORK CENTRAL PARK","LATITUDE":"40.78","LONGITUDE":"-73.97","TEMP":"22.1","MAX":"29.0","MIN":"17.0","PRCP":"0.0"})
     assert r is not None and r.status=="draft"
     assert r.published_at=="2024-06-01"
     assert "TEMP: 22.1" in r.content

