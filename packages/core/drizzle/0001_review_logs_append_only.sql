-- Review logs are the source of truth for scheduling and for sync: they only grow.
CREATE TRIGGER `review_logs_no_update` BEFORE UPDATE ON `review_logs`
BEGIN
  SELECT RAISE(ABORT, 'review_logs is append-only');
END;
--> statement-breakpoint
CREATE TRIGGER `review_logs_no_delete` BEFORE DELETE ON `review_logs`
BEGIN
  SELECT RAISE(ABORT, 'review_logs is append-only');
END;
