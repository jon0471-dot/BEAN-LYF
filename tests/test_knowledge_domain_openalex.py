import unittest
from bean_ai.knowledge_domain_openalex import parse_item

class KnowledgeDomainParserTests(unittest.TestCase):
    def test_openalex_metadata_parser_excludes_abstracts(self):
        record = parse_item({
            "id":"https://openalex.org/W123","display_name":"Example research work",
            "doi":"https://doi.org/10.1234/example","publication_year":2025,
            "type":"article","language":"en","cited_by_count":7,
            "authorships":[{"author":{"display_name":"Ada Example"}}],
            "primary_location":{"source":{"display_name":"Journal of Examples"}},
            "abstract_inverted_index":{"copyrighted":"abstract must not be copied"}
        }, "2026-12-13T00:00:00+00:00")
        assert record is not None
        assert record.status == "draft"
        assert record.license_id == "CC0-1.0"
        assert "Ada Example" in record.content
        assert "copyrighted" not in record.content

