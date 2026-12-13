import unittest
from bean_ai.knowledge_domain_loc import parse_item

class KnowledgeDomainParserTests(unittest.TestCase):
    def test_loc_parser_keeps_record_rights_statement(self):
     r=parse_item({"id":"https://www.loc.gov/item/2020123456/","title":"Historical photograph","contributor":["Example photographer"],"date":["1930"],"subject":["History"],"rights":"No known restrictions"})
     assert r is not None and r.status=="draft"
     assert "No known restrictions" in r.content
     assert r.license_id=="per-item-rights-statement-review-required"

