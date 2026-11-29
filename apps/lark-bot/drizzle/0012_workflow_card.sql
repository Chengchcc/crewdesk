CREATE TABLE `workflow_card` (
	`lark_message_id` text PRIMARY KEY NOT NULL,
	`lark_chat_id` text NOT NULL,
	`execution_id` text NOT NULL,
	`card_kit_id` text,
	`created_at` integer NOT NULL
);
