import unittest
from bean_ai.knowledge_domain_europepmc import parse_item

class KnowledgeDomainParserTests(unittest.TestCase):
    def test_europepmc_parser_stores_metadata_not_abstract(self):
        record = parse_item({
            "id":"123456","pmid":"123456","title":"A biomedical study",
            "authorString":"Example A; Example B","pubYear":"2024","doi":"10.1000/test",
            "abstractText":"copyrighted abstract omitted"
        })
        assert record is not None
        assert record.status == "draft"
        assert "A biomedical study" in record.content
        assert "copyrighted abstract" not in record.content

