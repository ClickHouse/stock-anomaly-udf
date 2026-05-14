# Deploying the UDFs on ClickHouse Cloud

This project ships three executable UDFs. Each is deployed independently
via the **UDF deployment** page in the Cloud console: upload the zip,
fill in the form, save.

Settings tables below give the exact values used in production.

---

## 1. `embed_trade` (general availability)

Computes a 32-dim embedding + reconstruction score for each trade via a
small PyTorch autoencoder. Source: [`embed_trade/`](embed_trade/).

### UDF metadata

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

### Arguments (in order)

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

### Sandbox notes (Graviton / aarch64)

The cloud UDF runtime runs each process inside `nsjail` with a seccomp
policy. Two pitfalls worth knowing about if you're adapting this UDF:

1. **Do NOT call `torch.set_num_threads(1)` on aarch64.** PyTorch 2.4.1
   ships with a libgomp build that segfaults via symbol pollution when
   this API is invoked under the sandbox
   ([pytorch/pytorch#110737](https://github.com/pytorch/pytorch/issues/110737)).
   Use the `OMP_NUM_THREADS=1` environment variable instead. The cloud
   runtime already sets this.

2. **Call `torch.set_num_interop_threads(1)` *before* any tensor op
   runs.** On 64-vCPU hosts PyTorch otherwise allocates a 64-thread
   interop pool at first use, which can blow the `rlimit_as` 4GB cap.
   The Python API is safe for the interop pool; it's only
   `set_num_threads` (intra-op) that crashes.

Both are applied at module top-level in `main.py`.

---

## 2. `nearby_events` (private beta — network access)

Fans out to news + SEC EDGAR APIs in parallel and returns a JSON-encoded
array of events near a given trade time. Source:
[`nearby_events/`](nearby_events/).

### UDF metadata

| Field | Value |
|---|---|
| **Name** | `nearby_events` |
| **Type** | `executable_pool` |
| **Pool size** | `4` |
| **Runtime type** | `python3.11` |
| **Max command exec time (s)** | `30` |
| **Format** | `TabSeparated` |
| **Return type** | `String` |
| **Network access** | **enabled** (private beta feature) |

### Arguments

| # | Name | Type |
|---|---|---|
| 1 | `sym` | `String` |
| 2 | `t` | `UInt64` |
| 3 | `window_min` | `UInt32` |

### Environment variables

| Variable | Required |
|---|---|
| `POLYGON_API_KEY` | yes (otherwise the news source returns empty) |
| `HTTP_USER_AGENT` | optional — SEC requires a descriptive UA |

---

## 3. `classify_trade` (private beta — network access)

Calls Anthropic Claude via tool-use to classify the most likely cause of
an anomalous trade, after gathering news + SEC context. Source:
[`classify_trade/`](classify_trade/).

### UDF metadata

| Field | Value |
|---|---|
| **Name** | `classify_trade` |
| **Type** | `executable_pool` |
| **Pool size** | `4` |
| **Runtime type** | `python3.11` |
| **Max command exec time (s)** | `30` |
| **Format** | `TabSeparated` |
| **Return type** | `Tuple(String, Float32, String)` |
| **Network access** | **enabled** (private beta feature) |

### Arguments

| # | Name | Type |
|---|---|---|
| 1 | `sym` | `String` |
| 2 | `t` | `UInt64` |

### Environment variables

| Variable | Required |
|---|---|
| `ANTHROPIC_API_KEY` | yes |
| `POLYGON_API_KEY` | yes |
| `ANTHROPIC_MODEL` | optional — defaults to `claude-haiku-4-5` |
| `HTTP_USER_AGENT` | optional |
