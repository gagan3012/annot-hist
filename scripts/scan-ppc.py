"""Scan every PPC row, constructing a source-covering, repeatable probability draw by physical shard."""
from pathlib import Path
from collections import Counter
import json, sys, time, subprocess, hashlib, argparse
import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.parquet as pq
import numpy as np
from concurrent.futures import ThreadPoolExecutor

root=Path('dist/full-ppc')
config=json.loads((root/'manifest.json').read_bytes())
files=[item['rfilename'] for item in config['siblings'] if item['rfilename'].endswith('.parquet')]
counts=Counter(f.split('/')[1] for f in files)
parser=argparse.ArgumentParser()
parser.add_argument('--seed',type=int,default=2027)
parser.add_argument('--per-language',type=int,default=2000)
parser.add_argument('--watch',action='store_true')
parser.add_argument('--workers',type=int,default=4)
parser.add_argument('--request',action='store_true')
args=parser.parse_args()
request={}
if args.request:
    request=json.loads(sys.stdin.buffer.read())
    language=request['language']
    if language not in counts: raise ValueError('Invalid PPC language')
    files=[f for f in files if f.split('/')[1]==language]
    args.seed=int(request['seed'])
    args.per_language=int(request['budget'])
    if not 1<=args.per_language<=20000 or not 0<=args.seed<=4294967295 or not 1<=int(request['cap'])<=50:
        raise ValueError('Invalid corpus draw size or seed')
    counts=Counter({language:len(files)})
    args.workers=3
assert 0<args.per_language<=100000 and args.seed>=0
run=root/f'draw-{args.seed}-{args.per_language}'
if request:
    run=root/('query-'+hashlib.sha256(json.dumps(request,sort_keys=True).encode()+config['sha'].encode()).hexdigest())
run.mkdir(exist_ok=True)
def save(path,obj):
    tmp=path.with_suffix('.tmp')
    tmp.write_text(json.dumps(obj,ensure_ascii=False,separators=(',',':')),encoding='utf8')
    tmp.replace(path)

def scan(name,lang):
    # Assign every record a seed-derived random priority. Keep a small oversample
    # for records which contain no eligible sentences. Never load a whole language.
    shard=pq.ParquetFile(root/name)
    budget=(args.per_language+counts[lang]-1)//counts[lang]
    capacity=max(150,budget*8)
    seed=int.from_bytes(hashlib.sha256(f'{args.seed}/{name}'.encode()).digest()[:8],'big')
    rng=np.random.default_rng(seed)
    rows=0
    eligible=0
    years=Counter()
    types=Counter()
    candidates=[]
    columns=['id','source','date','country','lang','doc_type','granularity','text','speaker','house','party']
    for b in shard.iter_batches(batch_size=8192,columns=columns):
        year=pc.utf8_slice_codeunits(b.column('date'),start=0,stop=4)
        for v in pc.value_counts(year).to_pylist(): years[v['values'] or 'unknown']+=v['counts']
        for v in pc.value_counts(b.column('doc_type')).to_pylist(): types[v['values'] or 'unknown']+=v['counts']
        ok=pc.and_(pc.greater_equal(pc.utf8_length(b.column('text')),55),pc.match_substring_regex(year,'^[0-9]{4}$'))
        if request:
            ok=pc.and_(ok,pc.and_(pc.greater_equal(year,str(int(request['from'])).zfill(4)),pc.less_equal(year,str(int(request['to'])).zfill(4))))
            for key in ['party','country','source','house','doc_type','granularity']:
                if request.get(key): ok=pc.and_(ok,pc.equal(b.column(key),request[key]))
        valid=np.flatnonzero(pc.fill_null(ok,False).to_numpy(zero_copy_only=False))
        eligible+=len(valid)
        priority=rng.random(len(b))
        if len(candidates)==capacity: valid=valid[priority[valid]<candidates[-1][0]]
        if len(valid)>capacity: valid=valid[np.argpartition(priority[valid],capacity-1)[:capacity]]
        if len(valid):
            subset=b.take(pa.array(valid)).to_pylist()
            candidates.extend((float(priority[i]),rows+int(i),r) for i,r in zip(valid,subset))
            candidates=sorted(candidates)[:capacity]
        rows+=len(b)
    assert rows==shard.metadata.num_rows
    records=[dict(r,shard=name,row=i) for _,i,r in candidates]
    job=dict(language=lang,seed=str(seed),budget=budget,records=records,cap=int(request.get('cap',1)))
    result=subprocess.run(['node','scripts/segment-ppc.cjs'],input=json.dumps(job,ensure_ascii=False).encode(),stdout=subprocess.PIPE,check=True)
    return dict(shard=name,rows=rows,eligible=eligible,years=years,types=types,budget=budget,pool=json.loads(result.stdout))

def process(name):
    path=run/(Path(name).stem+'.json')
    if path.exists(): return name
    if not (root/name).exists(): return None
    result=scan(name,name.split('/')[1])
    save(path,result)
    if not request: print(name,result['rows'],len(result['pool']),flush=True)
    return name

pending=set(files)
with ThreadPoolExecutor(args.workers) as workers:
    while pending:
        for name in workers.map(process,sorted(pending)):
            if name: pending.remove(name)
        if not pending or not args.watch: break
        time.sleep(8)
if pending: raise SystemExit(f'Incomplete corpus: {len(pending)} missing shards')
for lang in counts:
    offset=0
    pool=[]
    coverage=[]
    for name in sorted(f for f in files if f.split('/')[1]==lang):
        result=json.loads((run/(Path(name).stem+'.json')).read_bytes())
        selected=result.pop('pool')
        result['drawn']=len(selected)
        for r in selected:
            r['fileRow']=r['row']
            r['row']+=offset
        pool.extend(selected)
        offset+=result['rows']
        coverage.append(result)
    save(run/f'ppc-{lang}.json',dict(pool=pool,language=lang,revision=config['sha'],rows=offset,shards=coverage,seed=args.seed,budget=args.per_language))
    if not request: print(lang,offset,len(pool),flush=True)
    else:
        if not pool: raise ValueError('No eligible records for these filters.')
        import runpy, contextlib, base64
        from ppc_vectors import connect, draw_vectors
        indexfile=run/f'index-{lang}.json'
        digest=hashlib.sha256((run/f'ppc-{lang}.json').read_bytes()).hexdigest()
        with contextlib.redirect_stdout(sys.stderr), contextlib.closing(connect()) as db:
            lib=runpy.run_path('scripts/index-ppc.py')
            record=dict(model=lib['model'],revision=lib['revision'],queries=lib['queries'][lang],digest=digest)
            cached=json.loads(indexfile.read_bytes()) if indexfile.exists() else {}
            if all(cached.get(k)==v for k,v in record.items()):
                draw_vectors(db,lang,pool,record,saved=base64.b64decode(cached['vectors'],validate=True))
            else:
                record['vectors']=draw_vectors(db,lang,pool,record,lib['embed'])
                save(indexfile,record)
        print(run.name)
