package com.networth.controller;

import com.networth.security.UserPrincipal;
import com.networth.service.GeminiVisionService;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.List;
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
                "configured", geminiVisionService.isConfigured(),
                "model", geminiVisionService.getModel(),
                "usage", geminiVisionService.getUsageSnapshot()
        ));
    }

    @PostMapping("/chat")
    @SuppressWarnings("unchecked")
    public ResponseEntity<Map<String, Object>> chat(
            @AuthenticationPrincipal UserPrincipal principal,
            @RequestBody Map<String, Object> body) {
        if (principal == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                    .body(Map.of("success", false, "message", "Unauthorized"));
        }
        try {
            String message = body.get("message") != null ? body.get("message").toString() : "";
            List<Map<String, Object>> history = body.get("history") instanceof List<?>
                    ? (List<Map<String, Object>>) body.get("history")
                    : List.of();
            Map<String, Object> context = body.get("context") instanceof Map<?, ?>
                    ? (Map<String, Object>) body.get("context")
                    : Map.of();

            Map<String, Object> result = geminiVisionService.chatFinanceAssistant(message, history, context);
            return ResponseEntity.ok(Map.of("success", true, "data", result));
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

    @PostMapping("/tts")
    public ResponseEntity<Map<String, Object>> synthesizeSpeech(
            @AuthenticationPrincipal UserPrincipal principal,
            @RequestBody Map<String, Object> body) {
        if (principal == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                    .body(Map.of("success", false, "message", "Unauthorized"));
        }
        try {
            String text = body.get("text") != null ? body.get("text").toString() : "";
            String voice = body.get("voice") != null ? body.get("voice").toString() : "Kore";
            String style = body.get("style") != null ? body.get("style").toString() : null;
            Map<String, Object> result = geminiVisionService.synthesizeSpeech(text, voice, style);
            return ResponseEntity.ok(Map.of("success", true, "data", result));
        } catch (IllegalStateException e) {
            return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
                    .body(Map.of("success", false, "message", e.getMessage()));
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest()
                    .body(Map.of("success", false, "message", e.getMessage()));
        } catch (Exception e) {
            return ResponseEntity.status(HttpStatus.BAD_GATEWAY)
                    .body(Map.of("success", false, "message", e.getMessage()));
        }
    }

    @PostMapping("/voices/replicated")
    public ResponseEntity<Map<String, Object>> createReplicatedVoice(
            @AuthenticationPrincipal UserPrincipal principal,
            @RequestBody Map<String, Object> body) {
        if (principal == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                    .body(Map.of("success", false, "message", "Unauthorized"));
        }
        try {
            String displayName = body.get("displayName") != null ? body.get("displayName").toString() : "My Voice";
            String sourceAudio = body.get("sourceAudioBase64") != null ? body.get("sourceAudioBase64").toString() : "";
            String consentAudio = body.get("consentAudioBase64") != null ? body.get("consentAudioBase64").toString() : "";
            Map<String, Object> result = geminiVisionService.createReplicatedVoice(displayName, sourceAudio, consentAudio);
            return ResponseEntity.ok(Map.of("success", true, "data", result));
        } catch (IllegalStateException e) {
            return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
                    .body(Map.of("success", false, "message", e.getMessage()));
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest()
                    .body(Map.of("success", false, "message", e.getMessage()));
        } catch (Exception e) {
            return ResponseEntity.status(HttpStatus.BAD_GATEWAY)
                    .body(Map.of("success", false, "message", e.getMessage()));
        }
    }

    @DeleteMapping("/voices/{voiceId}")
    public ResponseEntity<Map<String, Object>> deleteReplicatedVoice(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable String voiceId) {
        if (principal == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                    .body(Map.of("success", false, "message", "Unauthorized"));
        }
        geminiVisionService.deleteReplicatedVoice(voiceId);
        return ResponseEntity.ok(Map.of("success", true));
    }
}
