package com.networth.service;

import com.networth.entity.*;
import com.networth.repository.*;
import jakarta.mail.*;
import jakarta.mail.internet.MimeMultipart;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.*;

@Service
public class EmailTransactionSyncService {

    @Autowired
    private com.networth.security.SensitiveDataEncryptor sensitiveDataEncryptor;

    @Autowired
    private EmailAutoSyncConfigRepository configRepository;

    @Autowired
    private ProcessedEmailRecordRepository processedRepository;

    @Autowired
    private TransactionRepository transactionRepository;

    @Autowired
    private CategoryRepository categoryRepository;

    @Autowired
    private SubCategoryRepository subCategoryRepository;

    @Autowired
    private CreditCardRepository creditCardRepository;

    @Autowired
    private GeminiVisionService geminiVisionService;

    @Scheduled(fixedDelay = 300000, initialDelay = 45000)
    public void scheduledSyncAllEnabled() {
        List<EmailAutoSyncConfig> enabledConfigs = configRepository.findByEnabledTrue();
        for (EmailAutoSyncConfig cfg : enabledConfigs) {
            try {
                syncMailboxForConfig(cfg);
            } catch (Exception ignored) {}
        }
    }

    public List<String> listMailboxFolders(String host, int port, String email, String appPassword) throws Exception {
        Properties props = new Properties();
        props.put("mail.store.protocol", "imaps");
        props.put("mail.imaps.host", host);
        props.put("mail.imaps.port", String.valueOf(port));
        props.put("mail.imaps.ssl.enable", "true");
        props.put("mail.imaps.timeout", "10000");
        props.put("mail.imaps.connectiontimeout", "10000");

        Session session = Session.getInstance(props);
        try (Store store = session.getStore("imaps")) {
            store.connect(host, port, email, appPassword);
            Folder[] folders = store.getDefaultFolder().list("*");
            List<String> names = new ArrayList<>();
            for (Folder f : folders) {
                if ((f.getType() & Folder.HOLDS_MESSAGES) != 0) {
                    names.add(f.getFullName());
                }
            }
            return names;
        }
    }

    public Map<String, Object> syncNow(Long userId) {
        EmailAutoSyncConfig cfg = configRepository.findByUserId(userId)
                .orElseThrow(() -> new IllegalArgumentException("Email Auto-Sync is not configured yet."));
        return syncMailboxForConfig(cfg);
    }

