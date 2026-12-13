import unittest
import xml.etree.ElementTree as ET
from bean_ai.knowledge_domain_arxiv import parse_entry

class KnowledgeDomainParserTests(unittest.TestCase):
    def test_arxiv_metadata_omits_abstract(self):
        xml='''<entry xmlns="http://www.w3.org/2005/Atom"><id>https://arxiv.org/abs/2401.12345</id><title>Example paper</title><summary>Abstract not copied</summary><published>2024-01-01T00:00:00Z</published><author><name>Ada Example</name></author><category term="cs.AI"/></entry>'''
        record=parse_entry(ET.fromstring(xml))
        assert record is not None and record.status=="draft"
        assert "Ada Example" in record.content
        assert "Abstract not copied" not in record.content

