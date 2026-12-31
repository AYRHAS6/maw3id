package ma.ensa.platformservice.organization;

import com.jayway.jsonpath.JsonPath;
import ma.ensa.platformservice.PlatformIntegrationTest;
import ma.ensa.platformservice.PostgresSupport;
import ma.ensa.platformservice.SignupTest;
import ma.ensa.tiko.context.ContextSigner;
import ma.ensa.tiko.context.TenantContext;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;

import java.sql.Connection;
import java.sql.Statement;
import java.time.Clock;
import java.time.Duration;
import java.util.Arrays;
import java.util.List;
import java.util.UUID;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** API: an imported logo is stored whole (V27), shown on the public page, and reserved to the branding module. */
class WorkspaceLogoApiTest extends PlatformIntegrationTest {

    final ContextSigner signer = new ContextSigner(KEY, Clock.systemUTC(), Duration.ofSeconds(30));

    private ResultActions save(TenantContext caller, String logo) throws Exception {
        return mvc.perform(put("/api/platform/workspace").contentType(MediaType.APPLICATION_JSON).content("""
                {"name":"Cabinet","logoUrl":"%s","color":"#1fa38a","contactEmail":"","contactPhone":"","address":"",
                 "opensAt":"09:00","closesAt":"17:00"}""".formatted(logo)).with(r -> {
            signer.sign(caller, r.getMethod(), r.getRequestURI()).forEach(r::addHeader);
            return r;
        }));
    }

    @Test
    void theAdministratorImportsReplacesAndRemovesTheLogo() throws Exception {
        String email = UUID.randomUUID() + "@logo.test";
        String signup = mvc.perform(post("/api/platform/signup").contentType(MediaType.APPLICATION_JSON)
                        .content(SignupTest.body(email).replace("Clinique Test", "Logo " + UUID.randomUUID().toString().substring(0, 6))))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
        UUID org = UUID.fromString(JsonPath.read(signup, "$.organizationId"));
        try (Connection c = PostgresSupport.superuser(); Statement s = c.createStatement()) {
            s.execute("UPDATE organization SET status = 'ACTIVE' WHERE id = '" + org + "'");
        }
        String subject = identity.subjectsByEmail.get(email);
        TenantContext admin = new TenantContext(subject, email, org.toString(), "ACTIVE", "ORG_ADMIN", List.of(), false, List.of("BRANDING"));
        TenantContext withoutBranding = new TenantContext(subject, email, org.toString(), "ACTIVE", "ORG_ADMIN", List.of(), false, List.of());

        // longer than the 600 characters the column held before V27
        String logo = WorkspaceLogoTest.picture("png",
                Arrays.copyOf(new byte[]{(byte) 0x89, 'P', 'N', 'G', '\r', '\n', 0x1A, '\n'}, 30_000));
        save(admin, logo).andExpect(status().isOk()).andExpect(jsonPath("$.logoUrl").value(logo));
        mvc.perform(get("/api/public/organizations/org-" + org))
                .andExpect(status().isOk()).andExpect(jsonPath("$.logoUrl").value(logo));

        save(admin, "data:image/svg+xml;base64,PHN2Zy8+").andExpect(status().isBadRequest());
        save(withoutBranding, "").andExpect(status().isForbidden());
        save(withoutBranding, logo).andExpect(status().isOk()); // the other settings can still be saved

        save(admin, "https://example.test/logo.png").andExpect(status().isOk());
        save(admin, "").andExpect(status().isOk()).andExpect(jsonPath("$.logoUrl").value(""));
    }
}
