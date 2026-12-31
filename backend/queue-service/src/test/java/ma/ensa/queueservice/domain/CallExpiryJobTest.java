package ma.ensa.queueservice.domain;

import ma.ensa.queueservice.isolation.QueueTestDatabase;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.Statement;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * An unanswered call is never closed as an absence by the service: the agent decides (V28). With the
 * option on, the job only puts it back in line, once. It runs under row-level security.
 */
@SpringBootTest(properties = "tiko.queue.call-expiry-poll-ms=3600000")
class CallExpiryJobTest {

    static final String URL = QueueTestDatabase.create("queue_call_expiry");

    @DynamicPropertySource
    static void database(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", () -> URL);
        registry.add("spring.datasource.username", () -> QueueTestDatabase.APP_USER);
        registry.add("spring.datasource.password", () -> QueueTestDatabase.APP_PASSWORD);
        registry.add("tiko.context.key", () -> QueueTestDatabase.KEY);
    }

    @Autowired
    CallExpiryJob job;
    @Autowired
    org.springframework.jdbc.core.JdbcTemplate jdbc;
    @Autowired
    ma.ensa.tiko.context.TenantDatabase tenants;

    @Test
    void anExpiredCallWaitsForTheAgentAndIsRequeuedOnlyWithTheOption() throws Exception {
        UUID expired = UUID.randomUUID();
        UUID pending = UUID.randomUUID();
        try (Connection c = QueueTestDatabase.superuser(URL); Statement s = c.createStatement()) {
            s.execute("INSERT INTO establishment (id, organization_id, site_id) VALUES ('site-x', 'org-x', 'site-x')");
            s.execute("""
                    INSERT INTO service_queue (id, avg_service_minutes, last_number, establishment_id, is_open,
                                               organization_id, site_id, public_code)
                    VALUES (900, 15, 2, 'site-x', true, 'org-x', 'site-x', 'expiry-test')""");
            s.execute("INSERT INTO ticket (id, number, queue_id, organization_id, site_id, status, called_at, call_expires_at) VALUES ('"
                    + expired + "', 1, 900, 'org-x', 'site-x', 'CALLED', now() - interval '3 minutes', now() - interval '1 second')");
            s.execute("INSERT INTO ticket (id, number, queue_id, organization_id, site_id, status, called_at, call_expires_at) VALUES ('"
                    + pending + "', 2, 900, 'org-x', 'site-x', 'CALLED', now(), now() + interval '2 minutes')");
        }

        job.requeue();
        assertThat(status(expired)).isEqualTo("CALLED");

        var withOption = new CallExpiryJob(jdbc, tenants, true);
        withOption.requeue();
        assertThat(status(expired)).isEqualTo("WAITING");
        assertThat(status(pending)).isEqualTo("CALLED");

        try (Connection c = QueueTestDatabase.superuser(URL); Statement s = c.createStatement()) {
            s.execute("UPDATE ticket SET status='CALLED' WHERE id='" + expired + "'");
        }
        withOption.requeue(); // once only: the second time is the agent's decision too
        assertThat(status(expired)).isEqualTo("CALLED");
    }

    private static String status(UUID id) throws Exception {
        try (Connection c = QueueTestDatabase.superuser(URL); Statement s = c.createStatement();
             ResultSet rs = s.executeQuery("SELECT status FROM ticket WHERE id = '" + id + "'")) {
            rs.next();
            return rs.getString(1);
        }
    }
}
