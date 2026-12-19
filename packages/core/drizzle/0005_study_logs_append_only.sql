-- Study logs record what happened (a finished Pomodoro, an exam simulation): they only grow.
CREATE TRIGGER `study_logs_no_update` BEFORE UPDATE ON `study_logs`
BEGIN
  SELECT RAISE(ABORT, 'study_logs is append-only');
END;
--> statement-breakpoint
CREATE TRIGGER `study_logs_no_delete` BEFORE DELETE ON `study_logs`
BEGIN
  SELECT RAISE(ABORT, 'study_logs is append-only');
END;
