package ma.ensa.platformservice.organization;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import java.util.Base64;

import static org.assertj.core.api.Assertions.assertThat;

/** Unit test: what the server accepts as a logo. */
class WorkspaceLogoTest {

    private static final byte[] PNG = {(byte) 0x89, 'P', 'N', 'G', '\r', '\n', 0x1A, '\n', 0};

    static String picture(String type, byte[] content) {
        return "data:image/" + type + ";base64," + Base64.getEncoder().encodeToString(content);
    }

    @Test
    void acceptsNoLogoAnHttpsAddressAndTheImportedPictures() {
        assertThat(WorkspaceLogo.valid("")).isTrue();
        assertThat(WorkspaceLogo.valid("https://example.test/logo.png")).isTrue();
        assertThat(WorkspaceLogo.valid(picture("png", PNG))).isTrue();
        assertThat(WorkspaceLogo.valid(picture("jpeg", new byte[]{(byte) 0xFF, (byte) 0xD8, (byte) 0xFF, 0}))).isTrue();
        assertThat(WorkspaceLogo.valid(picture("webp", "RIFF0000WEBPVP8 ".getBytes()))).isTrue();
    }

    @ParameterizedTest
    @ValueSource(strings = {"http://example.test/logo.png", "https://user:pw@example.test/logo.png", "javascript:alert(1)",
            "data:text/html;base64,PGI+", "data:image/svg+xml;base64,PHN2Zy8+", "data:image/png;base64,", "data:image/png;base64,***", "logo.png"})
    void refusesEverythingElse(String value) {
        assertThat(WorkspaceLogo.valid(value)).isFalse();
    }

    @Test
    void refusesAPictureThatIsNotWhatItsTypeSaysOrIsTooLarge() {
        assertThat(WorkspaceLogo.valid(picture("png", "<svg onload=alert(1)>".getBytes()))).isFalse();
        assertThat(WorkspaceLogo.valid(picture("jpeg", PNG))).isFalse();
        byte[] large = java.util.Arrays.copyOf(PNG, WorkspaceLogo.MAX_LENGTH);
        assertThat(WorkspaceLogo.valid(picture("png", large))).isFalse();
        assertThat(WorkspaceLogo.valid("https://example.test/" + "a".repeat(600))).isFalse();
    }
}
