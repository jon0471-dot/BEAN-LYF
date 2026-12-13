import unittest
from bean_ai.knowledge_domain_zenodo import parse_item

class KnowledgeDomainParserTests(unittest.TestCase):
    def test_zenodo_parser_preserves_record_specific_license(self):
     r=parse_item({"id":1234,"metadata":{"title":"An open research dataset","creators":[{"name":"Ada Example"}],"publication_date":"2024-06-01","resource_type":{"type":"dataset"},"doi":"10.5281/zenodo.1234","license":{"id":"CC-BY-4.0"}},"links":{"html":"https://zenodo.org/records/1234"}})
     assert r is not None and r.status=="draft"
     assert r.license_id=="CC-BY-4.0"
     assert "Ada Example" in r.content

