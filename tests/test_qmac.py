"""Optional tensor regression suite. Run in the QMAC environment."""
import base64
import unittest
import importlib.util


@unittest.skipUnless(importlib.util.find_spec('torch') and importlib.util.find_spec('optuna'), 'Optional QMAC runtime')
class TensorSelection(unittest.TestCase):
    def test_baselines_checkpoint_and_tuning(self):
        import numpy as np
        from scripts.qmac import optimize
        vectors = np.random.default_rng(9).normal(size=(24, 8)).astype('<f4')
        job = dict(
            k=5, device='cpu', trials=2,
            cfg=dict(lr=6.8755e-4, quality=14.1393, reg=4.1548e-7, epsilon=1e-8,
                     batch=8, seed=27, steps=8),
            vectors=base64.b64encode(vectors.tobytes()).decode(),
            items=[dict(doc=i, docCap=1, speaker=i%9+1, speakerCap=1,
                        stratum=str(i%2), quality=(i+1)/24) for i in range(24)])
        a = optimize(job)
        self.assertEqual(a, optimize(job))
        self.assertEqual(len(a['audit']['baseline']), 5)
        self.assertEqual(len({p['i']%9 for p in a['picks']}), 5)
        self.assertIn(a['audit']['bestTrial'], (0, 1))
        self.assertLessEqual(a['audit']['bestStep'], 8)
        job.update(trials=0)
        job['cfg']['steps'] = 1024
        b = optimize(job)
        self.assertEqual(b['audit']['steps'], min(b['audit']['bestStep']+128, 1024))
        job['cfg']['steps'] = b['audit']['bestStep']
        self.assertEqual(optimize(job)['picks'], b['picks'])
