import "server-only";
import { createClient, type ClickHouseClient } from "@clickhouse/client";

let client: ClickHouseClient | null = null;

function getClient(): ClickHouseClient {
  if (client) return client;
  const host = process.env.CH_HOST;
  const port = process.env.CH_PORT ?? "8443";
  const username = process.env.CH_USER;
  const password = process.env.CH_PASS;
  const database = process.env.CH_DB ?? "stockhouse";
  if (!host || !username || !password) {
    throw new Error("Missing CH_HOST / CH_USER / CH_PASS in environment");
  }
  client = createClient({
    url: `https://${host}:${port}`,
    username,
    password,
    database,
    request_timeout: 60_000,
    clickhouse_settings: {
      readonly: "1",
    },
  });
  return client;
}

export async function runQuery<T>(
  query: string,
  query_params: Record<string, unknown> = {},
): Promise<T[]> {
  const rs = await getClient().query({
    query,
    query_params,
    format: "JSONEachRow",
  });
  return rs.json<T>();
}
