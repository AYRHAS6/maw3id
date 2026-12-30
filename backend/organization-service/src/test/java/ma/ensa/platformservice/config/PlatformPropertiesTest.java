package ma.ensa.platformservice.config;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/** Where the links of the e-mails and of the payment pages lead. */
class PlatformPropertiesTest {

    private static String appUrl(String configured) {
        return new PlatformProperties(null, "https://maw3id.test", configured, null, null, null).appUrl();
    }

    @Test
    void staffLinksOpenTheStaffAddressWhenThereIsOne() {
        assertThat(appUrl("https://app.maw3id.test")).isEqualTo("https://app.maw3id.test");
    }

    @Test
    void otherwiseThePortalServesTheStaffToo() {
        assertThat(appUrl(null)).isEqualTo("https://maw3id.test");
        assertThat(appUrl("")).isEqualTo("https://maw3id.test");
    }
}
