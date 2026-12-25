"""Embed each sampled record once, then assemble indexes aligned to corpus draws."""
from pathlib import Path
import sys, json, runpy, time, base64, hashlib

from ppc_vectors import connect, sentences, vectors
db=connect()
lib=runpy.run_path(str(Path(__file__).with_name('index-ppc.py')))
model, revision, queries, embed = (lib[k] for k in ['model','revision','queries','embed'])
run=Path(sys.argv[1] if len(sys.argv)>1 else 'dist/full-ppc/draw-2027-2000')
cache=run/'vectors'
cache.mkdir(exist_ok=True)
languages={Path(r['rfilename']).stem:r['rfilename'].split('/')[1] for r in json.loads((run.parent/'manifest.json').read_bytes())['siblings'] if r['rfilename'].endswith('.parquet')}
files=list(languages)
def write(path,data):
    tmp=path.with_suffix('.tmp')
    tmp.write_bytes(data)
    tmp.replace(path)

pending=set(files)
while pending:
    for name in sorted(pending):
        path=run/(name+'.json')
        if not path.exists(): continue
        payload=path.read_bytes()
        token=hashlib.sha256(payload+revision.encode()).hexdigest()
        out=cache/(name+'.bin')
        pool=json.loads(payload)['pool']
        lang=languages[name]
        old=out.read_bytes() if out.exists() else b''
        cached=old[64:] if old[:64]==token.encode() and len(old)==64+384*len(pool) else None
        blob=vectors(db,model,revision,lang,sentences(pool),embed,rows=pool,saved=cached)
        if cached is None:
            write(out,token.encode()+blob)
        pending.remove(name)
    if pending:
        if '--watch' not in sys.argv: raise SystemExit('Run scan-ppc.py first.')
        time.sleep(5)

for lang in queries:
    path=run/f'ppc-{lang}.json'
    while not path.exists() and '--watch' in sys.argv: time.sleep(3)
    payload=path.read_bytes()
    batch=json.loads(payload)
    parts=[vectors(db,model,revision,lang,queries[lang],embed)]
    for shard in batch['shards']:
        blob=(cache/(Path(shard['shard']).stem+'.bin')).read_bytes()[64:]
        assert len(blob)==shard['drawn']*384
        parts.append(blob)
    data=dict(model=model,revision=revision,digest=hashlib.sha256(payload).hexdigest(),queries=queries[lang],
              vectors=base64.b64encode(b''.join(parts)).decode())
    write(run/f'index-{lang}.json',json.dumps(data).encode())
    print(lang,len(batch['pool']),flush=True)
db.close()
