import unittest
from bean_ai.knowledge_domain_crossref import parse_item

class KnowledgeDomainParserTests(unittest.TestCase):
    def test_crossref_metadata_parser_does_not_copy_abstract(self):
        record = parse_item({
            "DOI":"10.1234/demo","title":["Research on knowledge"],
            "publisher":"Example Press","type":"journal-article",
            "published":{"date-parts":[[2024,5,2]]},
            "author":[{"given":"Ada","family":"Lovelace"}],
            "abstract":"This text must remain excluded."
        })
        assert record is not None
        assert record.status == "draft"
        assert record.license_id == "CC0-1.0"
        assert "Ada Lovelace" in record.content
        assert "must remain excluded" not in record.content

