import unittest
from bean_ai.knowledge_domain_stackexchange import parse_item

class KnowledgeDomainParserTests(unittest.TestCase):
    def test_stackexchange_preserves_author_attribution_and_license(self):
        record=parse_item({"question_id":123,"title":"How does a Python iterator work?","tags":["python","iterator"],"score":10,"is_answered":True,"view_count":500,"link":"https://stackoverflow.com/questions/123","content_license":"CC BY-SA 4.0","owner":{"display_name":"Ada","link":"https://stackoverflow.com/users/1/ada"}})
        assert record is not None
        assert record.status=="draft"
        assert "https://stackoverflow.com/users/1/ada" in record.content
        assert record.license_id=="CC BY-SA 4.0"

