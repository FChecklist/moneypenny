-- PAY-FIX-1 (MJ-2, 18 Dec 2026): one row per event and endpoint that answered 200.
-- A retry of an event sends it only to the endpoints that have not answered 200 yet, so a success is never repeated.
CREATE TABLE outbox_delivered (
  event_id TEXT NOT NULL,
  endpoint_id TEXT NOT NULL,
  delivered_at INTEGER NOT NULL,
  PRIMARY KEY (event_id, endpoint_id)
);
