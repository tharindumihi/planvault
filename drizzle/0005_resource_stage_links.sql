CREATE TABLE `resource_stage_links` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`resource_id` integer NOT NULL,
	`stage_id` integer NOT NULL,
	FOREIGN KEY (`resource_id`) REFERENCES `project_resources`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`stage_id`) REFERENCES `stages`(`id`) ON UPDATE no action ON DELETE no action
);
