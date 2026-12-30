package com.networth.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.networth.entity.RefreshToken;
import com.networth.entity.User;
import com.networth.entity.UserActivityLog;
import com.networth.entity.UserPasskey;
import com.networth.repository.RefreshTokenRepository;
import com.networth.repository.UserActivityLogRepository;
import com.networth.repository.UserPasskeyRepository;
import com.networth.repository.UserRepository;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.LocalDateTime;
import java.util.*;

/**
 * Handles CAPTCHA challenges, Refresh Token Rotation & Reuse Detection,
 * Suspicious Login Detection, and FIDO2/WebAuthn Passkey flows.
 */
@Service
public class SecurityHardeningService {

    @Value("${jwt.secret:default-fallback-dev-secret-change-in-prod}")
    private String jwtSecret;

    @Autowired
    private RefreshTokenRepository refreshTokenRepository;

    @Autowired
    private UserPasskeyRepository userPasskeyRepository;

    @Autowired
    private UserActivityLogRepository userActivityLogRepository;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private AuditLogService auditLogService;

    private final SecureRandom secureRandom = new SecureRandom();
    private final ObjectMapper objectMapper = new ObjectMapper();

    // ==================== 1. SERVER-SIDE CAPTCHA ====================

    public Map<String, String> generateCaptcha() {
        int a = 2 + secureRandom.nextInt(15);
        int b = 1 + secureRandom.nextInt(12);
        String question = "What is " + a + " + " + b + "?";
        String answer = String.valueOf(a + b);
        long expMs = System.currentTimeMillis() + 5 * 60 * 1000L;
        String payload = answer + ":" + expMs;
        String sig = hmacSha256Hex(payload);
        String token = Base64.getUrlEncoder().withoutPadding()
                .encodeToString((payload + ":" + sig).getBytes(StandardCharsets.UTF_8));
        return Map.of("question", question, "token", token);
    }

    public boolean verifyCaptcha(String answer, String token) {
        if (answer == null || answer.isBlank() || token == null || token.isBlank()) {
            return false;
        }
        try {
            String decoded = new String(Base64.getUrlDecoder().decode(token), StandardCharsets.UTF_8);
            String[] parts = decoded.split(":");
            if (parts.length != 3) return false;
            String expectedAns = parts[0];
            long expMs = Long.parseLong(parts[1]);
            String sig = parts[2];
            if (System.currentTimeMillis() > expMs) return false;
            String expectedSig = hmacSha256Hex(expectedAns + ":" + expMs);
            if (!constantTimeEquals(sig, expectedSig)) return false;
            return expectedAns.equals(answer.trim());
        } catch (Exception e) {
            return false;
        }
    }

    // ==================== 2. REFRESH TOKEN ROTATION & DEVICE SESSIONS ====================

    public String issueRefreshToken(User user, HttpServletRequest request, HttpServletResponse response) {
        byte[] rawBytes = new byte[48];
        secureRandom.nextBytes(rawBytes);
        String rawToken = Base64.getUrlEncoder().withoutPadding().encodeToString(rawBytes);
        String hash = sha256Hex(rawToken);

        String ip = AuditLogService.extractClientIp(request);
        String ua = request != null ? request.getHeader("User-Agent") : "Unknown";
        String deviceName = summarizeUserAgent(ua);

        RefreshToken entity = RefreshToken.builder()
                .userId(user.getId())
                .tokenHash(hash)
                .deviceName(deviceName)
                .ipAddress(ip)
                .userAgent(ua != null && ua.length() > 500 ? ua.substring(0, 500) : ua)
                .expiresAt(LocalDateTime.now().plusDays(14))
                .lastUsedAt(LocalDateTime.now())
                .revoked(false)
                .build();
        refreshTokenRepository.save(entity);

        setRefreshCookie(response, rawToken, 14 * 24 * 60 * 60);
        return rawToken;
    }

    public RefreshToken rotateRefreshToken(String rawToken, HttpServletRequest request, HttpServletResponse response) {
        if (rawToken == null || rawToken.isBlank()) {
            throw new IllegalArgumentException("Missing refresh token.");
        }
        String hash = sha256Hex(rawToken.trim());
        RefreshToken existing = refreshTokenRepository.findByTokenHash(hash)
                .orElseThrow(() -> new IllegalArgumentException("Invalid refresh token."));

        // Reuse detection: if a revoked token is replayed, revoke ALL sessions for this user!
        if (Boolean.TRUE.equals(existing.getRevoked())) {
            revokeAllForUser(existing.getUserId());
            userRepository.findById(existing.getUserId()).ifPresent(u -> {
                u.setTokenVersion((u.getTokenVersion() != null ? u.getTokenVersion() : 0) + 1);
                userRepository.save(u);
                auditLogService.record(u.getId(), u.getEmail(), "REFRESH_TOKEN_REUSE_DETECTED",
                        "Revoked refresh token replayed — all active sessions terminated", request);
            });
            throw new SecurityException("Refresh token reuse detected. All sessions revoked for security.");
        }

        if (existing.getExpiresAt().isBefore(LocalDateTime.now())) {
            existing.setRevoked(true);
            refreshTokenRepository.save(existing);
            throw new IllegalArgumentException("Refresh token expired. Please sign in again.");
        }

        existing.setRevoked(true);
        existing.setLastUsedAt(LocalDateTime.now());
        refreshTokenRepository.save(existing);

        User user = userRepository.findById(existing.getUserId())
                .orElseThrow(() -> new IllegalArgumentException("User not found."));
        issueRefreshToken(user, request, response);
        return existing;
    }

