import unittest
from bean_ai.knowledge_domain_archiveorg import parse_item

class KnowledgeDomainParserTests(unittest.TestCase):
    def test_archive_org_parser_preserves_license_url(self):
     r=parse_item({"identifier":"example-item","title":"Example digitized collection","creator":["Ada Example"],"date":"1930","mediatype":"texts","licenseurl":"https://creativecommons.org/publicdomain/mark/1.0/"})
     assert r is not None and r.status=="draft"
     assert "https://creativecommons.org/publicdomain/mark/1.0/" in r.content
     assert r.canonical_url.endswith("/example-item")
     self.assertEqual(r.published_at, "1930-01-01")
