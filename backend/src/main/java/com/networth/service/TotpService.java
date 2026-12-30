package com.networth.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.networth.entity.User;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.net.URLEncoder;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;

/**
 * Standard RFC 6238 TOTP (Google Authenticator / Microsoft Authenticator)
 * and single-use BCrypt-hashed backup recovery codes service.
 */
@Service
public class TotpService {

    private static final String BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
    private static final String BACKUP_CODE_CHARS = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
    private static final int SECRET_BYTES = 20;
    private static final int TIME_STEP_SECONDS = 30;
    private static final int CODE_DIGITS = 6;
    private static final int ALLOWED_DRIFT_STEPS = 1; // +/- 30 seconds

    private final SecureRandom secureRandom = new SecureRandom();
    private final ObjectMapper objectMapper = new ObjectMapper();

    public String generateBase32Secret() {
        byte[] bytes = new byte[SECRET_BYTES];
        secureRandom.nextBytes(bytes);
        return encodeBase32(bytes);
    }

    public String buildOtpAuthUri(String accountEmail, String base32Secret) {
        String label = urlEncode("FinTrack:" + (accountEmail != null ? accountEmail : "user"));
        String issuer = urlEncode("FinTrack");
        return "otpauth://totp/" + label
                + "?secret=" + base32Secret
                + "&issuer=" + issuer
                + "&algorithm=SHA1&digits=" + CODE_DIGITS
                + "&period=" + TIME_STEP_SECONDS;
    }

    public boolean verifyCode(String base32Secret, String rawCode) {
        if (base32Secret == null || base32Secret.isBlank() || rawCode == null) {
            return false;
        }
        String code = rawCode.replaceAll("\\s+", "").trim();
        if (!code.matches("\\d{6}")) {
            return false;
        }

        byte[] key = decodeBase32(base32Secret);
        if (key.length == 0) {
            return false;
        }

        long currentBucket = Instant.now().getEpochSecond() / TIME_STEP_SECONDS;
        for (int offset = -ALLOWED_DRIFT_STEPS; offset <= ALLOWED_DRIFT_STEPS; offset++) {
            String expected = generateTotpForBucket(key, currentBucket + offset);
            if (constantTimeEquals(expected, code)) {
                return true;
            }
        }
        return false;
    }

    public List<String> generateBackupCodes(int count) {
        List<String> codes = new ArrayList<>();
        for (int i = 0; i < count; i++) {
            StringBuilder sb = new StringBuilder(9);
            for (int j = 0; j < 8; j++) {
                if (j == 4) sb.append('-');
                sb.append(BACKUP_CODE_CHARS.charAt(secureRandom.nextInt(BACKUP_CODE_CHARS.length())));
            }
            codes.add(sb.toString());
        }
        return codes;
    }

    public String hashBackupCodes(List<String> plainCodes, PasswordEncoder encoder) {
        try {
            List<String> hashes = new ArrayList<>();
            for (String code : plainCodes) {
                hashes.add(encoder.encode(normalizeBackupCode(code)));
            }
            return objectMapper.writeValueAsString(hashes);
        } catch (Exception e) {
            throw new RuntimeException("Failed to serialize backup codes", e);
        }
    }

    public int countRemainingBackupCodes(User user) {
        return readBackupHashes(user).size();
    }

    public boolean consumeBackupCode(User user, String rawCode, PasswordEncoder encoder) {
        if (user == null || rawCode == null || rawCode.isBlank()) {
            return false;
        }
        String normalized = normalizeBackupCode(rawCode);
        if (normalized.length() < 6) {
            return false;
        }

        List<String> hashes = readBackupHashes(user);
        int matchedIndex = -1;
        for (int i = 0; i < hashes.size(); i++) {
            if (encoder.matches(normalized, hashes.get(i))) {
                matchedIndex = i;
                break;
            }
        }
        if (matchedIndex == -1) {
            return false;
        }

        hashes.remove(matchedIndex);
        try {
            user.setTwoFactorBackupCodesJson(objectMapper.writeValueAsString(hashes));
        } catch (Exception e) {
            throw new RuntimeException("Failed to update backup codes", e);
        }
        return true;
    }

