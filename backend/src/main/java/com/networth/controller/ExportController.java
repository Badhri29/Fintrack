package com.networth.controller;

import com.networth.entity.User;
import com.networth.repository.UserRepository;
import com.networth.security.UserPrincipal;
import com.networth.service.EmailService;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.*;

@RestController
@RequestMapping("/api/export")
public class ExportController {

    @Autowired
    private EmailService emailService;

    @Autowired
    private UserRepository userRepository;

    @Value("${spring.mail.username:}")
    private String mailUsername;

    @PostMapping("/send-email")
    public ResponseEntity<?> sendBackupEmail(
            @AuthenticationPrincipal UserPrincipal principal,
            @RequestBody Map<String, Object> body) {
        if (principal == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                    .body(Map.of("success", false, "message", "Authentication required"));
        }

        String csvContent = body.get("csvContent") != null ? String.valueOf(body.get("csvContent")) : null;
        String csvFilename = body.get("csvFilename") != null ? String.valueOf(body.get("csvFilename"))
                : ("FinTrack_Transactions_" + LocalDate.now() + ".csv");
        String jsonContent = body.get("jsonContent") != null ? String.valueOf(body.get("jsonContent")) : null;
        String jsonFilename = body.get("jsonFilename") != null ? String.valueOf(body.get("jsonFilename"))
                : ("FinTrack_Full_Workspace_" + LocalDate.now() + ".json");

        List<Map<String, Object>> attachments = new ArrayList<>();
        if (csvContent != null && !csvContent.trim().isEmpty()) {
            attachments.add(Map.of(
                    "filename", csvFilename,
                    "bytes", csvContent.getBytes(StandardCharsets.UTF_8),
                    "mimeType", "text/csv"
            ));
        }
        if (jsonContent != null && !jsonContent.trim().isEmpty()) {
            attachments.add(Map.of(
                    "filename", jsonFilename,
                    "bytes", jsonContent.getBytes(StandardCharsets.UTF_8),
                    "mimeType", "application/json"
            ));
        }

        if (attachments.isEmpty()) {
            return ResponseEntity.badRequest()
                    .body(Map.of("success", false, "message", "Please select at least one export format (CSV or JSON)."));
        }

        // Resolve admin recipient email (ADMIN user -> configured mail username -> current user)
        String recipientEmail = userRepository.findAll().stream()
                .filter(u -> "ADMIN".equalsIgnoreCase(u.getRole()) && u.getEmail() != null && !u.getEmail().isBlank())
                .map(User::getEmail)
                .findFirst()
                .orElse(null);

        if (recipientEmail == null || recipientEmail.isBlank()) {
            recipientEmail = (mailUsername != null && !mailUsername.isBlank()) ? mailUsername.trim() : principal.getEmail();
        }

        String fileList = String.join(", ", attachments.stream()
                .map(a -> String.valueOf(a.get("filename")))
                .toList());

        String subject = "FinTrack Data Backup — " + LocalDate.now();
        String html = "<div style='font-family:Inter,Arial,sans-serif;padding:20px;color:#0F172A;'>"
                + "<h2 style='margin:0 0 8px;color:#4F46E5;'>FinTrack Data Backup</h2>"
                + "<p style='margin:0 0 12px;color:#334155;'>Requested by <strong>" + principal.getEmail() + "</strong> on " + LocalDate.now() + ".</p>"
                + "<p style='margin:0 0 16px;color:#334155;'>Attached file(s): <strong>" + fileList + "</strong></p>"
                + "<p style='font-size:12px;color:#64748B;'>Keep this backup stored safely.</p>"
                + "</div>";

        boolean sent = emailService.sendBackupEmailWithAttachments(recipientEmail, subject, html, attachments);
        if (!sent) {
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                    .body(Map.of("success", false, "message", "Failed to send backup email. Please check SMTP configuration."));
        }

        return ResponseEntity.ok(Map.of(
                "success", true,
                "message", "Backup email sent to " + recipientEmail + " with " + attachments.size() + " file(s).",
                "recipient", recipientEmail,
                "attachments", attachments.size()
        ));
    }
}
