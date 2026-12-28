package com.networth.controller;

import com.networth.security.UserPrincipal;
import com.networth.service.GeminiVisionService;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

@RestController
@RequestMapping("/api/ai")
public class AiController {

    @Autowired
    private GeminiVisionService geminiVisionService;

    @GetMapping("/status")
    public ResponseEntity<Map<String, Object>> getStatus(@AuthenticationPrincipal UserPrincipal principal) {
        if (principal == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                    .body(Map.of("success", false, "message", "Unauthorized"));
        }
        return ResponseEntity.ok(Map.of(
                "success", true,
                "configured", geminiVisionService.isConfigured()
        ));
    }

    @PostMapping("/analyze-card-photo")
    public ResponseEntity<Map<String, Object>> analyzeCardPhoto(
            @AuthenticationPrincipal UserPrincipal principal,
            @RequestBody Map<String, Object> body) {
        if (principal == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                    .body(Map.of("success", false, "message", "Unauthorized"));
        }
        if (principal.isViewOnly()) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN)
                    .body(Map.of("success", false, "message", "View-only members cannot upload card photos"));
        }

        try {
            String imageBase64 = body.get("imageBase64") != null ? body.get("imageBase64").toString() : "";
            String mimeType = body.get("mimeType") != null ? body.get("mimeType").toString() : "image/jpeg";
            Map<String, Object> analysis = geminiVisionService.analyzeCardPhoto(imageBase64, mimeType);
            return ResponseEntity.ok(Map.of("success", true, "data", analysis));
        } catch (IllegalStateException e) {
            return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
                    .body(Map.of("success", false, "configured", false, "message", e.getMessage()));
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest()
                    .body(Map.of("success", false, "message", e.getMessage()));
        } catch (Exception e) {
            return ResponseEntity.status(HttpStatus.BAD_GATEWAY)
                    .body(Map.of("success", false, "message", e.getMessage()));
        }
    }
}