    public Map<String, Object> syncMailboxForConfig(EmailAutoSyncConfig cfg) {
        if (cfg.getEmailAddress() == null || cfg.getEmailAddress().isBlank()
                || cfg.getAppPassword() == null || cfg.getAppPassword().isBlank()) {
            throw new IllegalArgumentException("Email address and IMAP App Password are required.");
        }

        String host = (cfg.getImapHost() != null && !cfg.getImapHost().isBlank()) ? cfg.getImapHost().trim() : "imap.gmail.com";
        int port = cfg.getImapPort() != null ? cfg.getImapPort() : 993;

        List<String> folderNames = new ArrayList<>();
        if (cfg.getFoldersCsv() != null && !cfg.getFoldersCsv().isBlank()) {
            for (String f : cfg.getFoldersCsv().split(",")) {
                if (!f.trim().isEmpty()) folderNames.add(f.trim());
            }
        }
        if (folderNames.isEmpty()) {
            folderNames.add("INBOX");
        }

        Properties props = new Properties();
        props.put("mail.store.protocol", "imaps");
        props.put("mail.imaps.host", host);
        props.put("mail.imaps.port", String.valueOf(port));
        props.put("mail.imaps.ssl.enable", "true");
        props.put("mail.imaps.timeout", "12000");
        props.put("mail.imaps.connectiontimeout", "12000");

        int scanned = 0;
        int imported = 0;
        List<String> importedSummaries = new ArrayList<>();

        try (Store store = Session.getInstance(props).getStore("imaps")) {
            store.connect(host, port, cfg.getEmailAddress().trim(), sensitiveDataEncryptor.decrypt(cfg.getAppPassword()));

            List<CreditCard> userCards = creditCardRepository.findByUserIdOrderByCreatedAtAsc(cfg.getUserId());
            String loanCatName = resolveLoanCategoryName(cfg.getUserId());
            LocalDateTime cutoffTime = cfg.getSyncFromAt() != null
                    ? cfg.getSyncFromAt()
                    : (cfg.getUpdatedAt() != null ? cfg.getUpdatedAt() : LocalDateTime.now());

            for (String folderName : folderNames) {
                Folder folder = store.getFolder(folderName);
                if (folder == null || !folder.exists()) continue;
                try {
                    folder.open(Folder.READ_WRITE);
                    int total = folder.getMessageCount();
                    if (total == 0) continue;
                    int start = Math.max(1, total - 34); // scan up to 35 most recent emails per folder
                    Message[] messages = folder.getMessages(start, total);

                    for (int i = messages.length - 1; i >= 0; i--) {
                        Message msg = messages[i];
                        if (msg.isSet(jakarta.mail.Flags.Flag.SEEN)) {
                            continue;
                        }
                        String msgKey = buildMessageKey(folderName, msg);
                        if (processedRepository.existsByUserIdAndMessageKey(cfg.getUserId(), msgKey)) {
                            continue;
                        }

                        Date rawEmailDate = msg.getReceivedDate() != null ? msg.getReceivedDate() : msg.getSentDate();
                        if (rawEmailDate != null) {
                            LocalDateTime emailDt = rawEmailDate.toInstant().atZone(ZoneId.systemDefault()).toLocalDateTime();
                            if (emailDt.isBefore(cutoffTime)) {
                                // Skip past/historical emails received before Email Auto-Sync was enabled
                                processedRepository.save(ProcessedEmailRecord.builder()
                                        .userId(cfg.getUserId())
                                        .messageKey(msgKey)
                                        .subject(truncate(msg.getSubject() != null ? msg.getSubject() : "", 240))
                                        .build());
                                continue;
                            }
                        }
                        scanned++;

                        String subject = msg.getSubject() != null ? msg.getSubject() : "";
                        String from = msg.getFrom() != null && msg.getFrom().length > 0 ? msg.getFrom()[0].toString() : "";
                        String bodyText = extractPlainText(msg);
                        String combinedLow = (subject + " " + from + " " + bodyText).toLowerCase();

                        boolean looksLikeCardAlert =
                                (combinedLow.contains("card") || combinedLow.contains("axis") || combinedLow.contains("onecard") || combinedLow.contains("idfc") || combinedLow.contains("hdfc"))
                                && (combinedLow.contains("spent") || combinedLow.contains("debited") || combinedLow.contains("transaction") || combinedLow.contains("charged") || combinedLow.contains("inr") || combinedLow.contains("rs.") || combinedLow.contains("₹"));

                        if (!looksLikeCardAlert) {
                            processedRepository.save(ProcessedEmailRecord.builder()
                                    .userId(cfg.getUserId())
                                    .messageKey(msgKey)
                                    .subject(truncate(subject, 240))
                                    .build());
                            continue;
                        }

                        LocalDate sentLocal = msg.getSentDate() != null
                                ? msg.getSentDate().toInstant().atZone(ZoneId.systemDefault()).toLocalDate()
                                : LocalDate.now();

                        Map<String, Object> parsed = geminiVisionService.parseCreditCardEmailAlert(
                                subject, from, sentLocal.toString(), bodyText);

                        boolean isCardTx = Boolean.TRUE.equals(parsed.get("isCardTransaction"));
                        double amount = parsed.get("amount") instanceof Number ? ((Number) parsed.get("amount")).doubleValue() : 0.0;

                        if (!isCardTx || amount <= 0) {
                            processedRepository.save(ProcessedEmailRecord.builder()
                                    .userId(cfg.getUserId())
                                    .messageKey(msgKey)
                                    .subject(truncate(subject, 240))
                                    .build());
                            continue;
                        }

                        String cardBrand = String.valueOf(parsed.getOrDefault("cardBrand", ""));
                        String cardLast4 = String.valueOf(parsed.getOrDefault("cardLast4", ""));
                        String merchant = String.valueOf(parsed.getOrDefault("merchant", "")).trim();
                        LocalDate txDate = parseSafeDate(String.valueOf(parsed.getOrDefault("date", sentLocal.toString())), sentLocal);

                        CreditCard matchedCard = matchCard(userCards, cardBrand, cardLast4, combinedLow);
                        String subName = resolveCardSubcategory(cfg.getUserId(), loanCatName, cardBrand, matchedCard, combinedLow);
                        String desc = merchant.isEmpty() ? "Auto Read" : "Auto Read (" + merchant + ")";

                        Transaction tx = Transaction.builder()
                                .userId(cfg.getUserId())
                                .date(txDate)
                                .type("expense")
                                .category(loanCatName)
                                .subcategory(subName)
                                .amount(Math.round(amount * 100.0) / 100.0)
                                .paymentMode("credit")
                                .card(matchedCard != null ? matchedCard.getName() : null)
                                .description(desc)
                                .build();
                        transactionRepository.save(tx);
                        msg.setFlag(jakarta.mail.Flags.Flag.SEEN, true);

                        processedRepository.save(ProcessedEmailRecord.builder()
                                .userId(cfg.getUserId())
                                .messageKey(msgKey)
                                .subject(truncate(subject, 240))
                                .amount(tx.getAmount())
                                .build());

                        imported++;
                        importedSummaries.add(subName + ": ₹" + Math.round(tx.getAmount()) + " (" + desc + ")");
                    }
                } finally {
                    if (folder.isOpen()) {
                        try { folder.close(false); } catch (Exception ignored) {}
                    }
                }
            }

            cfg.setLastSyncedAt(LocalDateTime.now());
            cfg.setLastImportedCount(imported);
            cfg.setLastSyncStatus("Synced successfully (" + imported + " imported, " + scanned + " scanned)");
            configRepository.save(cfg);

            Map<String, Object> out = new LinkedHashMap<>();
            out.put("importedCount", imported);
            out.put("scannedCount", scanned);
            out.put("summaries", importedSummaries);
            out.put("message", cfg.getLastSyncStatus());
            return out;
        } catch (Exception e) {
            cfg.setLastSyncedAt(LocalDateTime.now());
            cfg.setLastSyncStatus("Sync error: " + truncate(e.getMessage(), 200));
            configRepository.save(cfg);
            throw new RuntimeException("Email sync failed: " + e.getMessage(), e);
        }
    }

