"""Validate routing, scene constraints and generated-markup boundaries without mocks."""
import threading
import unittest
from bean import agent, design, parts, webpage
from bean.desktop import DesktopSession, DesktopError


class Planning(unittest.TestCase):
    def test_only_explicit_steps_and_preflight_entire_chain(self):
        chain = agent.desktop_steps("Open Calculator, then press 7 in Calculator then inspect Calculator.")
        self.assertEqual(chain,[("calculator","open",""),("calculator","click","7"),("calculator","inspect","")])
        with self.assertRaises(DesktopError):
            agent.desktop_steps("Open Calculator then send my files")
        with self.assertRaises(DesktopError):
            agent.desktop_steps("Close Notepad then open Calculator")
        # A typed payload must remain literal even if it resembles another action.
        self.assertEqual(agent.desktop_steps("Type in Notepad: hi then open Calculator"),
                         [("notepad","type","hi then open Calculator")])
        s = DesktopSession()
        with self.assertRaises(DesktopError):
            agent._run_desktop(chain,s,s.epoch,threading.Event(),print)
        self.assertEqual(s.allowed,())

    def test_corrected_shapes_and_safe_values(self):
        self.assertEqual(design.explicit_features("mint robot with a gold crown, red scarf and blue eyes"),
                         dict(color="#74d7b7",accent="#e85444",eyes="#629edb",robot=True,scarf=True))
        self.assertEqual(design.explicit_features("four arms and three legs, no scarf")["arms"],4)
        self.assertFalse(design.explicit_features("four arms and three legs, no scarf")["scarf"])
        item = dict(parent="Head",shape="sphere",position=[-999,0,0],size=[1000,-80,50],
                    rotation=[0,0,0],name="test",color="../../../secret")
        parsed = parts.sanitize([item])[0]
        self.assertEqual(parsed["color"],"accent")
        self.assertEqual(parsed["size"],[2.1,0.03,0.5])
        with self.assertRaises(ValueError):
            parts.sanitize([{**item,"shape":"script"}])

    def test_generated_copy_can_never_define_markup(self):
        document = webpage.page(dict.fromkeys(webpage.FIELDS,'<iframe src="file:///x"></iframe><script>go()</script>'))
        check = webpage.PageCheck()
        check.feed(document)
        self.assertNotIn("script",check.tags)
        self.assertEqual(check.tags.count("article"),3)
        self.assertNotIn("<iframe",document)
        with self.assertRaises(ValueError):
            check.feed('<a href="https://example.com/">external</a>')

    def test_requested_activities(self):
        self.assertEqual(agent.plan("Build a website for a ceramic workshop."),["website"])
        self.assertEqual(agent.plan("Don't generate an image"),[])
        self.assertEqual(set(agent.plan("Generate a 3D model, voice, sound and video")),
                         {"model","voice","sound","video"})
        self.assertEqual(agent.plan("படம் உருவாக்கு"),["image"])
        self.assertEqual(agent.plan("चित्र बनाओ"),["image"])

    def test_standalone_object_branch_and_geometry_repair(self):
        self.assertEqual(agent.model_kind("Create a 3D lighthouse."),"object")
        self.assertEqual(agent.model_kind("Can you create a 3D dragon?"),"character")
        self.assertEqual(agent.model_kind("Export a 3D model of yourself."),"self")
        solids = [{"name":label,"shape":"cylinder","size":[0.7,0.1,0.7],
                   "position":[0,0,0],"mirror":False} for label in ("roof","base","tower")]
        result = parts.fit_object(solids)
        self.assertTrue(result["object_only"])
        self.assertGreater(solids[2]["position"][1],solids[1]["position"][1])
        self.assertGreater(solids[0]["position"][1],solids[2]["position"][1])
        self.assertGreater(solids[2]["size"][1],solids[2]["size"][0])
        self.assertEqual(solids[0]["shape"],"cone")
        self.assertTrue(result["repairs"])
