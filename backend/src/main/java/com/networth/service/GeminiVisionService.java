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

    private String truncate(String s, int max) {
        if (s == null) return "";
        return s.length() <= max ? s : s.substring(0, max) + "...";
    }
}