    private String resolveLoanCategoryName(Long userId) {
        List<Category> cats = categoryRepository.findByUserIdAndType(userId, "expense");
        for (Category c : cats) {
            String low = c.getName() != null ? c.getName().toLowerCase().trim() : "";
            if (low.equals("loan & emi") || low.equals("loan and emi") || low.equals("loan and emis") || low.equals("loans & emi")) {
                return c.getName();
            }
        }
        Category created = categoryRepository.save(Category.builder()
                .userId(userId)
                .type("expense")
                .name("Loan & Emi")
                .build());
        return created.getName();
    }

    private String resolveCardSubcategory(Long userId, String loanCatName, String cardBrand, CreditCard matchedCard, String textLow) {
        String desired = "Credit Card Spend";
        String brandLow = (cardBrand + " " + (matchedCard != null ? matchedCard.getName() + " " + matchedCard.getBank() : "") + " " + textLow).toLowerCase();
        if (brandLow.contains("axis")) desired = "Axis Credit Card";
        else if (brandLow.contains("onecard") || brandLow.contains("one card")) desired = "Onecard Credit Card";
        else if (brandLow.contains("idfc") || brandLow.contains("swyp")) desired = "IDFC Credit Card";
        else if (brandLow.contains("hdfc")) desired = "HDFC Credit Card";
        else if (cardBrand != null && !cardBrand.isBlank()) desired = cardBrand;

        Optional<Category> catOpt = categoryRepository.findByUserIdAndType(userId, "expense").stream()
                .filter(c -> c.getName().equalsIgnoreCase(loanCatName))
                .findFirst();
        if (catOpt.isPresent()) {
            Long catId = catOpt.get().getId();
            List<SubCategory> subs = subCategoryRepository.findByUserIdAndCategoryId(userId, catId);
            for (SubCategory s : subs) {
                if (s.getName().equalsIgnoreCase(desired)) return s.getName();
            }
            subCategoryRepository.save(SubCategory.builder()
                    .userId(userId)
                    .categoryId(catId)
                    .name(desired)
                    .build());
        }
        return desired;
    }

    private CreditCard matchCard(List<CreditCard> cards, String cardBrand, String last4, String combinedLow) {
        for (CreditCard c : cards) {
            if (last4 != null && !last4.isBlank() && c.getLast4() != null && c.getLast4().trim().equals(last4.trim())) {
                return c;
            }
        }
        for (CreditCard c : cards) {
            String cname = c.getName() != null ? c.getName().toLowerCase() : "";
            String cbank = c.getBank() != null ? c.getBank().toLowerCase() : "";
            if ((!cname.isBlank() && combinedLow.contains(cname)) || (!cbank.isBlank() && cardBrand.toLowerCase().contains(cbank))) {
                return c;
            }
        }
        return null;
    }

    private String buildMessageKey(String folderName, Message msg) throws MessagingException {
        String[] hdr = msg.getHeader("Message-ID");
        String rawKey = (hdr != null && hdr.length > 0 && hdr[0] != null && !hdr[0].isBlank())
                ? hdr[0].trim()
                : folderName + ":" + (msg.getSubject() != null ? msg.getSubject().hashCode() : 0) + ":" + (msg.getSentDate() != null ? msg.getSentDate().getTime() : 0);
        return rawKey.length() > 240 ? rawKey.substring(0, 240) : rawKey;
    }

    private LocalDate parseSafeDate(String str, LocalDate fallback) {
        try {
            return LocalDate.parse(str.substring(0, 10));
        } catch (Exception e) {
            return fallback;
        }
    }

    private String extractPlainText(Part part) throws Exception {
        if (part.isMimeType("text/plain")) {
            Object content = part.getContent();
            return content != null ? content.toString() : "";
        }
        if (part.isMimeType("text/html")) {
            Object content = part.getContent();
            return content != null ? content.toString().replaceAll("<[^>]*>", " ").replaceAll("\\s+", " ").trim() : "";
        }
        if (part.isMimeType("multipart/*")) {
            MimeMultipart mp = (MimeMultipart) part.getContent();
            StringBuilder sb = new StringBuilder();
            for (int i = 0; i < mp.getCount(); i++) {
                String s = extractPlainText(mp.getBodyPart(i));
                if (!s.isBlank()) {
                    sb.append(s).append("\n");
                    if (mp.getBodyPart(i).isMimeType("text/plain")) break;
                }
            }
            return sb.toString();
        }
        return "";
    }

    private String truncate(String s, int max) {
        if (s == null) return "";
        return s.length() <= max ? s : s.substring(0, max);
    }
}