    public void validateStrongPassword(String password) {
        if (password == null || password.length() < 8) {
            throw new IllegalArgumentException("Password must be at least 8 characters long.");
        }
        boolean hasUpper = false;
        boolean hasLower = false;
        boolean hasDigit = false;
        boolean hasSpecial = false;
        for (char ch : password.toCharArray()) {
            if (Character.isUpperCase(ch)) hasUpper = true;
            else if (Character.isLowerCase(ch)) hasLower = true;
            else if (Character.isDigit(ch)) hasDigit = true;
            else hasSpecial = true;
        }
        if (!hasUpper || !hasLower || !hasDigit || !hasSpecial) {
            throw new IllegalArgumentException(
                    "Password must include uppercase, lowercase, a number, and a special character (e.g., @, #, $, !).");
        }
    }

    private List<String> readBackupHashes(User user) {
        if (user == null || user.getTwoFactorBackupCodesJson() == null || user.getTwoFactorBackupCodesJson().isBlank()) {
            return new ArrayList<>();
        }
        try {
            List<String> parsed = objectMapper.readValue(
                    user.getTwoFactorBackupCodesJson(),
                    new TypeReference<List<String>>() {});
            return parsed != null ? new ArrayList<>(parsed) : new ArrayList<>();
        } catch (Exception e) {
            return new ArrayList<>();
        }
    }

    private String normalizeBackupCode(String raw) {
        return raw.toUpperCase().replaceAll("[^A-Z0-9]", "");
    }

    private String generateTotpForBucket(byte[] key, long bucket) {
        try {
            byte[] data = ByteBuffer.allocate(8).putLong(bucket).array();
            Mac mac = Mac.getInstance("HmacSHA1");
            mac.init(new SecretKeySpec(key, "HmacSHA1"));
            byte[] hash = mac.doFinal(data);

            int offset = hash[hash.length - 1] & 0x0F;
            int binary = ((hash[offset] & 0x7F) << 24)
                    | ((hash[offset + 1] & 0xFF) << 16)
                    | ((hash[offset + 2] & 0xFF) << 8)
                    | (hash[offset + 3] & 0xFF);
            int otp = binary % (int) Math.pow(10, CODE_DIGITS);
            return String.format("%0" + CODE_DIGITS + "d", otp);
        } catch (Exception e) {
            throw new RuntimeException("TOTP generation failed", e);
        }
    }

    private String encodeBase32(byte[] data) {
        StringBuilder sb = new StringBuilder((data.length * 8 + 4) / 5);
        int buffer = 0;
        int bitsLeft = 0;
        for (byte b : data) {
            buffer = (buffer << 8) | (b & 0xFF);
            bitsLeft += 8;
            while (bitsLeft >= 5) {
                sb.append(BASE32_ALPHABET.charAt((buffer >> (bitsLeft - 5)) & 0x1F));
                bitsLeft -= 5;
            }
        }
        if (bitsLeft > 0) {
            sb.append(BASE32_ALPHABET.charAt((buffer << (5 - bitsLeft)) & 0x1F));
        }
        return sb.toString();
    }

    private byte[] decodeBase32(String base32) {
        String clean = base32.toUpperCase().replaceAll("[^A-Z2-7]", "");
        byte[] out = new byte[(clean.length() * 5) / 8];
        int buffer = 0;
        int bitsLeft = 0;
        int idx = 0;
        for (int i = 0; i < clean.length(); i++) {
            int val = BASE32_ALPHABET.indexOf(clean.charAt(i));
            if (val < 0) continue;
            buffer = (buffer << 5) | val;
            bitsLeft += 5;
            if (bitsLeft >= 8) {
                out[idx++] = (byte) ((buffer >> (bitsLeft - 8)) & 0xFF);
                bitsLeft -= 8;
            }
        }
        if (idx == out.length) return out;
        byte[] trimmed = new byte[idx];
        System.arraycopy(out, 0, trimmed, 0, idx);
        return trimmed;
    }

    private boolean constantTimeEquals(String a, String b) {
        if (a == null || b == null || a.length() != b.length()) return false;
        int result = 0;
        for (int i = 0; i < a.length(); i++) {
            result |= a.charAt(i) ^ b.charAt(i);
        }
        return result == 0;
    }

    private String urlEncode(String val) {
        return URLEncoder.encode(val, StandardCharsets.UTF_8).replace("+", "%20");
    }
}
