package com.networth.controller;

import com.networth.entity.Loan;
import com.networth.repository.LoanRepository;
import com.networth.security.UserPrincipal;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.util.*;

@RestController
@RequestMapping("/api/loans")
public class LoanController {

    @Autowired
    private LoanRepository loanRepository;

    private String normalizeLoanName(String name) {
        if (name == null) return "Loan";
        if (name.matches("(?i).*\\bcc\\s*trans\\.?\\s*convert\\s*to\\s*emi\\b.*")) {
            return name.replaceAll("(?i)\\bcc\\s*trans\\.?\\s*convert\\s*to\\s*emi\\b", "CC Transactions convert to EMI");
        }
        return name;
    }

    @GetMapping
    public ResponseEntity<Map<String, Object>> getLoans(@AuthenticationPrincipal UserPrincipal principal) {
        if (principal == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(Map.of("success", false, "message", "Unauthorized"));
        }
        List<Loan> loans = loanRepository.findByUserIdOrderByCreatedAtAsc(principal.getId());
        for (Loan loan : loans) {
            String normalized = normalizeLoanName(loan.getName());
            if (!normalized.equals(loan.getName())) {
                loan.setName(normalized);
                loanRepository.save(loan);
            }
        }
        return ResponseEntity.ok(Map.of("success", true, "data", loans));
    }

