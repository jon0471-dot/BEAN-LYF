import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from tools.summarize_frames import summarize


class FrameSummaryTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.path = Path(self.tmp.name) / 'frames.csv'

    def write(self, content):
        self.path.write_text(content, encoding='utf-8')

    def test_constant_frames(self):
        self.write('frame_ms\n' + '20\n' * 100)
        result = summarize(self.path)
        self.assertEqual(result['frames'], 100)
        self.assertEqual(result['sampled_seconds'], 2)
        self.assertEqual(result['average_fps'], 50)
        self.assertEqual(result['one_percent_low_fps'], 50)

    def test_slowest_one_percent_is_mean_of_frame_times_not_fps(self):
        self.write('frame_ms\n' + '10\n' * 198 + '20\n40\n')
        result = summarize(self.path)
        self.assertEqual(result['slowest_frame_count'], 2)
        self.assertAlmostEqual(result['one_percent_low_fps'], 1000 / 30)
        self.assertAlmostEqual(result['average_fps'], 200000 / 2040)
        self.assertEqual(result['max_frame_ms'], 40)

    def test_partial_percent_rounds_up_and_single_frame(self):
        self.write('frame_ms\n' + '10\n' * 100 + '50\n')
        self.assertEqual(summarize(self.path)['slowest_frame_count'], 2)
        self.write('frame_ms\n40\n')
        self.assertEqual(summarize(self.path)['one_percent_low_fps'], 25)

    def test_invalid_inputs_rejected(self):
        for content in ('', 'other\n1\n', 'frame_ms,frame_ms\n1,2\n', 'frame_ms\n',
                        'frame_ms\n0\n', 'frame_ms\n-1\n', 'frame_ms\nnan\n',
                        'frame_ms\ninf\n', 'frame_ms\nnope\n', 'frame_ms\n60001\n',
                        'frame_ms\n1,2\n', 'frame_ms,other\n1\n'):
            with self.subTest(content=content):
                self.write(content)
                with self.assertRaises(ValueError):
                    summarize(self.path)

    def test_extra_columns_and_bom_supported(self):
        self.write('\ufeffframe_ms,frame\n16,1\n')
        self.assertEqual(summarize(self.path)['frames'], 1)

    def test_cli_success_and_failure(self):
        script = Path(__file__).resolve().parents[1] / 'tools' / 'summarize_frames.py'
        self.write('frame_ms\n25\n')
        ok = subprocess.run([sys.executable, str(script), str(self.path)], capture_output=True, text=True)
        self.assertEqual(ok.returncode, 0)
        self.assertEqual(json.loads(ok.stdout)['average_fps'], 40)
        self.write('frame_ms\n-1\n')
        error = subprocess.run([sys.executable, str(script), str(self.path)], capture_output=True, text=True)
        self.assertEqual(error.returncode, 2)
        self.assertIn('row 2', error.stderr)
        self.assertEqual(error.stdout, '')


if __name__ == '__main__':
    unittest.main()
