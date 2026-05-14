# `embed_trade` UDF

A ClickHouse executable UDF that scores equity trades with a small PyTorch
autoencoder. Per-trade output: a **32-dim embedding** vector + a
**reconstruction error** (the "anomaly score").

## Files

| File | Purpose |
|---|---|
| `main.py` | Entry point — reads one TSV line per trade on stdin, prints `(embedding, recon_score)` on stdout |
| `requirements.txt` | Pinned: `torch==2.4.1`, `numpy==1.26.4` |
| `trade_autoencoder_v2.pt` | Trained model weights + config |
| `scaler_params.pt` | StandardScaler `mean_` / `scale_` for the 7 base numeric features |
| `cloud-deployment.md` | Settings to use on the ClickHouse Cloud UDF deployment page |

## Packaging

```bash
cd udf
zip embed_trade.zip main.py requirements.txt trade_autoencoder_v2.pt scaler_params.pt
```

Upload the resulting zip via the ClickHouse Cloud UDF deployment UI, fill
in the settings from `cloud-deployment.md`, and the function is callable as
`embed_trade(...)` from any SQL query.

## How it works

`main.py` runs as a long-lived Python process (one per pool slot). On
startup it loads the model + scaler once. Then for every input line:

1. Parse 14 tab-separated floats — `sym_hash` plus 7 numeric + 6 temporal
   features (matching the MV's argument list in
   `../sql/02_embeddings_mv.sql`).
2. Standardize the 7 base numeric features using the saved scaler.
3. Run the autoencoder. The encoder produces the 32-dim embedding; the
   decoder reconstructs the input. MSE between the input and the
   reconstruction is the **reconstruction error** — what we call the
   "recon score". High score = the model wasn't trained on patterns like
   this trade, i.e. anomalous.
4. Print `([e1,e2,...,e32], recon_score)` so ClickHouse can read it as a
   `Tuple(Array(Float32), Float32)`.

The model itself is a `TradeAutoencoderV2` (defined in `main.py`):

- A `sym` embedding lookup (modulo-bucketed from `xxHash32(sym)`)
- Concatenated with 7 standardized numeric features + 6 temporal features
- Four-layer encoder → 32-dim latent
- Four-layer decoder back to the numeric-feature space (sym + temporal are
  not reconstructed)

See `cloud-deployment.md` for sandbox / Graviton notes.
