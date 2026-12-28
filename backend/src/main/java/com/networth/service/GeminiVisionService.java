package com.networth.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.*;

@Service
public class GeminiVisionService {

    @Value("${gemini.api.key:}")
    private String apiKey;

    @Value("${gemini.model:gemini-3.5-flash-lite}")
    private String model;

    private final ObjectMapper objectMapper = new ObjectMapper();
    private final HttpClient httpClient = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(10))
            .build();

    public boolean isConfigured() {
        return apiKey != null && !apiKey.trim().isEmpty();
    }

    public Map<String, Object> analyzeCardPhoto(String base64Data, String mimeType) {
        if (!isConfigured()) {
            throw new IllegalStateException("Gemini AI is not configured. Please add GEMINI_API_KEY to backend .env and restart.");
        }
        if (base64Data == null || base64Data.trim().isEmpty()) {
            throw new IllegalArgumentException("Image data is required.");
        }

        String cleanBase64 = base64Data.trim();
        String resolvedMime = (mimeType == null || mimeType.trim().isEmpty()) ? "image/jpeg" : mimeType.trim();
        if (cleanBase64.startsWith("data:") && cleanBase64.contains(",")) {
            String header = cleanBase64.substring(5, cleanBase64.indexOf(','));
            if (header.contains(";")) {
                resolvedMime = header.substring(0, header.indexOf(';'));
            }
            cleanBase64 = cleanBase64.substring(cleanBase64.indexOf(',') + 1);
        }

        String prompt = "You are a credit/debit card visual design analyzer. "
                + "Look ONLY at the physical payment card inside this image (ignore bedsheet, table, hands, shadows, background). "
                + "Do NOT transcribe any card numbers, CVV, expiry, or cardholder name. "
                + "Instead extract its visual graphic color theme and style so our app can generate a clean digital vector-style card artwork. "
                + "Return ONLY valid JSON with these exact keys:\n"
                + "{\n"
                + "  \"found\": true or false,\n"
                + "  \"box\": [ymin, xmin, ymax, xmax] (integers 0 to 1000 tightly enclosing the card),\n"
                + "  \"rotateDegrees\": 0 or 90 or 180 or 270,\n"
                + "  \"side\": \"front\" or \"back\" or \"unknown\",\n"
                + "  \"bank\": string or null,\n"
                + "  \"cardName\": string or null,\n"
                + "  \"network\": \"Visa\" or \"Mastercard\" or \"RuPay\" or \"Amex\" or null,\n"
                + "  \"primaryColor\": \"#RRGGBB\" (dominant base color of the card),\n"
                + "  \"secondaryColor\": \"#RRGGBB\" (second main gradient color of the card),\n"
                + "  \"accentColor\": \"#RRGGBB\" (highlight/brand stripe/glow color on the card),\n"
                + "  \"gradientAngle\": integer 0 to 360,\n"
                + "  \"pattern\": \"sleek\" or \"wave\" or \"geometric\" or \"radial\" or \"striped\" or \"minimal\"\n"
                + "}";

        try {
            Map<String, Object> inlineData = new LinkedHashMap<>();
            inlineData.put("mime_type", resolvedMime);
            inlineData.put("data", cleanBase64);

            Map<String, Object> textPart = Map.of("text", prompt);
            Map<String, Object> imagePart = Map.of("inline_data", inlineData);

            Map<String, Object> content = Map.of("parts", List.of(textPart, imagePart));
            Map<String, Object> genConfig = Map.of(
                    "responseMimeType", "application/json",
                    "temperature", 0.1
            );

            Map<String, Object> requestBody = new LinkedHashMap<>();
            requestBody.put("contents", List.of(content));
            requestBody.put("generationConfig", genConfig);

            String endpoint = "https://generativelanguage.googleapis.com/v1beta/models/"
                    + model.trim() + ":generateContent?key=" + apiKey.trim();

            HttpRequest request = HttpRequest.newBuilder()
                    .uri(URI.create(endpoint))
                    .timeout(Duration.ofSeconds(25))
                    .header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(objectMapper.writeValueAsString(requestBody)))
                    .build();

            HttpResponse<String> response = httpClient.send(request, HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() < 200 || response.statusCode() >= 300) {
                throw new RuntimeException("Gemini API error (" + response.statusCode() + "): " + truncate(response.body(), 240));
            }

            JsonNode root = objectMapper.readTree(response.body());
            JsonNode textNode = root.path("candidates").path(0).path("content").path("parts").path(0).path("text");
            if (textNode.isMissingNode() || textNode.asText("").trim().isEmpty()) {
                throw new RuntimeException("Gemini returned an empty response.");
            }

            String rawJson = textNode.asText().trim();
            if (rawJson.startsWith("```")) {
                rawJson = rawJson.replaceAll("^```(?:json)?\\s*", "").replaceAll("\\s*```$", "").trim();
            }

            JsonNode parsed = objectMapper.readTree(rawJson);
            boolean found = parsed.path("found").asBoolean(false);

            List<Integer> box = new ArrayList<>();
            JsonNode boxNode = parsed.path("box");
            if (boxNode.isArray() && boxNode.size() == 4) {
                for (int i = 0; i < 4; i++) {
                    int v = Math.max(0, Math.min(1000, boxNode.get(i).asInt(0)));
                    box.add(v);
                }
            }

            int rawRot = parsed.path("rotateDegrees").asInt(0);
            int rotateDegrees = ((Math.round(rawRot / 90.0f) * 90) % 360 + 360) % 360;

            Map<String, Object> result = new LinkedHashMap<>();
            result.put("found", found && box.size() == 4 && box.get(2) > box.get(0) && box.get(3) > box.get(1));
            result.put("box", box);
            result.put("rotateDegrees", rotateDegrees);
            result.put("side", parsed.path("side").asText("unknown"));
            result.put("bank", parsed.path("bank").isNull() ? null : parsed.path("bank").asText(null));
            result.put("cardName", parsed.path("cardName").isNull() ? null : parsed.path("cardName").asText(null));
            result.put("network", parsed.path("network").isNull() ? null : parsed.path("network").asText(null));
            result.put("primaryColor", safeHex(parsed.path("primaryColor").asText(null), "#111827"));
            result.put("secondaryColor", safeHex(parsed.path("secondaryColor").asText(null), "#1E293B"));
            result.put("accentColor", safeHex(parsed.path("accentColor").asText(null), "#6366F1"));
            int angle = parsed.path("gradientAngle").asInt(135);
            result.put("gradientAngle", ((angle % 360) + 360) % 360);
            result.put("pattern", parsed.path("pattern").asText("sleek"));
            return result;
        } catch (IllegalStateException | IllegalArgumentException e) {
            throw e;
        } catch (Exception e) {
            throw new RuntimeException("Failed to analyze card photo with Gemini AI: " + e.getMessage(), e);
        }
    }

    private String safeHex(String val, String fallback) {
        if (val != null && val.trim().matches("^#[0-9a-fA-F]{6}$")) {
            return val.trim();
        }
        return fallback;
    }

    private String truncate(String s, int max) {
        if (s == null) return "";
        return s.length() <= max ? s : s.substring(0, max) + "...";
    }
}
