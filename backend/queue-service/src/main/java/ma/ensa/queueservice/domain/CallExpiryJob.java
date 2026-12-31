package ma.ensa.queueservice.domain;

import ma.ensa.tiko.context.TenantContext;
import ma.ensa.tiko.context.TenantDatabase;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

/**
 * With the option on, an unanswered call goes back in line once. Without it (the default) and after
 * that one time, the ticket stays called: only the agent decides that a customer is absent.
 */
@Component
@EnableScheduling
class CallExpiryJob {
    private final JdbcTemplate jdbc;
    private final boolean requeueOnce;
    private final TenantDatabase tenants;

    CallExpiryJob(JdbcTemplate jdbc, TenantDatabase tenants,
                  @org.springframework.beans.factory.annotation.Value("${tiko.queue.requeue-expired-once:false}") boolean requeueOnce) {
        this.jdbc = jdbc;
        this.tenants = tenants;
        this.requeueOnce = requeueOnce;
    }

    @Scheduled(fixedDelayString = "${tiko.queue.call-expiry-poll-ms:5000}")
    @Transactional
    public void requeue() {
        if (!requeueOnce) return;
        var scope = new TenantContext("", "", "", "", "CALL_EXPIRY_JOB", List.of(), true);
        tenants.as(scope, "", () -> jdbc.update("""
                UPDATE ticket
                SET status='WAITING', assigned_counter_id=NULL, assigned_counter_name=NULL,
                    reserved_agent_subject=NULL, expired_calls=expired_calls+1
                WHERE status='CALLED' AND expired_calls=0 AND call_expires_at <= now()
                """));
    }
}
