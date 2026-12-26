"""Optional deterministic QMAC tensor engine. Receives vectors, quality and caps, no source text."""
import base64
import json
import math
import os
import sys

os.environ.setdefault("CUBLAS_WORKSPACE_CONFIG", ":4096:8")
import numpy as np
import torch


def project(items, order, k):
    groups = {}
    for i in order:
        groups.setdefault(items[i]["stratum"], []).append(i)
    docs, speakers, selected = {}, {}, []
    queues = [iter(group) for group in groups.values()]
    while len(selected) < k:
        before = len(selected)
        for queue in queues:
            for i in queue:
                row = items[i]
                doc, speaker = row["doc"], row["speaker"]
                if docs.get(doc, 0) >= row["docCap"]:
                    continue
                if speaker and speakers.get(speaker, 0) >= row["speakerCap"]:
                    continue
                selected.append(i)
                docs[doc] = docs.get(doc, 0) + 1
                speakers[speaker] = speakers.get(speaker, 0) + 1
                if len(selected) == k:
                    return selected
                break
        if len(selected) == before:
            raise ValueError("Insufficient candidates under the selected limits")


def optimize(job):
    items, k, cfg = job["items"], job["k"], job["cfg"]
    seed, eps, batch = cfg["seed"], cfg["epsilon"], cfg["batch"]
    torch.manual_seed(seed)
    torch.set_num_threads(min(6, os.cpu_count() or 1))
    torch.use_deterministic_algorithms(True)
    device = torch.device(job["device"])
    n = len(items)
    def tensor(values):
        return torch.as_tensor(values, device=device, dtype=torch.float32)
    quality = tensor([r["quality"] for r in items])
    if not (quality >= 0).all() or not quality.sum() > 0:
        raise ValueError("Text quality must be nonnegative with positive mean")
    x = tensor(np.frombuffer(base64.b64decode(job["vectors"]), dtype="<f4").copy().reshape(n, -1))
    x -= x.mean(dim=0)
    x /= x.norm(dim=1, keepdim=True) + eps
    subset = x[torch.randperm(n, device=device)[:max(2, n // 10)]]
    median = torch.quantile(torch.pdist(subset), .5).item()
    if not median > 0:
        raise ValueError("Zero median distance. Choose a more varied pool.")
    bands = [.25/median, .5/median, 1/median, 2/median, 4/median]
    # Generate frequencies once, independent of row batch size.
    waves = torch.randn((5, 1024, x.shape[1]), device=device) * tensor(bands)[:, None, None]
    features = torch.empty((n, 5, 1024, 2), device=device)
    for start in range(0, n, batch):
        phase = (x[start:start+batch] @ waves.flatten(0, 1).T).reshape(-1, 5, 1024)
        torch.cos(phase, out=features[start:start+batch, :, :, 0])
        torch.sin(phase, out=features[start:start+batch, :, :, 1])
    target = features.mean(0)
    def discrepancy(mean):
        return (mean-target).square().sum(-1).mean(-1)
    baseline, qrand = torch.zeros(5, device=device), torch.zeros((), device=device)
    for _ in range(128):
        ids = project(items, torch.randperm(n).tolist(), k)
        baseline += discrepancy(features[ids].mean(0))/128
        qrand += quality[ids].mean()/128
    matrix = features.view(n, -1)
    def hard(scores):
        return project(items, torch.argsort(scores, descending=True, stable=True).tolist(), k)
    def run(lr, weight, reg):
        logits = torch.full((n,), math.log(k/(n-k)), device=device, requires_grad=True)
        optimizer = torch.optim.Adam([logits], lr=lr)
        best = math.inf
        for step in range(1, cfg["steps"]+1):
            optimizer.zero_grad(set_to_none=True)
            scores = logits.sigmoid()
            mask = torch.zeros_like(scores)
            mask[hard(scores)] = 1
            z = scores + (mask-scores).detach()
            mean = (z @ matrix).view_as(target)/z.sum()
            cfd = (discrepancy(mean)/(baseline+eps)-1).mean()
            avg = z @ quality / z.sum()
            qloss = 1-avg/(qrand+eps)
            penalty = reg*logits.square().mean()
            loss = cfd + weight*qloss + penalty
            value = loss.item()
            if not math.isfinite(value):
                raise ValueError("Non-finite optimizer objective")
            if value < best:
                best, best_step = value, step
                checkpoint = logits.detach().clone()
                losses = dict(cfd=cfd.item(), qloss=qloss.item(), regularizer=penalty.item(), avg=avg.item())
            if step-best_step >= 128 or step == cfg["steps"]:
                break
            loss.backward()
            optimizer.step()
        scores = checkpoint.sigmoid()
        picks = [dict(i=i, score=scores[i].item(), quality=items[i]["quality"]) for i in hard(scores)]
        return dict(picks=picks, audit=dict(cfg, engine=str(device), torch=torch.__version__, lr=lr,
                    quality=weight, reg=reg, median=median, bands=bands, baseline=baseline.tolist(),
                    qrand=qrand.item(), steps=step, best=best, bestStep=best_step, losses=losses))
    trials = job["trials"]
    if not trials:
        return run(cfg["lr"], cfg["quality"], cfg["reg"])
    import optuna
    optuna.logging.set_verbosity(optuna.logging.WARNING)
    study = optuna.create_study(sampler=optuna.samplers.TPESampler(seed=seed), direction="minimize")
    study.enqueue_trial({key:cfg[key] for key in ("lr", "quality", "reg")})
    def objective(trial):
        result = run(trial.suggest_float("lr", 1e-4, 1e-2, log=True),
                     trial.suggest_float("quality", 1., 100., log=True),
                     trial.suggest_float("reg", 1e-8, 1e-3, log=True))
        terms = result["audit"]["losses"]
        # Compare all trials on a fixed scale instead of their own loss weights.
        return terms["cfd"] + cfg["quality"]*terms["qloss"]
    study.optimize(objective, n_trials=trials)
    result = run(study.best_params["lr"], study.best_params["quality"], study.best_params["reg"])
    result["audit"].update(trials=trials, bestTrial=study.best_trial.number, validation=study.best_value)
    return result


if __name__ == "__main__":
    print(json.dumps(optimize(json.load(sys.stdin)), allow_nan=False))
