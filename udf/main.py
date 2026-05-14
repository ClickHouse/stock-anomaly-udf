#!/usr/bin/env python3
"""ClickHouse UDF: trade_embeddings_v2 (Graviton-safe)

Fixes vs the original v2 (pytorch/pytorch#110737):
  - pin torch==2.4.1 and numpy==1.26.4 via requirements.txt
  - set_num_interop_threads(1) BEFORE any torch op runs (prevents 64-thread
    interop pool allocation on 64-vCPU hosts)
  - DO NOT call torch.set_num_threads(1) — segfaults via the bundled libgomp
    symbol-pollution path on aarch64. OMP_NUM_THREADS=1 env var from the
    sandbox already handles it.
"""
import sys
import os
import numpy as np
import torch
import torch.nn as nn

# Clamp BOTH thread pools using only safe primitives:
#   - interop pool: must be set before any parallel op; using the Python API
#     is fine because nothing has touched it yet.
#   - intra-op pool: env var OMP_NUM_THREADS=1 (set by sandbox); skip the
#     Python API which crashes here.
torch.set_num_interop_threads(1)
torch.set_grad_enabled(False)


class TradeAutoencoderV2(nn.Module):
    def __init__(self, num_hash_buckets, sym_embed_dim, numeric_dim, temporal_dim, embedding_dim):
        super().__init__()
        self.num_hash_buckets = num_hash_buckets
        self.sym_embedding = nn.Embedding(num_hash_buckets, sym_embed_dim)
        input_dim = sym_embed_dim + numeric_dim + temporal_dim
        self.encoder = nn.Sequential(
            nn.Linear(input_dim, 128), nn.ReLU(), nn.Dropout(0.1),
            nn.Linear(128, 64), nn.ReLU(), nn.Dropout(0.1),
            nn.Linear(64, 32), nn.ReLU(),
            nn.Linear(32, embedding_dim))
        self.decoder = nn.Sequential(
            nn.Linear(embedding_dim, 32), nn.ReLU(), nn.Dropout(0.1),
            nn.Linear(32, 64), nn.ReLU(), nn.Dropout(0.1),
            nn.Linear(64, 128), nn.ReLU(),
            nn.Linear(128, numeric_dim))

    def encode(self, sym_hash, numeric_features, temporal_features):
        sym_idx = sym_hash % self.num_hash_buckets
        sym_embed = self.sym_embedding(sym_idx)
        combined = torch.cat([sym_embed, numeric_features, temporal_features], dim=1)
        return self.encoder(combined)

    def forward(self, sym_hash, numeric_features, temporal_features):
        embedding = self.encode(sym_hash, numeric_features, temporal_features)
        reconstruction = self.decoder(embedding)
        return reconstruction


base_dir = os.path.dirname(os.path.abspath(__file__))
model_artifacts = torch.load(os.path.join(base_dir, "trade_autoencoder_v2.pt"),
                             map_location=torch.device('cpu'))
config = model_artifacts['config']
model = TradeAutoencoderV2(**{k: config[k] for k in
    ('num_hash_buckets', 'sym_embed_dim', 'numeric_dim', 'temporal_dim', 'embedding_dim')})
model.load_state_dict(model_artifacts['state_dict'])
model.eval()
scaler_params = torch.load(os.path.join(base_dir, "scaler_params.pt"),
                           map_location=torch.device('cpu'), weights_only=False)
scaler_mean = scaler_params['mean_']
scaler_scale = scaler_params['scale_']


def parse_line(line):
    parts = line.strip().split('\t')
    if len(parts) != 14:
        raise ValueError(f"expected 14 fields, got {len(parts)}")
    sym_hash = int(parts[0])
    base_numeric = np.array([float(parts[i]) for i in range(1, 8)], dtype=np.float32)
    temporal = np.array([float(parts[i]) for i in range(8, 14)], dtype=np.float32)
    return sym_hash, base_numeric, temporal


def generate(sym_hash, base_numeric, temporal):
    bn_scaled = ((base_numeric - scaler_mean) / scaler_scale).reshape(1, -1)
    s_t = torch.tensor([sym_hash], dtype=torch.long)
    n_t = torch.tensor(bn_scaled, dtype=torch.float32)
    t_t = torch.tensor(temporal.reshape(1, -1), dtype=torch.float32)
    embedding = model.encode(s_t, n_t, t_t)
    reconstructed = model(s_t, n_t, t_t)
    recon_error = torch.mean((n_t - reconstructed) ** 2).item()
    return embedding.numpy().flatten(), recon_error


def main():
    for line in sys.stdin:
        if not line.strip():
            continue
        try:
            sym_hash, base_numeric, temporal = parse_line(line)
            embedding, recon_score = generate(sym_hash, base_numeric, temporal)
            embedding_str = '[' + ','.join(f'{x:.6f}' for x in embedding) + ']'
            print(f'({embedding_str},{recon_score:.6f})')
        except Exception:
            print('\\N')
        sys.stdout.flush()


if __name__ == "__main__":
    main()
