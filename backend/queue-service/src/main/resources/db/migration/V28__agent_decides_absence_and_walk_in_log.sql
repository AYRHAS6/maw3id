-- An absence is the agent's decision: the job may only put an unanswered call back in line (option
-- tiko.queue.requeue-expired-once), never close it as NO_SHOW.
ALTER POLICY call_expiry_write ON ticket
    WITH CHECK (current_setting('tiko.role', true)='CALL_EXPIRY_JOB'
        AND status='WAITING' AND call_expires_at <= now());

-- Who registered a visit without appointment, readable by the staff of that organization.
ALTER TABLE assisted_arrival_audit ADD COLUMN actor_email varchar(255);
CREATE POLICY assisted_arrival_read ON assisted_arrival_audit FOR SELECT
    USING (organization_id=current_setting('tiko.org_id', true)
        AND current_setting('tiko.role', true) IN ('AGENT','MANAGER','ORG_ADMIN'));
