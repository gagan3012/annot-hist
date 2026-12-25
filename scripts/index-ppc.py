# Run from project root. Weights and derived vectors stay under dist/.
import base64, hashlib, json, os, sys, urllib.request
from pathlib import Path
import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer

model = 'Xenova/paraphrase-multilingual-MiniLM-L12-v2'
revision = '2c4055b12046f11709e9df2c122e59ffbdc2f900'
base = Path('dist/minilm')
base.mkdir(exist_ok=True, parents=True)
for filename in ['tokenizer.json', 'onnx/model_quantized.onnx']:
    path = base / Path(filename).name
    if not path.exists():
        tmp = path.with_suffix('.part')
        urllib.request.urlretrieve(f'https://huggingface.co/{model}/resolve/{revision}/{filename}', tmp)
        tmp.replace(path)

tok = Tokenizer.from_file(str(base / 'tokenizer.json'))
tok.enable_truncation(max_length=128)
tok.enable_padding(pad_id=tok.token_to_id('<pad>'), pad_token='<pad>')
opts = ort.SessionOptions()
opts.intra_op_num_threads = min(6, os.cpu_count() or 1)
session = ort.InferenceSession(str(base / 'model_quantized.onnx'), opts, providers=['CPUExecutionProvider'])
queries = {
    'de': ['Man wirft einer nicht genannten Gruppe vor, auf Kosten anderer zu leben.', 'Menschen werden nach Herkunft, Geschlecht, Religion oder sozialer Stellung beurteilt.', 'Allen Mitgliedern einer Gruppe wird dieselbe Eigenschaft zugeschrieben.', 'Eine Gruppe wird für Probleme verantwortlich gemacht oder von Rechten ausgeschlossen.', 'Der Redner widerspricht einem Vorurteil und fordert gleiche Rechte und Schutz.'],
    'en': ['An unnamed group is accused of benefiting at the expense of others.', 'People are judged by their origin, gender, religion or social class.', 'All members of a group are said to share a trait.', 'A community is blamed for problems or denied rights.', 'The speaker challenges a stereotype and argues for equal rights and protection.'],
    'it': ['Si insinua che un gruppo non nominato viva a spese degli altri.', 'Le persone sono giudicate per origine, genere, religione o classe sociale.', 'Si attribuisce una stessa caratteristica a tutti i membri di un gruppo.', 'Un gruppo viene incolpato dei problemi o privato di diritti.', 'Chi parla contesta un pregiudizio e chiede pari diritti e protezione.'],
    'pl': ['Sugeruje się, że pewna grupa żyje kosztem innych.', 'Ludzi ocenia się ze względu na pochodzenie, płeć, religię lub klasę społeczną.', 'Wszystkim członkom grupy przypisuje się tę samą cechę.', 'Grupę obwinia się za problemy lub pozbawia praw.', 'Mówca podważa stereotyp i domaga się równych praw i ochrony.'],
    'tr': ['Adı verilmeyen bir grubun başkalarının sırtından geçindiği ima ediliyor.', 'İnsanlar kökenlerine, cinsiyetlerine, dinlerine veya sosyal sınıflarına göre değerlendiriliyor.', 'Bir grubun tüm üyelerine aynı özellik atfediliyor.', 'Bir grup sorunlardan sorumlu tutuluyor veya haklarından mahrum bırakılıyor.', 'Konuşmacı bir önyargıya karşı çıkıyor ve eşit haklar ve koruma talep ediyor.']
}

def embed(texts):
    out = np.zeros((len(texts),384),dtype=np.int8)
    order = sorted(range(len(texts)),key=lambda i:len(texts[i]))
    for start in range(0,len(order),24):
        ids = order[start:start+24]
        encoded = tok.encode_batch([texts[i] for i in ids])
        fields = {'input_ids':'ids','attention_mask':'attention_mask','token_type_ids':'type_ids'}
        inputs = {f.name:np.array([getattr(t,fields[f.name]) for t in encoded],dtype=np.int64) for f in session.get_inputs()}
        hidden = session.run(None,inputs)[0]
        mask = inputs['attention_mask'][:,:,None]
        vec = (hidden*mask).sum(axis=1)/mask.sum(axis=1)
        out[ids] = np.rint(vec*127/np.maximum(abs(vec).max(axis=1,keepdims=True),1e-8)).astype(np.int8)
        if start%480==0: print(start,len(texts),flush=True)
    return base64.b64encode(out.tobytes()).decode()

if __name__=='__main__':
    for lang in sys.argv[1:] or ['tr','pl','en','it','de']:
        path = Path('dist/bundestag.json' if lang=='de' else f'dist/ppc-{lang}.json')
        data = json.loads(path.read_bytes())
        rows = data if lang=='de' else data['pool']
        texts = [r['text']+' '+r.get('before','')[-90:]+' '+r.get('after','')[:90] for r in rows]
        digest = hashlib.sha256(path.read_bytes()).hexdigest()
        target = Path(f'dist/index-{lang}.json')
        if target.exists():
            cached=json.loads(target.read_bytes())
            if cached['digest']==digest and cached['queries']==queries[lang] and cached['revision']==revision:
                continue
        print(lang,flush=True)
        record = dict(model=model,revision=revision,digest=digest,queries=queries[lang],vectors=embed(queries[lang]+texts))
        tmp = target.with_suffix('.tmp')
        tmp.write_text(json.dumps(record),encoding='utf-8')
        tmp.replace(target)
