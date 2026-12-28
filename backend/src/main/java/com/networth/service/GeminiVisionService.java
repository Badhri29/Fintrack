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

        String systemPrompt = "You are FinTrack AI, a smart, concise personal finance assistant inside the user's FinTrack app. "
                + "Reply naturally in the same language the user writes (Tamil, Tanglish, or English). "
                + "You can BOTH:\n"
                + "1) Answer questions accurately using the user's LIVE financial data context below (format INR amounts with ₹).\n"
                + "2) Execute actions when the user clearly tells you they made a transaction or paid a loan/EMI.\n\n"
                + "LIVE USER DATA CONTEXT:\n" + contextJson + "\n\n"
                + "STRICT RULES:\n"
                + "- Always return ONLY valid JSON with keys: \"reply\" (string) and \"action\" (object or null).\n"
                + "- If the user is only asking a question or chatting, set \"action\": null.\n"
                + "- If the user says they spent/bought/paid/received/saved money (NOT a loan EMI), set:\n"
                + "  \"action\": {\n"
                + "    \"type\": \"add_transaction\",\n"
                + "    \"txType\": \"expense\" | \"income\" | \"savings\",\n"
                + "    \"date\": \"YYYY-MM-DD\" (default to context.today),\n"
                + "    \"category\": exact best-matching category name from context.categories[txType],\n"
                + "    \"subcategory\": exact best-matching subcategory name (pick closest like Groceries, Dining, Fruits, Petrol, etc. under that category),\n"
                + "    \"amount\": positive number,\n"
                + "    \"paymentMode\": \"upi\" | \"cash\" | \"credit\" | \"bank_transfer\" | \"debit\" (default \"upi\" if unspecified),\n"
                + "    \"card\": exact matching card name if paymentMode is credit else null,\n"
                + "    \"description\": short clean description\n"
                + "  }\n"
                + "- If the user says they paid a specific loan or EMI (matching a loan in context.loans), set:\n"
                + "  \"action\": {\n"
                + "    \"type\": \"pay_loan_emi\",\n"
                + "    \"loanId\": exact loan.id from context.loans,\n"
                + "    \"loanName\": exact loan.name,\n"
                + "    \"amount\": positive number (default to loan.nextEmi if unspecified),\n"
                + "    \"date\": \"YYYY-MM-DD\" (default to context.today),\n"
                + "    \"paymentMode\": \"upi\" | \"cash\" | \"bank_transfer\" | \"debit\" (NEVER credit)\n"
                + "  }\n"
                + "- If the user clearly asks to delete/remove one or more specific transactions from context.recentTransactions, set:\n"
                + "  \"action\": {\n"
                + "    \"type\": \"delete_transactions\",\n"
                + "    \"ids\": [array of exact transaction id values from context.recentTransactions]\n"
                + "  }\n"
                + "- When the user asks about THIS month's paid or unpaid loan EMIs, STRICTLY check loan.currentMonthEmiStatus ('paid' vs 'pending'). "
                + "NEVER report a loan whose currentMonthEmiStatus is 'paid' as unpaid for this month! "
                + "Always use loan.nextUnpaidMonth and loan.nextUnpaidDate when stating when the next unpaid EMI is due.\n"
                + "- If an amount is missing for a transaction action, ask for the amount instead and set \"action\": null.\n"
                + "- If context.replyInTamilVoice is true, ALWAYS write \"reply\" in natural, simple spoken Tamil script (short 1 to 2 friendly sentences suitable for voice playback; no markdown).\n"
                + "- Keep \"reply\" concise (1 to 4 short lines).";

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
            JsonNode textNode = root.path("candidates").path(0).path("content").path("parts").path(0).path("text");
            if (textNode.isMissingNode() || textNode.asText("").trim().isEmpty()) {
                throw new RuntimeException("Gemini returned an empty response.");
            }

            String rawJson = textNode.asText().trim();
            if (rawJson.startsWith("```")) {
                rawJson = rawJson.replaceAll("^```(?:json)?\\s*", "").replaceAll("\\s*```$", "").trim();
            }

            JsonNode parsed = objectMapper.readTree(rawJson);
            String reply = parsed.path("reply").asText("").trim();
            if (reply.isEmpty()) {
                reply = rawJson;
            }

            Object actionObj = null;
            JsonNode actionNode = parsed.path("action");
            if (actionNode != null && actionNode.isObject() && !actionNode.isEmpty()) {
                actionObj = objectMapper.convertValue(actionNode, Map.class);
            }

            Map<String, Object> result = new LinkedHashMap<>();
            result.put("reply", reply);
            result.put("action", actionObj);
            return result;
        } catch (IllegalStateException | IllegalArgumentException e) {
            throw e;
        } catch (Exception e) {
            throw new RuntimeException("AI chat failed: " + e.getMessage(), e);
        }
    }

    private String truncate(String s, int max) {
        if (s == null) return "";
        return s.length() <= max ? s : s.substring(0, max) + "...";
    }
}