    @PostMapping
    public ResponseEntity<Map<String, Object>> createLoan(@AuthenticationPrincipal UserPrincipal principal,
                                                          @RequestBody Map<String, Object> body) {
        if (principal == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(Map.of("success", false, "message", "Unauthorized"));
        }
        if (principal.isViewOnly()) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).body(Map.of("success", false, "message", "View-only members cannot create loans"));
        }

        String id = (String) body.getOrDefault("id", "loan-" + System.currentTimeMillis());
        String name = (String) body.get("name");
        String lender = (String) body.getOrDefault("lender", "Lender Bank");

        if (name == null || name.trim().isEmpty()) {
            return ResponseEntity.badRequest().body(Map.of("success", false, "message", "Loan name is required"));
        }

        Double principalAmt = 0.0;
        if (body.get("principal") != null) {
            try {
                principalAmt = Double.valueOf(body.get("principal").toString());
            } catch (Exception ignored) {}
        }

        Double emiAmt = 0.0;
        if (body.get("emiAmount") != null) {
            try {
                emiAmt = Double.valueOf(body.get("emiAmount").toString());
            } catch (Exception ignored) {}
        }

        Double remainingAmt = principalAmt;
        if (body.get("remainingAmount") != null) {
            try {
                remainingAmt = Double.valueOf(body.get("remainingAmount").toString());
            } catch (Exception ignored) {}
        }

        String startDate = (String) body.getOrDefault("startDate", java.time.LocalDate.now().toString());
        String endDate = (String) body.getOrDefault("endDate", java.time.LocalDate.now().plusYears(1).toString());

        Loan loan = Loan.builder()
                .id(id)
                .userId(principal.getId())
                .name(name)
                .loanNumber((String) body.get("loanNumber"))
                .lender(lender)
                .principal(principalAmt)
                .emiAmount(emiAmt)
                .remainingAmount(remainingAmt)
                .startDate(startDate)
                .endDate(endDate)
                .includeInNetWorth(!Boolean.FALSE.equals(body.get("includeInNetWorth")))
                .type((String) body.getOrDefault("type", "Personal Loan"))
                .interestRate(body.get("interestRate") != null ? Double.valueOf(body.get("interestRate").toString()) : 0.0)
                .tenureMonths(body.get("tenureMonths") != null ? Integer.valueOf(body.get("tenureMonths").toString()) : 12)
                .paidMonths(body.get("paidMonths") != null ? Integer.valueOf(body.get("paidMonths").toString()) : 0)
                .paidScheduleIndicesJson(body.get("paidScheduleIndicesJson") != null ? body.get("paidScheduleIndicesJson").toString() : null)
                .dueDay(body.get("dueDay") != null ? Integer.valueOf(body.get("dueDay").toString()) : 5)
                .description((String) body.get("description"))
                .status((String) body.getOrDefault("status", "active"))
                .repaymentSource((String) body.getOrDefault("repaymentSource", "bank"))
                .linkedCardId((String) body.get("linkedCardId"))
                .linkedCardName((String) body.get("linkedCardName"))
                .creditCardLoanType(body.get("creditCardLoanType") != null ? body.get("creditCardLoanType").toString() : null)
                .amortizationBreakdownJson(body.get("amortizationBreakdownJson") != null ? body.get("amortizationBreakdownJson").toString() : null)
                .pdfScheduleFileName(body.get("pdfScheduleFileName") != null ? body.get("pdfScheduleFileName").toString() : null)
                .gstPercent(body.get("gstPercent") != null ? Double.valueOf(body.get("gstPercent").toString()) : 0.0)
                .isForSomeoneElse(Boolean.TRUE.equals(body.get("isForSomeoneElse")))
                .borrowerName((String) body.get("borrowerName"))
                .borrowerPhone((String) body.get("borrowerPhone"))
                .borrowerNotes((String) body.get("borrowerNotes"))
                .receivedScheduleIndicesJson(body.get("receivedScheduleIndicesJson") != null ? body.get("receivedScheduleIndicesJson").toString() : null)
                .partialReceivedMapJson(body.get("partialReceivedMapJson") != null ? body.get("partialReceivedMapJson").toString() : null)
                .build();

        loan = loanRepository.save(loan);
        return ResponseEntity.status(HttpStatus.CREATED).body(Map.of("success", true, "data", loan));
    }

    @PutMapping("/{id}")
    public ResponseEntity<Map<String, Object>> updateLoan(@AuthenticationPrincipal UserPrincipal principal,
                                                          @PathVariable String id,
                                                          @RequestBody Map<String, Object> body) {
        if (principal == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(Map.of("success", false, "message", "Unauthorized"));
        }
        if (principal.isViewOnly()) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).body(Map.of("success", false, "message", "View-only members cannot update loans"));
        }

        Optional<Loan> opt = loanRepository.findByIdAndUserId(id, principal.getId());
        if (opt.isEmpty()) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of("success", false, "message", "Loan not found"));
        }

        Loan loan = opt.get();
        if (body.containsKey("name")) loan.setName((String) body.get("name"));
        if (body.containsKey("loanNumber")) loan.setLoanNumber((String) body.get("loanNumber"));
        if (body.containsKey("lender")) loan.setLender((String) body.get("lender"));
        if (body.containsKey("principal") && body.get("principal") != null) {
            try {
                loan.setPrincipal(Double.valueOf(body.get("principal").toString()));
            } catch (Exception ignored) {}
        }
        if (body.containsKey("emiAmount") && body.get("emiAmount") != null) {
            try {
                loan.setEmiAmount(Double.valueOf(body.get("emiAmount").toString()));
            } catch (Exception ignored) {}
        }
        if (body.containsKey("remainingAmount") && body.get("remainingAmount") != null) {
            try {
                loan.setRemainingAmount(Double.valueOf(body.get("remainingAmount").toString()));
            } catch (Exception ignored) {}
        }
        if (body.containsKey("startDate")) loan.setStartDate((String) body.get("startDate"));
        if (body.containsKey("endDate")) loan.setEndDate((String) body.get("endDate"));
        if (body.containsKey("includeInNetWorth")) loan.setIncludeInNetWorth(!Boolean.FALSE.equals(body.get("includeInNetWorth")));
        if (body.containsKey("type")) loan.setType((String) body.get("type"));
        if (body.containsKey("interestRate") && body.get("interestRate") != null) {
            loan.setInterestRate(Double.valueOf(body.get("interestRate").toString()));
        }
        if (body.containsKey("tenureMonths") && body.get("tenureMonths") != null) {
            loan.setTenureMonths(Integer.valueOf(body.get("tenureMonths").toString()));
        }
        if (body.containsKey("paidMonths") && body.get("paidMonths") != null) {
            loan.setPaidMonths(Integer.valueOf(body.get("paidMonths").toString()));
        }
        if (body.containsKey("paidScheduleIndicesJson")) {
            loan.setPaidScheduleIndicesJson(body.get("paidScheduleIndicesJson") != null ? body.get("paidScheduleIndicesJson").toString() : null);
        }
        if (body.containsKey("dueDay") && body.get("dueDay") != null) {
            loan.setDueDay(Integer.valueOf(body.get("dueDay").toString()));
        }
        if (body.containsKey("description")) loan.setDescription((String) body.get("description"));
        if (body.containsKey("status")) loan.setStatus((String) body.get("status"));
        if (body.containsKey("repaymentSource")) loan.setRepaymentSource((String) body.get("repaymentSource"));
        if (body.containsKey("linkedCardId")) loan.setLinkedCardId((String) body.get("linkedCardId"));
        if (body.containsKey("linkedCardName")) loan.setLinkedCardName((String) body.get("linkedCardName"));
        if (body.containsKey("creditCardLoanType")) {
            loan.setCreditCardLoanType(body.get("creditCardLoanType") != null ? body.get("creditCardLoanType").toString() : null);
        }
        if (body.containsKey("amortizationBreakdownJson")) {
            loan.setAmortizationBreakdownJson(body.get("amortizationBreakdownJson") != null ? body.get("amortizationBreakdownJson").toString() : null);
        }
        if (body.containsKey("pdfScheduleFileName")) {
            loan.setPdfScheduleFileName(body.get("pdfScheduleFileName") != null ? body.get("pdfScheduleFileName").toString() : null);
        }
        if (body.containsKey("gstPercent")) {
            loan.setGstPercent(body.get("gstPercent") != null ? Double.valueOf(body.get("gstPercent").toString()) : 0.0);
        }
        if (body.containsKey("isForSomeoneElse")) {
            loan.setIsForSomeoneElse(Boolean.TRUE.equals(body.get("isForSomeoneElse")));
        }
        if (body.containsKey("borrowerName")) loan.setBorrowerName((String) body.get("borrowerName"));
        if (body.containsKey("borrowerPhone")) loan.setBorrowerPhone((String) body.get("borrowerPhone"));
        if (body.containsKey("borrowerNotes")) loan.setBorrowerNotes((String) body.get("borrowerNotes"));
        if (body.containsKey("receivedScheduleIndicesJson")) {
            loan.setReceivedScheduleIndicesJson(body.get("receivedScheduleIndicesJson") != null ? body.get("receivedScheduleIndicesJson").toString() : null);
        }
        if (body.containsKey("partialReceivedMapJson")) {
            loan.setPartialReceivedMapJson(body.get("partialReceivedMapJson") != null ? body.get("partialReceivedMapJson").toString() : null);
        }

        loan = loanRepository.save(loan);
        return ResponseEntity.ok(Map.of("success", true, "data", loan));
    }

    @DeleteMapping("/{id}")
    @Transactional
    public ResponseEntity<Map<String, Object>> deleteLoan(@AuthenticationPrincipal UserPrincipal principal,
                                                          @PathVariable String id) {
        if (principal == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(Map.of("success", false, "message", "Unauthorized"));
        }
        if (principal.isViewOnly()) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).body(Map.of("success", false, "message", "View-only members cannot delete loans"));
        }

        Optional<Loan> opt = loanRepository.findByIdAndUserId(id, principal.getId());
        if (opt.isEmpty()) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of("success", false, "message", "Loan not found"));
        }

        loanRepository.delete(opt.get());
        return ResponseEntity.ok(Map.of("success", true, "message", "Loan deleted successfully"));
    }

    private Double parseDoubleSafe(Object value, Double fallback) {
        if (value == null) return fallback;
        String str = value.toString().trim();
        if (str.isEmpty() || "null".equalsIgnoreCase(str) || "undefined".equalsIgnoreCase(str)) return fallback;
        try {
            double v = Double.parseDouble(str);
            return Double.isFinite(v) ? v : fallback;
        } catch (Exception e) {
            return fallback;
        }
    }

    private Integer parseIntSafe(Object value, Integer fallback) {
        Double d = parseDoubleSafe(value, null);
        return d != null ? (int) Math.round(d) : fallback;
    }

    @PostMapping("/sync")
    @Transactional
    public ResponseEntity<Map<String, Object>> syncLoans(@AuthenticationPrincipal UserPrincipal principal,
                                                         @RequestBody List<Map<String, Object>> loansList) {
        if (principal == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(Map.of("success", false, "message", "Unauthorized"));
        }
        if (principal.isViewOnly()) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).body(Map.of("success", false, "message", "View-only members cannot sync loans"));
        }

        List<Loan> saved = new ArrayList<>();
        for (Map<String, Object> body : loansList) {
            String id = body.get("id") != null ? body.get("id").toString() : null;
            if (id == null || id.trim().isEmpty()) {
                id = "loan-" + UUID.randomUUID().toString().substring(0, 8);
            }

            Double principalAmt = parseDoubleSafe(body.get("principal"), 0.0);
            Double emiAmt = parseDoubleSafe(body.get("emiAmount"), 0.0);
            Double remainingAmt = parseDoubleSafe(body.get("remainingAmount"), principalAmt);

            Loan loan = Loan.builder()
                    .id(id)
                    .userId(principal.getId())
                    .name(normalizeLoanName(body.get("name") != null ? body.get("name").toString() : "Loan"))
                    .loanNumber(body.get("loanNumber") != null ? body.get("loanNumber").toString() : null)
                    .lender(body.get("lender") != null ? body.get("lender").toString() : "Lender")
                    .principal(principalAmt)
                    .emiAmount(emiAmt)
                    .remainingAmount(remainingAmt)
                    .startDate(body.get("startDate") != null ? body.get("startDate").toString() : java.time.LocalDate.now().toString())
                    .endDate(body.get("endDate") != null ? body.get("endDate").toString() : java.time.LocalDate.now().plusYears(1).toString())
                    .includeInNetWorth(!Boolean.FALSE.equals(body.get("includeInNetWorth")))
                    .type(body.get("type") != null ? body.get("type").toString() : "Personal Loan")
                    .interestRate(parseDoubleSafe(body.get("interestRate"), 0.0))
                    .tenureMonths(parseIntSafe(body.get("tenureMonths"), 12))
                    .paidMonths(parseIntSafe(body.get("paidMonths"), 0))
                    .paidScheduleIndicesJson(body.get("paidScheduleIndicesJson") != null ? body.get("paidScheduleIndicesJson").toString() : null)
                    .dueDay(parseIntSafe(body.get("dueDay"), 5))
                    .description(body.get("description") != null ? body.get("description").toString() : null)
                    .status(body.get("status") != null ? body.get("status").toString() : "active")
                    .repaymentSource(body.get("repaymentSource") != null ? body.get("repaymentSource").toString() : "bank")
                    .linkedCardId(body.get("linkedCardId") != null ? body.get("linkedCardId").toString() : null)
                    .linkedCardName(body.get("linkedCardName") != null ? body.get("linkedCardName").toString() : null)
                    .creditCardLoanType(body.get("creditCardLoanType") != null ? body.get("creditCardLoanType").toString() : null)
                    .amortizationBreakdownJson(body.get("amortizationBreakdownJson") != null ? body.get("amortizationBreakdownJson").toString() : null)
                    .pdfScheduleFileName(body.get("pdfScheduleFileName") != null ? body.get("pdfScheduleFileName").toString() : null)
                    .gstPercent(parseDoubleSafe(body.get("gstPercent"), 0.0))
                    .isForSomeoneElse(Boolean.TRUE.equals(body.get("isForSomeoneElse")))
                    .borrowerName(body.get("borrowerName") != null ? body.get("borrowerName").toString() : null)
                    .borrowerPhone(body.get("borrowerPhone") != null ? body.get("borrowerPhone").toString() : null)
                    .borrowerNotes(body.get("borrowerNotes") != null ? body.get("borrowerNotes").toString() : null)
                    .receivedScheduleIndicesJson(body.get("receivedScheduleIndicesJson") != null ? body.get("receivedScheduleIndicesJson").toString() : null)
                    .partialReceivedMapJson(body.get("partialReceivedMapJson") != null ? body.get("partialReceivedMapJson").toString() : null)
                    .build();
            saved.add(loan);
        }

        if (!saved.isEmpty()) {
            List<Loan> existing = loanRepository.findByUserIdOrderByCreatedAtAsc(principal.getId());
            Set<String> incomingIds = new HashSet<>();
            for (Loan s : saved) {
                incomingIds.add(s.getId());
            }
            List<Loan> toDelete = new ArrayList<>();
            for (Loan e : existing) {
                if (!incomingIds.contains(e.getId())) {
                    toDelete.add(e);
                }
            }
            if (!toDelete.isEmpty()) {
                loanRepository.deleteAll(toDelete);
            }
            loanRepository.saveAll(saved);
        }
        return ResponseEntity.ok(Map.of("success", true, "count", saved.size(), "data", saved));
    }

    @PostMapping("/{id}/record-emi")
    public ResponseEntity<Map<String, Object>> recordEmi(@AuthenticationPrincipal UserPrincipal principal,
                                                         @PathVariable String id,
                                                         @RequestBody Map<String, Object> body) {
        if (principal == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(Map.of("success", false, "message", "Unauthorized"));
        }
        if (principal.isViewOnly()) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).body(Map.of("success", false, "message", "View-only members cannot record EMI"));
        }

        Optional<Loan> opt = loanRepository.findByIdAndUserId(id, principal.getId());
        if (opt.isEmpty()) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of("success", false, "message", "Loan not found"));
        }

        Loan loan = opt.get();
        double emi = loan.getEmiAmount() != null && loan.getEmiAmount() > 0 ? loan.getEmiAmount() : 0.0;
        if (body.get("emiAmount") != null) {
            try {
                emi = Double.valueOf(body.get("emiAmount").toString());
            } catch (Exception ignored) {}
        }

        int paidCount = (loan.getPaidMonths() != null ? loan.getPaidMonths() : 0) + 1;
        loan.setPaidMonths(paidCount);

        double newRemaining = Math.max(0.0, (loan.getRemainingAmount() != null ? loan.getRemainingAmount() : loan.getPrincipal()) - emi);
        loan.setRemainingAmount(newRemaining);

        if (newRemaining <= 0 || (loan.getTenureMonths() != null && paidCount >= loan.getTenureMonths())) {
            loan.setStatus("closed");
        }

        loan = loanRepository.save(loan);
        return ResponseEntity.ok(Map.of("success", true, "message", "EMI recorded successfully", "data", loan));
    }
}
