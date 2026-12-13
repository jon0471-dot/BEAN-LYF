import unittest
from bean_ai.knowledge_domain_commons import parse_item

class KnowledgeDomainParserTests(unittest.TestCase):
    def test_commons_parser_keeps_attribution_and_per_file_license(self):
     r=parse_item({"pageid":22,"title":"File:Example.png","imageinfo":[{"mime":"image/png","extmetadata":{"LicenseShortName":{"value":"CC BY-SA 4.0"},"LicenseUrl":{"value":"https://creativecommons.org/licenses/by-sa/4.0/"},"Artist":{"value":"Example Artist"},"Attribution":{"value":"Example Artist / Wikimedia Commons"},"ImageDescription":{"value":"Example public artwork"}}}]})
     assert r is not None and r.status=="draft"
     assert "Example Artist" in r.content
     assert r.license_id=="CC BY-SA 4.0"

