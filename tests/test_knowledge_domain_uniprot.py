from bean_ai.knowledge_domain_uniprot import parse_item

def test_uniprot_parser_extracts_protein_and_organism():
 r=parse_item({"primaryAccession":"P12345","uniProtkbId":"ABC_HUMAN","proteinDescription":{"recommendedName":{"fullName":{"value":"Example protein"}}},"organism":{"scientificName":"Homo sapiens","taxonId":9606},"sequence":{"length":321},"genes":[{"geneName":{"value":"ABC"}}],"comments":[{"commentType":"FUNCTION","texts":[{"value":"Catalyses an example reaction."}]}]})
 assert r is not None and r.status=="draft"
 assert "Homo sapiens" in r.content and "Catalyses" in r.content
