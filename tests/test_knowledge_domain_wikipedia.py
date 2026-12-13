import unittest
from bean_ai.knowledge_domain_wikipedia import _clean_markup,parse_page,NS
import xml.etree.ElementTree as ET

class KnowledgeDomainParserTests(unittest.TestCase):
    def test_wikipedia_markup_cleaner_keeps_text_and_removes_templates_refs(self):
     text=_clean_markup("== Heading == {{stub}} A [[Knowledge|useful concept]]<ref>citation</ref> and ''emphasis''.")
     assert "useful concept" in text and "citation" not in text and "stub" not in text

    def test_wikipedia_page_parser_records_revision_and_license_attribution(self):
     xml=f'''<page xmlns="http://www.mediawiki.org/xml/export-0.11/"><title>Example article</title><ns>0</ns><revision><id>123</id><timestamp>2024-01-01T00:00:00Z</timestamp><text>This is a sufficiently long encyclopedic sample paragraph about a general subject. It includes enough detail for a knowledge record and preserves provenance from the source revision.</text></revision></page>'''
     r=parse_page(ET.fromstring(xml))
     assert r is not None and r.status=="draft"
     assert "revision: 123" in r.content and "CC BY-SA 4.0" in r.content

