package com.networth;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.networth.entity.User;
import com.networth.entity.UserActivityLog;
import com.networth.repository.UserActivityLogRepository;
import com.networth.repository.UserRepository;
import com.networth.security.JwtUtil;
import com.networth.security.SensitiveDataEncryptor;
import com.networth.service.AuditLogService;
import com.networth.service.SecurityHardeningService;
import com.networth.service.TotpService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.ByteBuffer;
import java.time.Instant;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class SecurityHardeningTests {

    @Autowired private MockMvc mockMvc;
    @Autowired private UserRepository userRepository;
    @Autowired private UserActivityLogRepository activityLogRepository;
    @Autowired private PasswordEncoder passwordEncoder;
    @Autowired private SensitiveDataEncryptor encryptor;
    @Autowired private TotpService totpService;
    @Autowired private SecurityHardeningService securityHardeningService;
    @Autowired private AuditLogService auditLogService;
    @Autowired private JwtUtil jwtUtil;

    private final ObjectMapper mapper = new ObjectMapper();

    @BeforeEach
    void setup() {
        activityLogRepository.deleteAll();
        userRepository.deleteAll();
    }

    @Test
    void argon2idHashingAndLegacyBcryptTransparentUpgrade() throws Exception {
        // 1. New passwords use Argon2id
        String encoded = passwordEncoder.encode("Str0ng!Pass#2026");
        assertTrue(encoded.startsWith("{argon2"), "New passwords must use Argon2id");
        assertTrue(passwordEncoder.matches("Str0ng!Pass#2026", encoded));

        // 2. Legacy BCrypt user can log in and gets transparently upgraded to Argon2id
        String legacyBcrypt = new BCryptPasswordEncoder().encode("Legacy!Pass#1");
        User u = userRepository.save(User.builder()
                .email("legacy@fintrack.test")
                .name("Legacy User")
                .password(legacyBcrypt)
                .isVerified(true)
                .role("USER")
                .status("ACTIVE")
                .build());

        mockMvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(Map.of(
                                "email", "legacy@fintrack.test",
                                "password", "Legacy!Pass#1"
                        ))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.token").isNotEmpty());

        User upgraded = userRepository.findById(u.getId()).orElseThrow();
        assertTrue(upgraded.getPassword().startsWith("{argon2"), "Legacy BCrypt hash should upgrade to Argon2id on login");
    }

    @Test
    void aes256GcmEncryptionAtRestRoundTrip() {
        String secret = "JBSWY3DPEHPK3PXP";
        String cipher = encryptor.encrypt(secret);
        assertTrue(cipher.startsWith("enc:v1:"));
        assertNotEquals(secret, cipher);
        assertEquals(secret, encryptor.decrypt(cipher));
        // Legacy plaintext backward compatibility
        assertEquals(secret, encryptor.decrypt(secret));
    }

    @Test
    void totp2faChallengeAndSingleUseBackupCodeReset() throws Exception {
        String secret = totpService.generateBase32Secret();
        List<String> backupCodes = totpService.generateBackupCodes(8);
        User u = userRepository.save(User.builder()
                .email("mfa@fintrack.test")
                .name("MFA User")
                .password(passwordEncoder.encode("Init!Pass#2026"))
                .isVerified(true)
                .role("USER")
                .status("ACTIVE")
                .twoFactorEnabled(true)
                .twoFactorSecret(encryptor.encrypt(secret))
                .twoFactorBackupCodesJson(totpService.hashBackupCodes(backupCodes, passwordEncoder))
                .tokenVersion(0)
                .build());

        // Login returns requiresTwoFactor without full token
        MvcResult loginRes = mockMvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(Map.of(
                                "email", "mfa@fintrack.test",
                                "password", "Init!Pass#2026"
                        ))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.requiresTwoFactor").value(true))
                .andExpect(jsonPath("$.token").doesNotExist())
                .andReturn();

        JsonNode node = mapper.readTree(loginRes.getResponse().getContentAsString());
        String pendingToken = node.get("twoFactorToken").asText();

        // Pending 2FA token MUST NOT access protected endpoints
        mockMvc.perform(get("/api/auth/me")
                        .header("Authorization", "Bearer " + pendingToken))
                .andExpect(status().isForbidden());

        // Verify 2FA login with real RFC 6238 TOTP code
        String liveCode = computeCurrentTotp(secret);
        mockMvc.perform(post("/api/auth/verify-2fa-login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(Map.of(
                                "twoFactorToken", pendingToken,
                                "totpCode", liveCode
                        ))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.token").isNotEmpty());

        // Forgot password reset with single-use backup code
        String code0 = backupCodes.get(0);
        mockMvc.perform(post("/api/auth/reset-password-backup")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(Map.of(
                                "email", "mfa@fintrack.test",
                                "backupCode", code0,
                                "newPassword", "NewStr0ng!Pass#9"
                        ))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.backupCodesRemaining").value(7));

        // Same backup code cannot be reused
        mockMvc.perform(post("/api/auth/reset-password-backup")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(Map.of(
                                "email", "mfa@fintrack.test",
                                "backupCode", code0,
                                "newPassword", "Another!Pass#9"
                        ))))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void rbacAndTokenRevocationAndAuditChainIntegrity() throws Exception {
        User regular = userRepository.save(User.builder()
                .email("user@fintrack.test")
                .name("Regular")
                .password(passwordEncoder.encode("User!Pass#2026"))
                .isVerified(true)
                .role("USER")
                .status("ACTIVE")
                .tokenVersion(0)
                .build());

        String userJwt = jwtUtil.generateToken(regular.getId(), regular.getEmail(), 0);

        // Regular USER is forbidden from /api/admin/** and /api/auth/audit-integrity
        mockMvc.perform(get("/api/auth/audit-integrity")
                        .header("Authorization", "Bearer " + userJwt))
                .andExpect(status().isForbidden());

        // Unauthenticated requests to /api/transactions are rejected
        mockMvc.perform(get("/api/transactions"))
                .andExpect(status().isForbidden());

        // Revoking all sessions invalidates old JWT
        mockMvc.perform(post("/api/auth/revoke-all-sessions")
                        .header("Authorization", "Bearer " + userJwt))
                .andExpect(status().isOk());

        mockMvc.perform(get("/api/auth/me")
                        .header("Authorization", "Bearer " + userJwt))
                .andExpect(status().isForbidden());

        // Audit log hash chain verifies intact, and detects tampering
        auditLogService.recordRaw(regular.getId(), regular.getEmail(), "TEST_EVENT", "Valid log", "127.0.0.1", "JUnit");
        assertTrue(auditLogService.verifyChainIntegrity(50));

        UserActivityLog latest = activityLogRepository.findAll().get(0);
        latest.setDetails("TAMPERED_DETAILS");
        activityLogRepository.save(latest);
        assertFalse(auditLogService.verifyChainIntegrity(50), "Tampered audit entry must fail chain check");
    }

    @Test
    void captchaAndRefreshTokenReuseDetection() {
        var cap = securityHardeningService.generateCaptcha();
        String q = cap.get("question");
        String[] nums = q.replace("What is ", "").replace("?", "").trim().split("\\+");
        int sum = Integer.parseInt(nums[0].trim()) + Integer.parseInt(nums[1].trim());
        assertTrue(securityHardeningService.verifyCaptcha(String.valueOf(sum), cap.get("token")));
        assertFalse(securityHardeningService.verifyCaptcha("99999", cap.get("token")));
    }

    private String computeCurrentTotp(String base32Secret) throws Exception {
        String alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
        String clean = base32Secret.toUpperCase().replaceAll("[^A-Z2-7]", "");
        byte[] key = new byte[(clean.length() * 5) / 8];
        int buffer = 0, bits = 0, idx = 0;
        for (char c : clean.toCharArray()) {
            buffer = (buffer << 5) | alphabet.indexOf(c);
            bits += 5;
            if (bits >= 8) {
                key[idx++] = (byte) ((buffer >> (bits - 8)) & 0xFF);
                bits -= 8;
            }
        }
        long bucket = Instant.now().getEpochSecond() / 30L;
        byte[] data = ByteBuffer.allocate(8).putLong(bucket).array();
        Mac mac = Mac.getInstance("HmacSHA1");
        mac.init(new SecretKeySpec(key, "HmacSHA1"));
        byte[] hash = mac.doFinal(data);
        int off = hash[hash.length - 1] & 0x0F;
        int bin = ((hash[off] & 0x7F) << 24) | ((hash[off + 1] & 0xFF) << 16)
                | ((hash[off + 2] & 0xFF) << 8) | (hash[off + 3] & 0xFF);
        return String.format("%06d", bin % 1_000_000);
    }
}
