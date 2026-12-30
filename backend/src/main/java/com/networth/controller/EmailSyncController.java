package com.networth.controller;

import com.networth.entity.EmailAutoSyncConfig;
import com.networth.repository.EmailAutoSyncConfigRepository;
import com.networth.security.UserPrincipal;
import com.networth.service.EmailTransactionSyncService;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/email-sync")
public class EmailSyncController {

    @Autowired
    private com.networth.security.SensitiveDataEncryptor sensitiveDataEncryptor;

    @Autowired
    private EmailAutoSyncConfigRepository configRepository;

    @Autowired
    private EmailTransactionSyncService syncService;

    @GetMapping("/config")
    public ResponseEntity<Map<String, Object>> getConfig(@AuthenticationPrincipal UserPrincipal principal) {
        if (principal == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(Map.of("success", false, "message", "Unauthorized"));
        }
        EmailAutoSyncConfig cfg = configRepository.findByUserId(principal.getId()).orElse(null);
        Map<String, Object> data = new LinkedHashMap<>();
        if (cfg != null) {
            data.put("enabled", Boolean.TRUE.equals(cfg.getEnabled()));
            data.put("emailAddress", cfg.getEmailAddress() != null ? cfg.getEmailAddress() : "");
            data.put("hasPassword", cfg.getAppPassword() != null && !cfg.getAppPassword().isBlank());
            data.put("imapHost", cfg.getImapHost() != null ? cfg.getImapHost() : "imap.gmail.com");
            data.put("imapPort", cfg.getImapPort() != null ? cfg.getImapPort() : 993);
            data.put("foldersCsv", cfg.getFoldersCsv() != null ? cfg.getFoldersCsv() : "INBOX");
            data.put("lastSyncedAt", cfg.getLastSyncedAt());
            data.put("lastSyncStatus", cfg.getLastSyncStatus());
            data.put("lastImportedCount", cfg.getLastImportedCount());
        } else {
            data.put("enabled", false);
            data.put("emailAddress", "");
            data.put("hasPassword", false);
            data.put("imapHost", "imap.gmail.com");
            data.put("imapPort", 993);
            data.put("foldersCsv", "INBOX");
        }
        return ResponseEntity.ok(Map.of("success", true, "data", data));
    }

    @PutMapping("/config")
    public ResponseEntity<Map<String, Object>> saveConfig(
            @AuthenticationPrincipal UserPrincipal principal,
            @RequestBody Map<String, Object> body) {
        if (principal == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(Map.of("success", false, "message", "Unauthorized"));
        }
        EmailAutoSyncConfig cfg = configRepository.findByUserId(principal.getId())
                .orElse(EmailAutoSyncConfig.builder().userId(principal.getId()).build());

        boolean wasEnabled = Boolean.TRUE.equals(cfg.getEnabled());
        if (body.containsKey("enabled")) cfg.setEnabled(Boolean.TRUE.equals(body.get("enabled")));
        if (cfg.getSyncFromAt() == null || (!wasEnabled && Boolean.TRUE.equals(cfg.getEnabled()))) {
            cfg.setSyncFromAt(java.time.LocalDateTime.now());
        }
        if (body.containsKey("emailAddress")) cfg.setEmailAddress(String.valueOf(body.get("emailAddress")).trim());
        if (body.get("appPassword") != null && !String.valueOf(body.get("appPassword")).trim().isEmpty()) {
            cfg.setAppPassword(sensitiveDataEncryptor.encrypt(String.valueOf(body.get("appPassword")).trim()));
        }
        if (body.containsKey("imapHost") && body.get("imapHost") != null) {
            cfg.setImapHost(String.valueOf(body.get("imapHost")).trim());
        }
        if (body.containsKey("imapPort") && body.get("imapPort") != null) {
            try { cfg.setImapPort(Integer.parseInt(String.valueOf(body.get("imapPort")))); } catch (Exception ignored) {}
        }
        if (body.containsKey("foldersCsv") && body.get("foldersCsv") != null) {
            cfg.setFoldersCsv(String.valueOf(body.get("foldersCsv")).trim());
        }
        configRepository.save(cfg);
        return ResponseEntity.ok(Map.of("success", true, "message", "Email Auto-Sync settings saved."));
    }

    @GetMapping("/folders")
    public ResponseEntity<Map<String, Object>> listFolders(@AuthenticationPrincipal UserPrincipal principal) {
        if (principal == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(Map.of("success", false, "message", "Unauthorized"));
        }
        try {
            EmailAutoSyncConfig cfg = configRepository.findByUserId(principal.getId())
                    .orElseThrow(() -> new IllegalArgumentException("Save your email & App Password first."));
            List<String> folders = syncService.listMailboxFolders(
                    cfg.getImapHost(), cfg.getImapPort() != null ? cfg.getImapPort() : 993,
                    cfg.getEmailAddress(), sensitiveDataEncryptor.decrypt(cfg.getAppPassword())
            );
            return ResponseEntity.ok(Map.of("success", true, "data", folders));
        } catch (Exception e) {
            return ResponseEntity.badRequest().body(Map.of("success", false, "message", e.getMessage()));
        }
    }

    @PostMapping("/sync-now")
    public ResponseEntity<Map<String, Object>> syncNow(@AuthenticationPrincipal UserPrincipal principal) {
        if (principal == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(Map.of("success", false, "message", "Unauthorized"));
        }
        try {
            Map<String, Object> result = syncService.syncNow(principal.getId());
            return ResponseEntity.ok(Map.of("success", true, "data", result));
        } catch (Exception e) {
            return ResponseEntity.badRequest().body(Map.of("success", false, "message", e.getMessage()));
        }
    }
}
