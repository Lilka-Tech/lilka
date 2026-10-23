-- Minimal additive-index projection of the archived20261021 original entity columns.
-- This is not a complete legacy app database. No personal data is included.
CREATE TABLE skill_file_entity(id varchar PRIMARY KEY,path varchar NOT NULL,content text NOT NULL,skillId varchar);
CREATE TABLE message_entity(id varchar PRIMARY KEY,conversationId varchar,taskId varchar,contextExcluded boolean NOT NULL DEFAULT(0),createdAt datetime NOT NULL DEFAULT(CURRENT_TIMESTAMP),content text NOT NULL);
CREATE TABLE response_part_batch_entity(id varchar PRIMARY KEY,eventId varchar,body text);
INSERT INTO skill_file_entity VALUES('fixture-file','SKILL.md','synthetic original body','fixture-skill');
INSERT INTO message_entity(id,conversationId,taskId,content)VALUES('fixture-message','fixture-conversation','fixture-task','synthetic original message');
INSERT INTO response_part_batch_entity VALUES('fixture-batch','fixture-event','[]');
CREATE INDEX IDX_skill_file_entity_skillId ON skill_file_entity(skillId);
CREATE INDEX IDX_message_conversation_created_id ON message_entity(conversationId,createdAt,id);
CREATE INDEX IDX_message_task_created_id ON message_entity(taskId,createdAt,id);
CREATE INDEX IDX_message_conversation_context_created ON message_entity(conversationId,contextExcluded,createdAt,id);
CREATE INDEX IDX_response_part_batch_eventId ON response_part_batch_entity(eventId);
