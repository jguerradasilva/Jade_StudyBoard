CREATE TABLE `source_alerts` (
	`card_id` text PRIMARY KEY NOT NULL,
	`detected_at` text NOT NULL,
	`page_title` text NOT NULL,
	FOREIGN KEY (`card_id`) REFERENCES `cards`(`id`) ON UPDATE no action ON DELETE no action
);
