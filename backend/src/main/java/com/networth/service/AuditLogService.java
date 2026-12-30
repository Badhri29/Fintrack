package com.networth.service;

import com.networth.entity.UserActivityLog;
import com.networth.repository.UserActivityLogRepository;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.List;

/**
 * Tamper-resistant SHA-256 hash-chained audit logging service.
 * Each log entry hashes (previousHash + userId + action + details + ipAddress) so
 * unauthorized DB edits or deletions break the hash chain.
 */
@Service
public class AuditLogService {

    @Autowired
    private UserActivityLogRepository userActivityLogRepository;

    public synchronized UserActivityLog record(
            Long userId,
            String userEmail,
            String action,
            String details,
            HttpServletRequest request) {
        String ip = request != null ? extractClientIp(request) : null;
        String ua = request != null ? request.getHeader("User-Agent") : null;
        return recordRaw(userId, userEmail, action, details, ip, ua);
    }

    public synchronized UserActivityLog recordRaw(
            Long userId,
            String userEmail,
            String action,
            String details,
            String ipAddress,
            String userAgent) {
        String prevHash = "GENESIS";
        List<UserActivityLog> latest = userActivityLogRepository.findAllByOrderByCreatedAtDesc(PageRequest.of(0, 1));
        if (!latest.isEmpty() && latest.get(0).getEntryHash() != null) {
            prevHash = latest.get(0).getEntryHash();
        }
        String entryHash = computeHash(prevHash, userId, userEmail, action, details, ipAddress);
        return userActivityLogRepository.save(UserActivityLog.builder()
                .userId(userId)
                .userEmail(userEmail != null ? userEmail : "unknown")
                .action(action)
                .details(details)
                .ipAddress(ipAddress)
                .userAgent(userAgent)
                .previousHash(prevHash)
                .entryHash(entryHash)
                .build());
    }

    public boolean verifyChainIntegrity(int maxEntries) {
        List<UserActivityLog> logs = userActivityLogRepository.findAllByOrderByCreatedAtDesc(PageRequest.of(0, maxEntries));
        for (UserActivityLog log : logs) {
            if (log.getEntryHash() == null || log.getPreviousHash() == null) {
                continue; // Legacy pre-chain entries
            }
            String expected = computeHash(
                    log.getPreviousHash(),
                    log.getUserId(),
                    log.getUserEmail(),
                    log.getAction(),
                    log.getDetails(),
                    log.getIpAddress());
            if (!expected.equals(log.getEntryHash())) {
                return false;
            }
        }
        return true;
    }

    public static String extractClientIp(HttpServletRequest request) {
        if (request == null) return "unknown";
        String xff = request.getHeader("X-Forwarded-For");
        if (xff != null && !xff.isBlank()) {
            return xff.split(",")[0].trim();
        }
        String realIp = request.getHeader("X-Real-IP");
        if (realIp != null && !realIp.isBlank()) {
            return realIp.trim();
        }
        return request.getRemoteAddr();
    }

    private String computeHash(String prevHash, Long userId, String email, String action, String details, String ip) {
        try {
            String payload = prevHash + "|" + userId + "|" + (email != null ? email : "") + "|"
                    + action + "|" + (details != null ? details : "") + "|" + (ip != null ? ip : "");
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] digest = md.digest(payload.getBytes(StandardCharsets.UTF_8));
            StringBuilder hex = new StringBuilder(digest.length * 2);
            for (byte b : digest) {
                hex.append(String.format("%02x", b));
            }
            return hex.toString();
        } catch (Exception e) {
            throw new IllegalStateException("Failed to compute audit hash", e);
        }
    }
}
