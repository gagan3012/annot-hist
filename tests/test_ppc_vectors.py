import base64
import sys
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
from ppc_vectors import connect, vectors, sentences


class VectorStoreTests(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name) / 'vectors.sqlite3'
        self.db = connect(self.path)
        self.addCleanup(self.db.close)

    def test_reopen_reorder_and_new_inputs(self):
        calls = []

        def encode(texts):
            calls.append(texts)
            return base64.b64encode(b''.join(t.encode()[:1]*384 for t in texts))

        args = ('model', 'v1', 'de')
        vectors(self.db, *args, ['apple', 'banana'], encode)
        db = connect(self.path)
        self.addCleanup(db.close)
        out = vectors(db, *args, ['banana', 'apple', 'cherry', 'apple'], encode)
        self.assertEqual(out, b'b'*384+b'a'*384+b'c'*384+b'a'*384)
        self.assertEqual(calls, [['apple', 'banana'], ['cherry']])
        with self.assertRaises(LookupError):
            vectors(db, 'model', 'v2', 'de', ['apple'])
        with self.assertRaises(LookupError):
            vectors(db, 'model', 'v1', 'en', ['apple'])

    def test_position_and_context(self):
        row = dict(shard='a', row=3, id='s', text='sentence', before='', after='')
        rows = [row, dict(row, row=4)]
        args = self.db, 'model', 'v1', 'de'
        vectors(*args, sentences(rows), rows=rows, saved=b'a'*384+b'b'*384)
        shifted = [dict(row, row=80, fileRow=3)]
        self.assertEqual(vectors(*args, sentences(shifted), rows=shifted), b'a'*384)
        shifted[0]['before'] = 'new'
        with self.assertRaises(LookupError):
            vectors(*args, sentences(shifted), rows=shifted)
        with self.assertRaises(ValueError):
            vectors(*args, ['bad'], saved=b'x')


if __name__ == '__main__':
    unittest.main()
