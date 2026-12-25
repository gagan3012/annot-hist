"""Local PPC embedding store. Portable draw indexes keep their original row order."""
from pathlib import Path
import base64
import hashlib
import json
import sqlite3
import sys
from contextlib import closing

WIDTH = 384
DEFAULT = Path('dist/full-ppc/vectors.sqlite3')


def connect(path=DEFAULT):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(path, timeout=30)
    db.execute("""CREATE TABLE IF NOT EXISTS embeddings (
        key BLOB PRIMARY KEY CHECK(length(key)=32),
        language TEXT NOT NULL, kind TEXT NOT NULL,
        vector BLOB NOT NULL CHECK(length(vector)=384)
    ) WITHOUT ROWID""")
    return db


def sentences(pool):
    return [r['text']+' '+r['before'][-90:]+' '+r['after'][:90] for r in pool]


def vectors(db, model, revision, lang, texts, encode=None, *, rows=None, saved=None):
    """Read by source position and exact model input. Only encode cache misses."""
    if rows is not None and len(rows) != len(texts):
        raise ValueError('PPC rows and inputs differ in length')
    if saved is not None and len(saved) != WIDTH*len(texts):
        raise ValueError('Invalid PPC embedding length')
    kind = 'query' if rows is None else 'sentence'
    keys = []
    for i, text in enumerate(texts):
        row = None if rows is None else rows[i]
        source = None if row is None else [row['shard'], row.get('fileRow', row['row']), row['id']]
        identity = ['int8-384-v1', model, revision, lang, kind, source, text]
        keys.append(hashlib.sha256(json.dumps(identity, ensure_ascii=False).encode()).digest())
    def lookup(ids):
        found = {}
        for start in range(0, len(ids), 400):
            part = ids[start:start+400]
            sql = 'SELECT key,vector FROM embeddings WHERE key IN ('+','.join('?' for _ in part)+')'
            found.update(db.execute(sql, part))
        return found

    found = lookup(list(dict.fromkeys(keys)))
    if saved is not None:
        # Quantized inference can vary with batch composition. Preserve the
        # archived bytes for that draw without replacing a prior cache entry.
        values = {k:saved[i*WIDTH:(i+1)*WIDTH] for i,k in enumerate(keys) if k not in found}
    else:
        missing = {k:text for k,text in zip(keys,texts) if k not in found}
        if missing and encode is None:
            raise LookupError(f'{len(missing)} embeddings missing')
        values = {}
        if missing:
            blob = base64.b64decode(encode(list(missing.values())), validate=True)
            if len(blob) != WIDTH*len(missing):
                raise ValueError('Encoder returned invalid PPC vector dimensions')
            values = {k:blob[i*WIDTH:(i+1)*WIDTH] for i,k in enumerate(missing)}
    if values:
        with db:
            db.executemany('INSERT INTO embeddings VALUES (?,?,?,?) ON CONFLICT(key) DO NOTHING',
                           ((key,lang,kind,v) for key,v in values.items()))
        # Read the winning values if another process inserted the same keys.
        if saved is None:
            found.update(lookup(list(values)))
    return saved if saved is not None else b''.join(found[k] for k in keys)


def draw_vectors(db, lang, pool, record, encode=None, saved=None):
    queries = record['queries']
    args = db, record['model'], record['revision'], lang
    split = len(queries)*WIDTH
    q = vectors(*args, queries, encode, saved=None if saved is None else saved[:split])
    data = vectors(*args, sentences(pool), encode, rows=pool,
                   saved=None if saved is None else saved[split:])
    return base64.b64encode(q+data).decode()


def import_draw(db, folder):
    indexes = sorted(folder.glob('index-??.json'))
    if not indexes:
        raise FileNotFoundError(f'No PPC indexes in {folder}')
    for path in indexes:
        lang = path.stem[-2:]
        payload = (folder/f'ppc-{lang}.json').read_bytes()
        data = json.loads(payload)
        record = json.loads(path.read_bytes())
        if lang != data['language'] or hashlib.sha256(payload).hexdigest() != record['digest']:
            raise ValueError(f'Stale or mismatched PPC index: {path}')
        raw = base64.b64decode(record['vectors'], validate=True)
        draw_vectors(db, lang, data['pool'], record, saved=raw)
        same = draw_vectors(db, lang, data['pool'], record) == record['vectors']
        print(lang, len(data['pool']), 'byte-identical' if same else 'archived batch variants preserved in original index')


if __name__ == '__main__':
    with closing(connect()) as db:
        for arg in sys.argv[1:] or ['dist/full-ppc/draw-2027-2000']:
            import_draw(db, Path(arg))
        print(DEFAULT, db.execute('SELECT count(*) FROM embeddings').fetchone()[0], 'vectors')
