package ma.ensa.platformservice.organization;

import java.net.URI;
import java.util.Base64;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * What an organization's logo may be: nothing, the HTTPS address of a picture, or a picture imported
 * from the settings page (PNG, JPEG or WebP, made small by the browser). Never an SVG, which can
 * carry a script: the page is public.
 */
final class WorkspaceLogo {

    /** A picture of 256 x 256 pixels, base64, even when it does not compress. */
    static final int MAX_LENGTH = 400_000;
    private static final int MAX_ADDRESS = 600;
    private static final Pattern PICTURE = Pattern.compile("data:image/(png|jpeg|webp);base64,(.+)", Pattern.DOTALL);

    private WorkspaceLogo() {
    }

    static boolean valid(String value) {
        if (value.isEmpty()) return true;
        if (value.length() > MAX_LENGTH) return false;
        if (value.startsWith("data:")) return picture(value);
        if (value.length() > MAX_ADDRESS) return false;
        try {
            URI uri = URI.create(value);
            return "https".equalsIgnoreCase(uri.getScheme()) && uri.getHost() != null && uri.getUserInfo() == null;
        } catch (IllegalArgumentException e) {
            return false;
        }
    }

    /** The content is what the type announces, not only the label. */
    private static boolean picture(String value) {
        Matcher parts = PICTURE.matcher(value);
        if (!parts.matches()) return false;
        byte[] content;
        try {
            content = Base64.getDecoder().decode(parts.group(2));
        } catch (IllegalArgumentException e) {
            return false;
        }
        return switch (parts.group(1)) {
            case "png" -> bytes(content, 0, 0x89, 'P', 'N', 'G', '\r', '\n', 0x1A, '\n');
            case "jpeg" -> bytes(content, 0, 0xFF, 0xD8, 0xFF);
            default -> bytes(content, 0, 'R', 'I', 'F', 'F') && bytes(content, 8, 'W', 'E', 'B', 'P');
        };
    }

    private static boolean bytes(byte[] content, int from, int... expected) {
        if (content.length < from + expected.length) return false;
        for (int i = 0; i < expected.length; i++) {
            if ((content[from + i] & 0xFF) != expected[i]) return false;
        }
        return true;
    }
}
