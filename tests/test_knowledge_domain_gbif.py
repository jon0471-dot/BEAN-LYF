import unittest
from bean_ai.knowledge_domain_gbif import parse_item

class KnowledgeDomainParserTests(unittest.TestCase):
    def test_gbif_parser_preserves_per_occurrence_license_and_avoids_coordinates(self):
     r=parse_item({"key":987,"scientificName":"Panthera leo","kingdom":"Animalia","class":"Mammalia","country":"Kenya","year":2022,"basisOfRecord":"HUMAN_OBSERVATION","license":"CC_BY_4_0","decimalLatitude":-1.2,"decimalLongitude":36.8})
     assert r is not None and r.status=="draft"
     assert r.license_id=="CC_BY_4_0"
     assert "decimalLatitude" not in r.content