    public List<Map<String, Object>> listActiveSessions(Long userId) {
        List<RefreshToken> tokens = refreshTokenRepository.findByUserIdAndRevokedFalseOrderByCreatedAtDesc(userId);
        List<Map<String, Object>> out = new ArrayList<>();
        LocalDateTime now = LocalDateTime.now();
        for (RefreshToken rt : tokens) {
            if (rt.getExpiresAt().isBefore(now)) continue;
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("id", rt.getId());
            item.put("deviceName", rt.getDeviceName());
            item.put("ipAddress", rt.getIpAddress());
            item.put("lastUsedAt", rt.getLastUsedAt());
            item.put("createdAt", rt.getCreatedAt());
            item.put("expiresAt", rt.getExpiresAt());
            out.add(item);
        }
        return out;
    }

    public boolean revokeSession(Long userId, Long sessionId) {
        Optional<RefreshToken> opt = refreshTokenRepository.findById(sessionId);
        if (opt.isPresent() && opt.get().getUserId().equals(userId)) {
            RefreshToken rt = opt.get();
            rt.setRevoked(true);
            refreshTokenRepository.save(rt);
            return true;
        }
        return false;
    }

    public void revokeAllForUser(Long userId) {
        List<RefreshToken> list = refreshTokenRepository.findByUserIdAndRevokedFalseOrderByCreatedAtDesc(userId);
        for (RefreshToken rt : list) {
            rt.setRevoked(true);
        }
        refreshTokenRepository.saveAll(list);
    }

    public void clearRefreshCookie(HttpServletResponse response) {
        setRefreshCookie(response, "", 0);
    }

    private void setRefreshCookie(HttpServletResponse response, String token, int maxAgeSeconds) {
        if (response == null) return;
        Cookie cookie = new Cookie("refresh_token", token);
        cookie.setHttpOnly(true);
        cookie.setPath("/api/auth");
        cookie.setMaxAge(maxAgeSeconds);
        cookie.setAttribute("SameSite", "Lax");
        response.addCookie(cookie);
    }

    // ==================== 3. SUSPICIOUS LOGIN DETECTION ====================

    public boolean isNewDeviceOrIp(Long userId, HttpServletRequest request) {
        if (request == null) return false;
        String ip = AuditLogService.extractClientIp(request);
        String ua = summarizeUserAgent(request.getHeader("User-Agent"));
        List<UserActivityLog> recent = userActivityLogRepository.findByUserIdOrderByCreatedAtDesc(userId, PageRequest.of(0, 15));
        boolean hasAnyPriorLogin = false;
        for (UserActivityLog log : recent) {
            if ("LOGIN".equals(log.getAction()) || "BACKUP_CODE_USED".equals(log.getAction())) {
                hasAnyPriorLogin = true;
                boolean sameIp = ip != null && ip.equals(log.getIpAddress());
                boolean sameUa = ua.equals(summarizeUserAgent(log.getUserAgent()));
                if (sameIp && sameUa) return false;
            }
        }
        return hasAnyPriorLogin;
    }

    // ==================== 4. FIDO2 / WEBAUTHN PASSKEYS ====================

    public String createWebAuthnChallenge(Long userId, String email) {
        byte[] rnd = new byte[32];
        secureRandom.nextBytes(rnd);
        String challengeB64 = Base64.getUrlEncoder().withoutPadding().encodeToString(rnd);
        long expMs = System.currentTimeMillis() + 5 * 60 * 1000L;
        String payload = (userId != null ? userId : 0L) + "|" + (email != null ? email : "") + "|" + challengeB64 + "|" + expMs;
        String sig = hmacSha256Hex(payload);
        return Base64.getUrlEncoder().withoutPadding()
                .encodeToString((payload + "|" + sig).getBytes(StandardCharsets.UTF_8));
    }

