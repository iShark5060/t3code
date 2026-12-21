import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  // Match the sweep expressions so filtering reads index values instead of parsing payloads.
  yield* sql`
    CREATE INDEX IF NOT EXISTS orchestration_v2_projection_threads_active_sweep_idx
    ON orchestration_v2_projection_threads(
      updated_at,
      thread_id,
      CASE WHEN json_valid(payload_json) THEN json_extract(payload_json, '$.settledOverride') END,
      CASE WHEN json_valid(payload_json) THEN json_extract(payload_json, '$.snoozedUntil') END,
      CASE WHEN json_valid(payload_json) THEN json_extract(payload_json, '$.pinnedAt') END,
      json_extract(payload_json, '$.autoSettleDisabledAt')
    )
    WHERE deleted_at IS NULL AND archived_at IS NULL
  `;
});
