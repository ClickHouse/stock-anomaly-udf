# Deploying `embed_trade` on ClickHouse Cloud

ClickHouse Cloud's executable-UDF deployment page accepts your packaged zip
(see `../notebook/` for how to build it) and exposes the configuration knobs
below. These are the exact settings used to deploy this UDF in production.

## UDF metadata

| Field | Value |
|---|---|
| **Name** | `embed_trade` |
| **Type** | `executable_pool` |
| **Pool size** | `10` |
| **Runtime type** | `python3.11` |
| **Max command exec time (s)** | `100000` |
| **Command read timeout (ms)** | `1000000000` |
| **Command write timeout (ms)** | `1000000000` |
| **Send chunk header** | `false` |
| **Format** | `TabSeparated` |
| **Return type** | `Tuple(Array(Float32), Float32)` |

> **Note on pool size**: `pool_size: 10` gives 10 long-running Python
> processes per replica, each holding the model in memory. The first call
> warms a process (model load ≈ 1.5s); subsequent calls reuse it. Pool
> exhaustion under heavy concurrent load surfaces as queueing, not failure.

## UDF arguments (in order)

| # | Name | Type | Source expression in the MV |
|---|---|---|---|
| 1 | `sym_hash` | `UInt32` | `xxHash32(sym)` |
| 2 | `p` | `Float64` | trade price |
| 3 | `s` | `UInt64` | trade size in shares |
| 4 | `x` | `UInt8` | exchange code |
| 5 | `z` | `UInt8` | tape (1=A, 2=B, 3=C) |
| 6 | `num_conditions` | `UInt64` | `toUInt64(length(c))` |
| 7 | `trfi` | `UInt64` | TRF ID |
| 8 | `trft` | `UInt64` | TRF timestamp |
| 9 | `hour_of_day` | `UInt8` | `toUInt8(toHour(ts))` |
| 10 | `day_of_week` | `UInt8` | `toUInt8(toDayOfWeek(ts, 1))` |
| 11 | `hour_sin` | `Float64` | `sin((toHour(ts) * 2 * pi()) / 24)` |
| 12 | `hour_cos` | `Float64` | `cos((toHour(ts) * 2 * pi()) / 24)` |
| 13 | `dow_sin` | `Float64` | `sin((toDayOfWeek(ts, 1) * 2 * pi()) / 7)` |
| 14 | `dow_cos` | `Float64` | `cos((toDayOfWeek(ts, 1) * 2 * pi()) / 7)` |

`ts` is `fromUnixTimestamp64Milli(t, 'America/New_York')` — see
`sql/02_embeddings_mv.sql` for the full MV definition.

## Sandbox notes (Graviton / aarch64)

The cloud UDF runtime runs each process inside `nsjail` with a seccomp
policy. Two pitfalls worth knowing about if you're adapting this UDF:

1. **Do NOT call `torch.set_num_threads(1)` on aarch64.** PyTorch 2.4.1
   ships with a libgomp build that segfaults via symbol pollution when this
   API is invoked under the sandbox
   ([pytorch/pytorch#110737](https://github.com/pytorch/pytorch/issues/110737)).
   Use the `OMP_NUM_THREADS=1` environment variable instead — the cloud
   runtime already sets this.

2. **Call `torch.set_num_interop_threads(1)` *before* any tensor op runs.**
   On 64-vCPU hosts PyTorch otherwise allocates a 64-thread interop pool at
   first use, which can blow the `rlimit_as` 4GB cap. The Python API is
   safe for the interop pool — it's only `set_num_threads` (intra-op) that
   crashes.

Both are applied at module top-level in `main.py`.
