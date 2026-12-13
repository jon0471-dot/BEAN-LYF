import unittest
from bean_ai.knowledge_domain_pubchem import parse_item

class KnowledgeDomainParserTests(unittest.TestCase):
    def test_pubchem_parser_uses_stable_cid_and_chemical_properties(self):
     r=parse_item({"CID":2244,"Title":"Caffeine","MolecularFormula":"C8H10N4O2","MolecularWeight":"194.19","IUPACName":"1,3,7-trimethylpurine-2,6-dione","ConnectivitySMILES":"Cn1c(=O)c2c(ncn2C)n(C)c1=O"})
     assert r is not None and r.status=="draft"
     assert "C8H10N4O2" in r.content and r.canonical_url.endswith("/2244")

