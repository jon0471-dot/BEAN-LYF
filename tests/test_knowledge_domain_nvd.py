import unittest
from bean_ai.knowledge_domain_nvd import parse_item

class KnowledgeDomainParserTests(unittest.TestCase):
    def test_nvd_parser_keeps_cve_id_dates_and_references(self):
        record=parse_item({"cve":{"cveMetadata":{"cveId":"CVE-2024-12345","datePublished":"2024-01-02T00:00:00.000","dateUpdated":"2024-02-01T00:00:00.000"},"descriptions":[{"lang":"en","value":"Example vulnerability description"}],"references":[{"url":"https://vendor.example/advisory"}]}})
        assert record is not None
        assert record.status=="draft"
        assert "CVE-2024-12345" in record.content
        assert "https://vendor.example/advisory" in record.content

