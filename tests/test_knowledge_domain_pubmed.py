import unittest
from bean_ai.knowledge_domain_pubmed import parse_item

class KnowledgeDomainParserTests(unittest.TestCase):
    def test_pubmed_parser_excludes_abstract_and_keeps_doi(self):
     r=parse_item({"uid":"12345","title":"A sample biomedical paper","authors":[{"name":"Ada Example"}],"fulljournalname":"Example Journal","pubdate":"2024 Jan","articleids":[{"idtype":"doi","value":"10.1234/demo"}],"pubtype":["Journal Article"],"elocationid":"Abstract must not be copied"})
     assert r is not None and r.status=="draft"
     assert "10.1234/demo" in r.content
     assert "Abstract must not be copied" not in r.content

