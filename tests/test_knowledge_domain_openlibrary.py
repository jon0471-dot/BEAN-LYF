import unittest
from bean_ai.knowledge_domain_openlibrary import parse_dump_line

class KnowledgeDomainParserTests(unittest.TestCase):
    def test_openlibrary_dump_parser_reads_work_record_and_revision(self):
     line='/type/work\t/works/OL123W\t4\t2024-01-01T00:00:00.000000\t{"title":"Example book","authors":[{"author":{"key":"/authors/OL1A"}}],"first_publish_year":1949,"subjects":["Fiction","History"]}\n'
     r=parse_dump_line(line)
     assert r is not None and r.status=="draft"
     assert r.canonical_url=="https://openlibrary.org/works/OL123W"
     assert "Fiction" in r.content

