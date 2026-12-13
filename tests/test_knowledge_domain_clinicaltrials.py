import unittest
from bean_ai.knowledge_domain_clinicaltrials import parse_item

class KnowledgeDomainParserTests(unittest.TestCase):
    def test_clinicaltrials_parser_uses_registry_metadata_only(self):
        record=parse_item({"protocolSection":{
          "identificationModule":{"nctId":"NCT00000001","briefTitle":"Example clinical study"},
          "statusModule":{"overallStatus":"RECRUITING","studyFirstSubmitDate":"2024-04-01"},
          "designModule":{"studyType":"INTERVENTIONAL","phases":["PHASE2"]},
          "conditionsModule":{"conditions":["Condition A"]},
          "sponsorCollaboratorsModule":{"leadSponsor":{"name":"Example University"}}
        }})
        assert record is not None
        assert record.status=="draft"
        assert "RECRUITING" in record.content
        assert "Example University" in record.content

