CREATE TABLE IF NOT EXISTS `proposal_card` (
	`proposal_id` text PRIMARY KEY NOT NULL,
	`lark_message_id` text NOT NULL,
	`lark_chat_id` text NOT NULL,
	`card_kit_id` text,
	`status` text DEFAULT 'pending' NOT NULL,
	`sequence` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_proposal_card_msg` ON `proposal_card` (`lark_message_id`);
