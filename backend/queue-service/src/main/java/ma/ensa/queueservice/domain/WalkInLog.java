package ma.ensa.queueservice.domain;

import ma.ensa.queueservice.web.Views.WalkIn;
import ma.ensa.tiko.context.TenantContext;
import ma.ensa.tiko.context.TenantContextHolder;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

/**
 * The visits without appointment of a site, newest first, for its agents and its administrators:
 * who came, for what, how it ended and who registered it. Row-level security keeps every line to
 * the caller's organization and sites.
 */
@Service
@Transactional(readOnly = true)
public class WalkInLog {
    static final int LIMIT = 300;

    private final JdbcTemplate jdbc;

    WalkInLog(JdbcTemplate jdbc) { this.jdbc = jdbc; }

    public List<WalkIn> of(String siteId) {
        TenantContextHolder.require().requireRole(TenantContext.AGENT, TenantContext.MANAGER, TenantContext.ORG_ADMIN);
        return jdbc.query("""
                SELECT t.id, t.code, t.owner_name, q.name, t.status, t.assigned_counter_name,
                       t.created_at, t.called_at, t.closed_at, a.actor_email
                FROM ticket t JOIN service_queue q ON q.id = t.queue_id
                LEFT JOIN assisted_arrival_audit a ON a.ticket_id = t.id
                WHERE t.site_id = ? AND t.appointment_id IS NULL
                ORDER BY t.created_at DESC NULLS LAST, t.id LIMIT %d
                """.formatted(LIMIT), (rs, row) -> new WalkIn(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4),
                TicketStatus.valueOf(rs.getString(5)), rs.getString(6), instant(rs, 7), instant(rs, 8), instant(rs, 9), rs.getString(10)), siteId);
    }

    private static Instant instant(ResultSet rs, int column) throws SQLException {
        Timestamp value = rs.getTimestamp(column);
        return value == null ? null : value.toInstant();
    }
}
