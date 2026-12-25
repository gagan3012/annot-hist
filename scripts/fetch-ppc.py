"""Download immutable PPC shards with resumable per-file validation."""
from pathlib import Path
import subprocess, json, concurrent.futures, time, os, hashlib, re
from collections import defaultdict

ROOT=Path('dist/full-ppc')
ROOT.mkdir(exist_ok=True,parents=True)
REV='ca14d7aa8fb08f51171dff014e82b3570bcf48c6'
def fetch(filename,url):
    dst=ROOT/filename
    dst.parent.mkdir(exist_ok=True,parents=True)
    if dst.exists(): return
    tmp=dst.with_suffix('.partial')
    hdr=dst.with_suffix('.headers')
    try:
        subprocess.run(['curl.exe' if os.name=='nt' else 'curl','-fsSL','--connect-timeout','20','--max-time','300','--retry','4','--retry-all-errors','-D',str(hdr),'-o',str(tmp),url],check=True)
        if filename.endswith('.parquet'):
            match=re.search(r'(?im)^x-linked-etag:\s*"?([a-f0-9]{64})',hdr.read_text())
            if match:
                digest=hashlib.sha256()
                with tmp.open('rb') as f:
                    for chunk in iter(lambda:f.read(1048576),b''): digest.update(chunk)
                if digest.hexdigest()!=match[1]: raise ValueError('Checksum mismatch')
            import pyarrow.parquet as pq
            pq.ParquetFile(tmp).metadata
        tmp.replace(dst)
    finally:
        hdr.unlink(missing_ok=True)

def manifest():
    fetch('manifest.json','https://huggingface.co/api/datasets/gagan3012/ppc/revision/'+REV)
    repo=json.loads((ROOT/'manifest.json').read_bytes())
    assert repo['sha']==REV
    return [r['rfilename'] for r in repo['siblings'] if r['rfilename'].endswith('.parquet')]

if __name__=='__main__':
    sources=defaultdict(list)
    for f in manifest(): sources[f.rsplit('-',1)[0]].append(f)
    files=[v[i] for i in range(max(map(len,sources.values()))) for v in sources.values() if i<len(v)]
    def work(filename):
        try:
            fetch(filename,'https://huggingface.co/datasets/gagan3012/ppc/resolve/'+REV+'/'+filename)
            return True
        except Exception as e:
            print('Failed',filename,str(e)[:100],flush=True)
            return False
    with concurrent.futures.ThreadPoolExecutor(5) as executor:
        results=[]
        for ok in executor.map(work,files):
            results.append(ok)
            if len(results)%10==0: print(sum(results),'of',len(files),flush=True)
    if not all(results): raise SystemExit('Incomplete download. Re-run to retry missing shards.')
