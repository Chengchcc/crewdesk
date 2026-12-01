ALTER TABLE `proposal` ADD `conversation_id` text;
--> statement-breakpoint
ALTER TABLE `proposal` ADD `resolution_summary` text;
--> statement-breakpoint
CREATE INDEX `idx_proposal_conv` ON `proposal` (`conversation_id`,`created_at`);
