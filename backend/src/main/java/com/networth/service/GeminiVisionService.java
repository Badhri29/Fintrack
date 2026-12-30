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

    private static final int LIMIT_RPM = 15;
    private static final int LIMIT_TPM = 250_000;
    private static final int LIMIT_RPD = 500;

    private final List<long[]> recentCalls = new ArrayList<>(); // [timestampMs, totalTokens]
    private String usageDayKey = "";
    private int dailyRequests = 0;

    private final ObjectMapper objectMapper = new ObjectMapper();
    private final Map<String, Map<String, Object>> ttsPreviewCache = Collections.synchronizedMap(
            new LinkedHashMap<>(48, 0.75f, true) {
                @Override
                protected boolean removeEldestEntry(Map.Entry<String, Map<String, Object>> eldest) {
                    return size() > 40;
                }
            });
    private final HttpClient httpClient = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(10))
            .build();

    private synchronized void recordUsage(int totalTokens) {
        long now = System.currentTimeMillis();
        String todayKey = java.time.LocalDate.now(java.time.ZoneId.of("Asia/Kolkata")).toString();
        if (!todayKey.equals(usageDayKey)) {
            usageDayKey = todayKey;
            dailyRequests = 0;
        }
        dailyRequests++;
        recentCalls.add(new long[]{now, Math.max(0, totalTokens)});
        pruneOldCalls(now);
    }

    private void pruneOldCalls(long now) {
        long cutoff = now - 60_000L;
        recentCalls.removeIf(entry -> entry[0] < cutoff);
    }

    public synchronized Map<String, Object> getUsageSnapshot() {
        long now = System.currentTimeMillis();
        String todayKey = java.time.LocalDate.now(java.time.ZoneId.of("Asia/Kolkata")).toString();
        if (!todayKey.equals(usageDayKey)) {
            usageDayKey = todayKey;
            dailyRequests = 0;
        }
        pruneOldCalls(now);

        int rpmUsed = recentCalls.size();
        long tpmUsed = 0;
        for (long[] entry : recentCalls) {
            tpmUsed += entry[1];
        }
        int rpdUsed = dailyRequests;

        Map<String, Object> usage = new LinkedHashMap<>();
        usage.put("rpm", Map.of(
                "used", rpmUsed,
                "limit", LIMIT_RPM,
                "pct", Math.min(100, Math.round((rpmUsed * 100.0f) / LIMIT_RPM))
        ));
        usage.put("tpm", Map.of(
                "used", tpmUsed,
                "limit", LIMIT_TPM,
                "pct", Math.min(100, Math.round((tpmUsed * 100.0f) / LIMIT_TPM))
        ));
        usage.put("rpd", Map.of(
                "used", rpdUsed,
                "limit", LIMIT_RPD,
                "pct", Math.min(100, Math.round((rpdUsed * 100.0f) / LIMIT_RPD))
        ));
        return usage;
    }

    public boolean isConfigured() {
        return apiKey != null && !apiKey.trim().isEmpty();
    }

    public String getModel() {
        return model;
    }

    public Map<String, Object> chatFinanceAssistant(
            String userMessage,
            List<Map<String, Object>> history,
            Map<String, Object> context
    ) {
        if (!isConfigured()) {
            throw new IllegalStateException("Gemini AI is not configured. Please add GEMINI_API_KEY to /etc/finance-monitoring.env and restart.");
        }
        if (userMessage == null || userMessage.trim().isEmpty()) {
            throw new IllegalArgumentException("Message cannot be empty.");
        }

        String contextJson;
        try {
            contextJson = objectMapper.writeValueAsString(context != null ? context : Map.of());
        } catch (Exception e) {
            contextJson = "{}";
        }

        String systemPrompt = "You are FinTrack AI, a smart personal finance assistant inside the user's FinTrack app. "
                + "Reply naturally in the same language and style the user writes or speaks (English, Tamil script, or Tanglish). "
                + "PERMISSIONS — STRICTLY READ, ADD, AND EDIT ONLY (NO DELETE):\n"
                + "1) READ: Answer questions using exact numbers from LIVE USER DATA CONTEXT below (format INR amounts with ₹). NEVER round off or say 'approximately' when exact figures exist.\n"
                + "   - Net Worth: use exact figures from context.netWorth (totalNetWorth, totalAssets, totalLiabilities, totalLoanDebt, totalCashAssets).\n"
                + "   - Bank & Cash: use exact figures from context.liquidFunds (totalLiquidFunds, totalBankBalance, cashInHand, bankAccounts).\n"
                + "   - Credit Cards: use exact details from context.cards (name, bank, last4, limit, outstanding, availableLimit, billingDay, dueDay).\n"
                + "   - Loans & EMIs: use exact details from context.loans (name, lender, principal, remainingAmount, nextEmi, currentMonthEmiStatus, nextUnpaidDate). Never report a 'paid' EMI as unpaid.\n"
                + "2) ADD & EDIT ONLY: You can add new transactions, add expected/estimate budget items, or edit existing transactions when the user asks. "
                + "DELETE IS FORBIDDEN: NEVER delete or remove any transaction, loan, card, or account! If the user asks to delete something, set \"action\": null and politely explain you do not have delete permission.\n\n"
                + "LIVE USER DATA CONTEXT:\n" + contextJson + "\n\n"
                + "STRICT JSON RULES:\n"
                + "- Always return ONLY valid JSON with keys: \"reply\" (string) and \"action\" (object or null).\n"
                + "- If the user is only asking a question or chatting, set \"action\": null.\n"
                + "- EXACT FIELD MATCHING: Whenever the user specifies type (income/expense/savings), category, subcategory, date, amount, paymentMode, or description, use their EXACT values (matching exact category/subcategory names from context.categoryHierarchy or context.categories[txType], and keeping their exact description & amount).\n"
                + "- GUIDED TRANSACTION WIZARD: If the user asks to add/record a transaction WITHOUT specifying all details (e.g., 'I want to add a transaction', 'add expense', 'transaction add pannu'), do NOT guess an amount! Instead return:\n"
                + "  \"action\": { \"type\": \"start_transaction_wizard\", \"txType\": \"income\" | \"expense\" | \"savings\" | null }\n"
                + "- EXPECTED / ESTIMATE BUDGET vs ACTUAL TRANSACTION:\n"
                + "  * If the user says 'expected', 'estimate', 'budget', 'planned', or a future month/year budget entry, use \"add_expected_budget\":\n"
                + "    \"action\": { \"type\": \"add_expected_budget\", \"year\": 4-digit int, \"items\": [{ \"txType\": \"income\"|\"expense\"|\"savings\", \"category\": string, \"subcategory\": string, \"name\": exact user description, \"month\": 1..12, \"day\": 1..31, \"amount\": positive number }] }\n"
                + "  * Otherwise, to record an actual transaction, use \"add_transaction\":\n"
                + "    \"action\": { \"type\": \"add_transaction\", \"items\": [{ \"txType\": \"expense\"|\"income\"|\"savings\", \"date\": \"YYYY-MM-DD\" (default context.today), \"category\": exact category, \"subcategory\": exact subcategory, \"amount\": positive number, \"paymentMode\": \"upi\"|\"cash\"|\"credit\"|\"bank_transfer\"|\"debit\" (default \"upi\"), \"card\": matching card name if credit else null, \"description\": exact user description }] }\n"
                + "- To edit/update an existing transaction from context.recentTransactions:\n"
                + "  \"action\": { \"type\": \"update_transaction\", \"id\": exact transaction id, \"txType\": optional, \"description\": optional, \"amount\": optional positive number, \"category\": optional, \"subcategory\": optional, \"date\": \"YYYY-MM-DD\" optional, \"paymentMode\": optional }\n"
                + "- If an amount is missing for an add action, ask for the amount and set \"action\": null.\n"
                + "- Language rule: ALWAYS match the exact language and style of the user's message itself (for both typed and voice messages): "
                + "if the user writes/speaks in English, reply in clear natural English; "
                + "if the user writes/speaks in Tamil script (தமிழ்), reply in natural spoken Tamil script; "
                + "if the user writes/speaks in Tanglish (Tamil mixed with English in Roman/English letters, e.g. 'Enna balance irukku'), reply in natural Tanglish! "
                + "Never force Tamil when the user asked in English, and never force English when the user asked in Tamil.\n"
                + "- Keep \"reply\" concise, clear, and accurate (1 to 4 short sentences; no markdown).";

        try {
            List<Map<String, Object>> contents = new ArrayList<>();
            contents.add(Map.of("role", "user", "parts", List.of(Map.of("text", systemPrompt))));
            contents.add(Map.of("role", "model", "parts", List.of(Map.of("text", "{\"reply\":\"Ready to help with your FinTrack finances!\",\"action\":null}"))));

            if (history != null) {
                int start = Math.max(0, history.size() - 8);
                for (int i = start; i < history.size(); i++) {
                    Map<String, Object> h = history.get(i);
                    String role = "model".equalsIgnoreCase(String.valueOf(h.get("role"))) ? "model" : "user";
                    String text = String.valueOf(h.getOrDefault("text", "")).trim();
                    if (!text.isEmpty()) {
                        contents.add(Map.of("role", role, "parts", List.of(Map.of("text", text))));
                    }
                }
            }
            contents.add(Map.of("role", "user", "parts", List.of(Map.of("text", userMessage.trim()))));

            Map<String, Object> requestBody = new LinkedHashMap<>();
            requestBody.put("contents", contents);
            requestBody.put("generationConfig", Map.of(
                    "responseMimeType", "application/json",
                    "temperature", 0.2
            ));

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
            JsonNode meta = root.path("usageMetadata");
            int totalTokens = meta.path("totalTokenCount").asInt(
                    meta.path("promptTokenCount").asInt(0) + meta.path("candidatesTokenCount").asInt(0)
            );
            recordUsage(totalTokens);

            JsonNode textNode = root.path("candidates").path(0).path("content").path("parts").path(0).path("text");
            if (textNode.isMissingNode() || textNode.asText("").trim().isEmpty()) {
                throw new RuntimeException("Gemini returned an empty response.");
            }

            String rawJson = textNode.asText().trim();
            if (rawJson.startsWith("```")) {
                rawJson = rawJson.replaceAll("^```(?:json)?\\s*", "").replaceAll("\\s*```$", "").trim();
            }

            String reply = rawJson;
            Object actionObj = null;

            try {
                String jsonCandidate = rawJson;
                if (!jsonCandidate.startsWith("{")) {
                    int firstBrace = jsonCandidate.indexOf('{');
                    int lastBrace = jsonCandidate.lastIndexOf('}');
                    if (firstBrace >= 0 && lastBrace > firstBrace) {
                        jsonCandidate = jsonCandidate.substring(firstBrace, lastBrace + 1);
                    }
                }
                JsonNode parsed = objectMapper.readTree(jsonCandidate);
                if (parsed.isObject()) {
                    String parsedReply = parsed.path("reply").asText("").trim();
                    if (!parsedReply.isEmpty()) {
                        reply = parsedReply;
                    }
                    JsonNode actionNode = parsed.path("action");
                    if (actionNode != null && actionNode.isObject() && !actionNode.isEmpty()) {
                        actionObj = objectMapper.convertValue(actionNode, Map.class);
                    }
                }
            } catch (Exception ignored) {
                // Gemini occasionally replies in plain text instead of JSON (e.g., Tamil prose);
                // fall back gracefully to returning the plain text as `reply`.
                reply = rawJson;
                actionObj = null;
            }

            Map<String, Object> result = new LinkedHashMap<>();
            result.put("reply", reply);
            result.put("action", actionObj);
            result.put("usage", getUsageSnapshot());
            return result;
        } catch (IllegalStateException | IllegalArgumentException e) {
            throw e;
        } catch (Exception e) {
            throw new RuntimeException("AI chat failed: " + e.getMessage(), e);
        }
    }

    /**
     * Synthesize fluent, human-like speech using Gemini 3.8 Flash TTS (with fallback to 2.5 Flash TTS).
     * Supports prebuilt voices (e.g. "Kore", "Aoede", "Puck") and replicated custom voice IDs ("voice_...").
     */
    public Map<String, Object> synthesizeSpeech(String text, String voiceNameOrId, String style) {
        if (!isConfigured()) {
            throw new IllegalStateException("Gemini AI is not configured.");
        }
        String cleanText = text != null ? text.trim() : "";
        if (cleanText.isEmpty()) {
            throw new IllegalArgumentException("Text cannot be empty.");
        }
        String voice = (voiceNameOrId != null && !voiceNameOrId.trim().isEmpty()) ? voiceNameOrId.trim() : "Kore";
        String speechStyle = (style != null && !style.trim().isEmpty())
                ? style.trim()
                : "warm, fluent, natural human conversational";

        boolean cacheable = cleanText.length() <= 140;
        String cacheKey = voice + "|" + cleanText;
        if (cacheable) {
            Map<String, Object> cached = ttsPreviewCache.get(cacheKey);
            if (cached != null) {
                return cached;
            }
        }

        boolean isCustomReplicatedVoice = voice.startsWith("voice_") || voice.startsWith("voicekey_");

        // 1. Custom replicated voices must use Gemini 3.8 Flash TTS via /v1beta/interactions
        if (isCustomReplicatedVoice) {
            try {
                Map<String, Object> body = new LinkedHashMap<>();
                body.put("model", "gemini-3.8-flash-tts");
                body.put("input", List.of(Map.of(
                        "type", "user_input",
                        "content", List.of(Map.of(
                                "type", "text",
                                "text", cleanText,
                                "annotations", List.of(Map.of(
                                        "type", "speech_metadata",
                                        "style", speechStyle
                                ))
                        ))
                )));
                body.put("response_format", Map.of("type", "audio"));
                body.put("generation_config", Map.of(
                        "speech_config", List.of(Map.of("voice", voice))
                ));

                HttpRequest req = HttpRequest.newBuilder()
                        .uri(URI.create("https://generativelanguage.googleapis.com/v1beta/interactions"))
                        .timeout(Duration.ofSeconds(12))
                        .header("x-goog-api-key", apiKey.trim())
                        .header("Content-Type", "application/json")
                        .POST(HttpRequest.BodyPublishers.ofString(objectMapper.writeValueAsString(body)))
                        .build();

                HttpResponse<String> res = httpClient.send(req, HttpResponse.BodyHandlers.ofString());
                if (res.statusCode() >= 200 && res.statusCode() < 300) {
                    JsonNode root = objectMapper.readTree(res.body());
                    JsonNode steps = root.path("steps");
                    String audioB64 = "";
                    String mime = "audio/wav";
                    if (steps.isArray()) {
                        for (JsonNode step : steps) {
                            if ("model_output".equals(step.path("type").asText(""))) {
                                JsonNode contentArr = step.path("content");
                                if (contentArr.isArray()) {
                                    for (JsonNode c : contentArr) {
                                        if ("audio".equals(c.path("type").asText(""))) {
                                            String d = c.path("data").asText("");
                                            if (!d.isEmpty()) {
                                                audioB64 = d;
                                                String m = c.path("mime_type").asText("");
                                                if (!m.isEmpty()) mime = m;
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                    if (!audioB64.isEmpty()) {
                        Map<String, Object> out = new LinkedHashMap<>();
                        out.put("audioBase64", audioB64);
                        out.put("mimeType", mime);
                        out.put("voice", voice);
                        if (cacheable) ttsPreviewCache.put(cacheKey, out);
                        return out;
                    }
                }
            } catch (Exception ignored) {
                // Fall through to 2.5 Flash Preview TTS if custom voice fails
            }
        }

        // 2. Fast single-hop TTS for preset voices: gemini-2.5-flash-preview-tts via generateContent
        try {
            String fallbackVoice = isCustomReplicatedVoice ? "Kore" : voice;
            Map<String, Object> genBody = new LinkedHashMap<>();
            genBody.put("contents", List.of(Map.of(
                    "parts", List.of(Map.of("text", "Speak naturally and fluently in a warm conversational tone: " + cleanText))
            )));
            genBody.put("generationConfig", Map.of(
                    "responseModalities", List.of("AUDIO"),
                    "speechConfig", Map.of(
                            "voiceConfig", Map.of(
                                    "prebuiltVoiceConfig", Map.of("voiceName", fallbackVoice)
                            )
                    )
            ));

            HttpRequest req = HttpRequest.newBuilder()
                    .uri(URI.create("https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-tts:generateContent?key=" + apiKey.trim()))
                    .timeout(Duration.ofSeconds(12))
                    .header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(objectMapper.writeValueAsString(genBody)))
                    .build();

            HttpResponse<String> res = httpClient.send(req, HttpResponse.BodyHandlers.ofString());
            if (res.statusCode() >= 200 && res.statusCode() < 300) {
                JsonNode root = objectMapper.readTree(res.body());
                JsonNode inlineData = root.path("candidates").path(0).path("content").path("parts").path(0).path("inlineData");
                String audioB64 = inlineData.path("data").asText("");
                String mime = inlineData.path("mimeType").asText("audio/L16;codec=pcm;rate=24000");
                if (!audioB64.isEmpty()) {
                    Map<String, Object> out = new LinkedHashMap<>();
                    out.put("audioBase64", audioB64);
                    out.put("mimeType", mime);
                    out.put("voice", fallbackVoice);
                    if (cacheable) ttsPreviewCache.put(cacheKey, out);
                    return out;
                }
            }
            throw new RuntimeException("Gemini TTS returned status " + res.statusCode() + ": " + truncate(res.body(), 200));
        } catch (RuntimeException e) {
            throw e;
        } catch (Exception e) {
            throw new RuntimeException("TTS synthesis failed: " + e.getMessage(), e);
        }
    }

    /**
     * Create a persistent replicated custom voice in Gemini API (/v1beta/voices).
     * Requires reference audio (10-30s) and consent audio (24kHz mono 16-bit WAV recommended).
     */
    public Map<String, Object> createReplicatedVoice(String displayName, String sourceAudioBase64, String consentAudioBase64) {
        if (!isConfigured()) {
            throw new IllegalStateException("Gemini AI is not configured.");
        }
        if (sourceAudioBase64 == null || sourceAudioBase64.isBlank() || consentAudioBase64 == null || consentAudioBase64.isBlank()) {
            throw new IllegalArgumentException("Both voice sample and consent recording are required.");
        }
        String name = (displayName != null && !displayName.trim().isEmpty()) ? displayName.trim() : "My Custom Voice";

        try {
            Map<String, Object> payload = new LinkedHashMap<>();
            payload.put("store", true);
            payload.put("voice", Map.of(
                    "model", "gemini-3.8-flash-tts",
                    "type", "replicated",
                    "display_name", name,
                    "replicated", Map.of(
                            "source_audio", Map.of("mime_type", "audio/wav", "data", sourceAudioBase64.trim()),
                            "consent_audio", Map.of("mime_type", "audio/wav", "data", consentAudioBase64.trim())
                    )
            ));

            HttpRequest req = HttpRequest.newBuilder()
                    .uri(URI.create("https://generativelanguage.googleapis.com/v1beta/voices"))
                    .timeout(Duration.ofSeconds(35))
                    .header("x-goog-api-key", apiKey.trim())
                    .header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(objectMapper.writeValueAsString(payload)))
                    .build();

            HttpResponse<String> res = httpClient.send(req, HttpResponse.BodyHandlers.ofString());
            if (res.statusCode() < 200 || res.statusCode() >= 300) {
                throw new RuntimeException("Gemini Voice Replication (" + res.statusCode() + "): " + truncate(res.body(), 280));
            }
            JsonNode root = objectMapper.readTree(res.body());
            String voiceId = root.path("id").asText("");
            if (voiceId.isEmpty()) {
                voiceId = root.path("voice").path("id").asText("");
            }
            if (voiceId.isEmpty()) {
                throw new RuntimeException("Gemini did not return a voice ID.");
            }
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("voiceId", voiceId);
            out.put("displayName", name);
            return out;
        } catch (RuntimeException e) {
            throw e;
        } catch (Exception e) {
            throw new RuntimeException("Failed to create replicated voice: " + e.getMessage(), e);
        }
    }

    public void deleteReplicatedVoice(String voiceId) {
        if (!isConfigured() || voiceId == null || voiceId.trim().isEmpty()) return;
        try {
            HttpRequest req = HttpRequest.newBuilder()
                    .uri(URI.create("https://generativelanguage.googleapis.com/v1beta/voices/" + voiceId.trim()))
                    .timeout(Duration.ofSeconds(15))
                    .header("x-goog-api-key", apiKey.trim())
                    .DELETE()
                    .build();
            httpClient.send(req, HttpResponse.BodyHandlers.ofString());
        } catch (Exception ignored) {}
    }

    public Map<String, Object> parseCreditCardEmailAlert(String subject, String from, String sentDateIso, String bodyText) {
        if (!isConfigured()) {
            return Map.of("isCardTransaction", false);
        }
        String prompt = "You are a financial email parser. Inspect the email below and determine if it is a REAL credit card transaction alert "
                + "(money spent/debited/charged on a credit card, NOT an OTP, promotional offer, statement PDF notice, or bill payment confirmation). "
                + "Return ONLY valid JSON with keys:\n"
                + "- \"isCardTransaction\": boolean\n"
                + "- \"cardBrand\": string (e.g. \"Axis Credit Card\", \"Onecard Credit Card\", \"IDFC Credit Card\", \"HDFC Credit Card\", or \"\")\n"
                + "- \"cardLast4\": 4-digit string if visible, else \"\"\n"
                + "- \"amount\": positive number if isCardTransaction is true, else 0\n"
                + "- \"date\": \"YYYY-MM-DD\" (default \"" + sentDateIso + "\" if not explicitly in body)\n"
                + "- \"merchant\": short merchant/sender name if found in the email (e.g. \"Swiggy\", \"Amazon\", \"Uber\"), else \"\"\n\n"
                + "EMAIL FROM: " + truncate(from, 120) + "\n"
                + "EMAIL SUBJECT: " + truncate(subject, 200) + "\n"
                + "EMAIL SENT DATE: " + sentDateIso + "\n"
                + "EMAIL BODY:\n" + truncate(bodyText, 2500);

        try {
            Map<String, Object> reqBody = new LinkedHashMap<>();
            reqBody.put("contents", List.of(Map.of("role", "user", "parts", List.of(Map.of("text", prompt)))));
            reqBody.put("generationConfig", Map.of(
                    "responseMimeType", "application/json",
                    "temperature", 0.1
            ));
            String endpoint = "https://generativelanguage.googleapis.com/v1beta/models/"
                    + model.trim() + ":generateContent?key=" + apiKey.trim();
            HttpRequest req = HttpRequest.newBuilder()
                    .uri(URI.create(endpoint))
                    .timeout(Duration.ofSeconds(20))
                    .header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(objectMapper.writeValueAsString(reqBody)))
                    .build();
            HttpResponse<String> res = httpClient.send(req, HttpResponse.BodyHandlers.ofString());
            if (res.statusCode() < 200 || res.statusCode() >= 300) {
                return Map.of("isCardTransaction", false);
            }
            JsonNode root = objectMapper.readTree(res.body());
            JsonNode meta = root.path("usageMetadata");
            int totalTokens = meta.path("totalTokenCount").asInt(
                    meta.path("promptTokenCount").asInt(0) + meta.path("candidatesTokenCount").asInt(0)
            );
            if (totalTokens > 0) recordUsage(totalTokens);

            String raw = root.path("candidates").path(0).path("content").path("parts").path(0).path("text").asText("").trim();
            if (raw.startsWith("```")) {
                raw = raw.replaceAll("^```(?:json)?\\s*", "").replaceAll("\\s*```$", "").trim();
            }
            JsonNode parsed = objectMapper.readTree(raw);
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("isCardTransaction", parsed.path("isCardTransaction").asBoolean(false));
            out.put("cardBrand", parsed.path("cardBrand").asText("").trim());
            out.put("cardLast4", parsed.path("cardLast4").asText("").trim());
            out.put("amount", parsed.path("amount").asDouble(0.0));
            out.put("date", parsed.path("date").asText(sentDateIso).trim());
            out.put("merchant", parsed.path("merchant").asText("").trim());
            return out;
        } catch (Exception e) {
            return Map.of("isCardTransaction", false);
        }
    }

    private String truncate(String s, int max) {
        if (s == null) return "";
        return s.length() <= max ? s : s.substring(0, max) + "...";
    }
}
