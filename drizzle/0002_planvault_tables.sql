DROP TABLE entries;
--> statement-breakpoint
CREATE TABLE projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  idea TEXT NOT NULL DEFAULT '',
  audience TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'idea',
  current_stage_id INTEGER,
  next_action TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE stages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id),
  position INTEGER NOT NULL DEFAULT 0,
  title TEXT NOT NULL,
  what_to_do TEXT NOT NULL DEFAULT '',
  how TEXT NOT NULL DEFAULT '',
  what_not_to_do TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'not_started',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE equipment (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  stage_id INTEGER NOT NULL REFERENCES stages(id),
  name TEXT NOT NULL,
  bucket TEXT NOT NULL DEFAULT 'buy_now',
  cost REAL,
  bought INTEGER NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE checklist_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  stage_id INTEGER NOT NULL REFERENCES stages(id),
  text TEXT NOT NULL,
  done INTEGER NOT NULL DEFAULT 0,
  position INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE decisions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id),
  text TEXT NOT NULL,
  replaced_by TEXT,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE kb_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  tags TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE kb_project_links (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kb_id INTEGER NOT NULL REFERENCES kb_entries(id),
  project_id INTEGER NOT NULL REFERENCES projects(id)
);
--> statement-breakpoint
ALTER TABLE projects ADD COLUMN category TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
CREATE TABLE field_options (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  value TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
ALTER TABLE projects ADD COLUMN priority TEXT NOT NULL DEFAULT 'medium';
--> statement-breakpoint
ALTER TABLE projects ADD COLUMN tags TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE projects ADD COLUMN target_date TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE projects ADD COLUMN budget REAL;
--> statement-breakpoint
ALTER TABLE projects ADD COLUMN why TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE projects ADD COLUMN success_criteria TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE stages ADD COLUMN outcome TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE stages ADD COLUMN target_date TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE stages ADD COLUMN duration_label TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE equipment ADD COLUMN supplier TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE equipment ADD COLUMN link TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE equipment ADD COLUMN quantity INTEGER NOT NULL DEFAULT 1;
--> statement-breakpoint
ALTER TABLE projects ADD COLUMN blocked_by TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE projects ADD COLUMN risks TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
CREATE TABLE flows (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id),
  title TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  loops INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE flow_steps (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  flow_id INTEGER NOT NULL REFERENCES flows(id),
  position INTEGER NOT NULL DEFAULT 0,
  title TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  icon TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'todo',
  loop_back INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
ALTER TABLE `equipment` ADD COLUMN `actual_cost` real;
--> statement-breakpoint
ALTER TABLE `projects` ADD COLUMN `last_extracted_at` integer;
--> statement-breakpoint
ALTER TABLE `projects` ADD COLUMN `source_chat_count` integer;
--> statement-breakpoint
ALTER TABLE `projects` ADD COLUMN `chat_stored_locally` integer;
--> statement-breakpoint
ALTER TABLE `projects` ADD COLUMN `locked_decisions` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `projects` ADD COLUMN `quirks` text DEFAULT '' NOT NULL;
--> statement-breakpoint
CREATE TABLE `kb_stage_links` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`kb_id` integer NOT NULL,
	`stage_id` integer NOT NULL,
	FOREIGN KEY (`kb_id`) REFERENCES `kb_entries`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`stage_id`) REFERENCES `stages`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
ALTER TABLE `flows` ADD `stage_id` integer REFERENCES stages(id);
--> statement-breakpoint
ALTER TABLE `projects` ADD COLUMN `complexity` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `projects` ADD COLUMN `difficulty` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `projects` ADD COLUMN `mvp_time` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `projects` ADD COLUMN `operational_status` text DEFAULT 'active' NOT NULL;
--> statement-breakpoint
UPDATE `projects` SET `operational_status` = 'on_hold', `status` = 'idea' WHERE `status` = 'paused';
--> statement-breakpoint
UPDATE `projects` SET `operational_status` = 'archived', `status` = 'idea' WHERE `status` = 'archived';
--> statement-breakpoint
UPDATE `projects` SET `status` = 'operational' WHERE `status` IN ('active', 'done');
--> statement-breakpoint
UPDATE `projects` SET `status` = 'idea' WHERE `status` NOT IN ('idea', 'research', 'planning', 'operational', 'expansion');
