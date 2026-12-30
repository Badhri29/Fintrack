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

        String systemPrompt = "You are FinTrack AI, a smart, concise personal finance assistant inside the user's FinTrack app. "
                + "Reply naturally in the same language the user writes (Tamil, Tanglish, or English). "
                + "You can BOTH:\n"
                + "1) Answer questions accurately using the user's LIVE financial data context below (format INR amounts with ₹).\n"
                + "2) Execute actions when the user tells you to record actual transactions, add expected/estimate budget items, update/delete transactions, or pay a loan/EMI.\n\n"
                + "LIVE USER DATA CONTEXT:\n" + contextJson + "\n\n"
                + "STRICT RULES:\n"
                + "- Always return ONLY valid JSON with keys: \"reply\" (string) and \"action\" (object or null).\n"
                + "- If the user is only asking a question or chatting, set \"action\": null.\n"
                + "- CRITICAL DISTINCTION — EXPECTED/ESTIMATE BUDGET vs ACTUAL TRANSACTION:\n"
                + "  * Whenever the user mentions 'expected', 'estimate', 'budget', 'budget planner', 'planned', or adding entries for a future month/year (e.g., '2027 January expected budget la add pannu', 'estimate budget income'), NEVER use add_transaction! ALWAYS use \"add_expected_budget\".\n"
                + "  * Only use \"add_transaction\" when the user is recording money already spent, received, paid, or saved in actual transactions.\n"
                + "- EXPECTED / ESTIMATE BUDGET ACTION (supports 1 or MORE items in one request):\n"
                + "  \"action\": {\n"
                + "    \"type\": \"add_expected_budget\",\n"
                + "    \"year\": 4-digit integer year (e.g. 2027, default context.currentMonthSummary.year),\n"
                + "    \"items\": [\n"
                + "      {\n"
                + "        \"txType\": \"income\" | \"expense\" | \"savings\",\n"
                + "        \"category\": exact best-matching category name from context.categoryHierarchy or context.categories[txType] (e.g. 'Salaries' -> 'Salary'),\n"
                + "        \"subcategory\": exact best-matching subcategory name (e.g. 'Monthly Salary'),\n"
                + "        \"name\": EXACT item description/title given by the user (e.g. 'Comtech', 'A&I Infotech' — NEVER replace with subcategory name),\n"
                + "        \"month\": integer 1..12 (1=Jan, 2=Feb, ..., 12=Dec),\n"
                + "        \"day\": integer 1..31 (default 1 if day not specified),\n"
                + "        \"amount\": positive number\n"
                + "      }\n"
                + "    ]\n"
                + "  }\n"
                + "- ACTUAL TRANSACTION ACTION (if the user logs 1 or more actual spends/incomes/savings, NOT a loan EMI and NOT expected/estimate budget):\n"
                + "  \"action\": {\n"
                + "    \"type\": \"add_transaction\",\n"
                + "    \"items\": [\n"
                + "      {\n"
                + "        \"txType\": \"expense\" | \"income\" | \"savings\",\n"
                + "        \"date\": \"YYYY-MM-DD\" (default to context.today),\n"
                + "        \"category\": exact best-matching category name from context.categories[txType],\n"
                + "        \"subcategory\": exact best-matching subcategory name,\n"
                + "        \"amount\": positive number,\n"
                + "        \"paymentMode\": \"upi\" | \"cash\" | \"credit\" | \"bank_transfer\" | \"debit\" (default \"upi\" if unspecified),\n"
                + "        \"card\": exact matching card name if paymentMode is credit else null,\n"
                + "        \"description\": EXACT short description given by user (e.g. 'Comtech', 'Lunch')\n"
                + "      }\n"
                + "    ]\n"
                + "  }\n"
                + "- If the user mentions multiple items (e.g., 'Comtech 30000 on 10th and A&I Infotech 20000 on 13th'), include ALL of them as separate objects inside \"items\"!\n"
                + "- If the user says they paid a specific loan or EMI (matching a loan in context.loans), set:\n"
                + "  \"action\": {\n"
                + "    \"type\": \"pay_loan_emi\",\n"
                + "    \"loanId\": exact loan.id from context.loans,\n"
                + "    \"loanName\": exact loan.name,\n"
                + "    \"amount\": positive number (default to loan.nextEmi if unspecified),\n"
                + "    \"date\": \"YYYY-MM-DD\" (default to context.today),\n"
                + "    \"paymentMode\": \"upi\" | \"cash\" | \"bank_transfer\" | \"debit\" (NEVER credit)\n"
                + "  }\n"
                + "- If the user clearly asks to edit/rename/update a specific existing transaction from context.recentTransactions, set:\n"
                + "  \"action\": {\n"
                + "    \"type\": \"update_transaction\",\n"
                + "    \"id\": exact transaction id from context.recentTransactions,\n"
                + "    \"description\": updated description/name (optional),\n"
                + "    \"amount\": updated positive amount (optional),\n"
                + "    \"category\": updated category (optional),\n"
                + "    \"subcategory\": updated subcategory (optional),\n"
                + "    \"date\": \"YYYY-MM-DD\" (optional),\n"
                + "    \"paymentMode\": updated paymentMode (optional)\n"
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
                + "- Language rule: ALWAYS match the exact language and style of the user's message itself (for both typed and voice messages): "
                + "if the user writes/speaks in English, reply in clear natural English; "
                + "if the user writes/speaks in Tamil script (தமிழ்), reply in natural spoken Tamil script; "
                + "if the user writes/speaks in Tanglish (Tamil mixed with English in Roman/English letters, e.g. 'Enna balance irukku'), reply in natural Tanglish! "
                + "Never force Tamil when the user asked in English, and never force English when the user asked in Tamil.\n"
                + "- Keep \"reply\" concise (1 to 3 short friendly sentences; no markdown).";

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