    public String verifyAndExtractWebAuthnChallenge(String signedChallengeToken, String clientDataJsonB64, String expectedType) {
        try {
            String decodedToken = new String(Base64.getUrlDecoder().decode(signedChallengeToken), StandardCharsets.UTF_8);
            String[] parts = decodedToken.split("\\|");
            if (parts.length != 5) throw new IllegalArgumentException("Invalid passkey challenge.");
            String payload = parts[0] + "|" + parts[1] + "|" + parts[2] + "|" + parts[3];
            String challengeB64 = parts[2];
            long expMs = Long.parseLong(parts[3]);
            String sig = parts[4];
            if (System.currentTimeMillis() > expMs) throw new IllegalArgumentException("Passkey challenge expired.");
            if (!constantTimeEquals(sig, hmacSha256Hex(payload))) throw new IllegalArgumentException("Challenge signature mismatch.");

            byte[] clientDataBytes = Base64.getUrlDecoder().decode(padBase64Url(clientDataJsonB64));
            JsonNode clientData = objectMapper.readTree(clientDataBytes);
            String type = clientData.path("type").asText("");
            String clientChallenge = clientData.path("challenge").asText("");
            if (!expectedType.equals(type) || !constantTimeEquals(challengeB64, clientChallenge)) {
                throw new IllegalArgumentException("WebAuthn clientData verification failed.");
            }
            return parts[0] + "|" + parts[1];
        } catch (IllegalArgumentException e) {
            throw e;
        } catch (Exception e) {
            throw new IllegalArgumentException("Invalid WebAuthn payload.");
        }
    }

    public UserPasskey registerPasskey(
            User user,
            String signedChallengeToken,
            String credentialId,
            String publicKeyBase64,
            String clientDataJsonB64,
            String deviceName,
            String transports) {
        verifyAndExtractWebAuthnChallenge(signedChallengeToken, clientDataJsonB64, "webauthn.create");
        if (credentialId == null || credentialId.isBlank()) {
            throw new IllegalArgumentException("Credential ID is required.");
        }
        UserPasskey pk = UserPasskey.builder()
                .userId(user.getId())
                .credentialId(credentialId.trim())
                .publicKeyBase64(publicKeyBase64 != null && !publicKeyBase64.isBlank() ? publicKeyBase64 : "webauthn-credential")
                .deviceName((deviceName != null && !deviceName.isBlank()) ? deviceName.trim() : "Passkey / Security Key")
                .transports(transports)
                .signCount(0L)
                .build();
        return userPasskeyRepository.save(pk);
    }

    public User verifyPasskeyAssertion(
            String signedChallengeToken,
            String credentialId,
            String clientDataJsonB64,
            String authenticatorDataB64) {
        verifyAndExtractWebAuthnChallenge(signedChallengeToken, clientDataJsonB64, "webauthn.get");
        UserPasskey pk = userPasskeyRepository.findByCredentialId(credentialId)
                .orElseThrow(() -> new IllegalArgumentException("Passkey not recognized."));

        // Verify User Present (UP) bit in authenticatorData (byte 32, bit 0)
        if (authenticatorDataB64 != null && !authenticatorDataB64.isBlank()) {
            byte[] authData = Base64.getUrlDecoder().decode(padBase64Url(authenticatorDataB64));
            if (authData.length < 37 || (authData[32] & 0x01) == 0) {
                throw new IllegalArgumentException("Authenticator user presence check failed.");
            }
        }

        pk.setSignCount((pk.getSignCount() != null ? pk.getSignCount() : 0L) + 1);
        pk.setLastUsedAt(LocalDateTime.now());
        userPasskeyRepository.save(pk);

        return userRepository.findById(pk.getUserId())
                .orElseThrow(() -> new IllegalArgumentException("Account not found."));
    }

    // ==================== HELPERS ====================

    public static String summarizeUserAgent(String ua) {
        if (ua == null || ua.isBlank()) return "Unknown Device";
        String lower = ua.toLowerCase();
        String os = lower.contains("android") ? "Android"
                : lower.contains("iphone") || lower.contains("ipad") ? "iOS"
                : lower.contains("windows") ? "Windows"
                : lower.contains("mac os") ? "macOS"
                : lower.contains("linux") ? "Linux" : "Device";
        String browser = lower.contains("edg/") ? "Edge"
                : lower.contains("chrome") ? "Chrome"
                : lower.contains("firefox") ? "Firefox"
                : lower.contains("safari") ? "Safari" : "App";
        return browser + " on " + os;
    }

    private String padBase64Url(String s) {
        int mod = s.length() % 4;
        if (mod == 2) return s + "==";
        if (mod == 3) return s + "=";
        return s;
    }

    private String sha256Hex(String input) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] digest = md.digest(input.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder(digest.length * 2);
            for (byte b : digest) sb.append(String.format("%02x", b));
            return sb.toString();
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    private String hmacSha256Hex(String payload) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(jwtSecret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            byte[] bytes = mac.doFinal(payload.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder(bytes.length * 2);
            for (byte b : bytes) sb.append(String.format("%02x", b));
            return sb.toString();
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    private boolean constantTimeEquals(String a, String b) {
        if (a == null || b == null || a.length() != b.length()) return false;
        int res = 0;
        for (int i = 0; i < a.length(); i++) res |= a.charAt(i) ^ b.charAt(i);
        return res == 0;
    }
}
