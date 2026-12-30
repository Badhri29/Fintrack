# FinTrack Privacy, Security & Regulatory Compliance Guide (India & Google Play)

## 1. Digital Personal Data Protection Act, 2023 (DPDP Act - India)
- **Purpose Limitation:** Financial records (bank balances, credit cards, loans, transactions) are processed strictly for personal finance tracking at the user's explicit direction.
- **Consent & Transparency:** Users explicitly opt in to optional features such as **Email Auto-Sync**, **SMS Auto-Track**, and **AI Voice Cloning**.
- **Data Minimization & Encryption:** Passwords are hashed with **Argon2id**; 2FA TOTP secrets and external IMAP App Passwords are encrypted at rest with **AES-256-GCM**.
- **Right to Erasure:** Users can wipe individual sections or their entire account data from **Settings → Granular Section Resets**.

## 2. CERT-In Cyber Security Directions (India)
- **Audit Logging & NTP Sync:** Tamper-resistant SHA-256 hash-chained security logs (`user_activity_logs`) record login, failed attempts, 2FA changes, and session revocations with IP and User-Agent.
- **6-Hour Incident Reporting:** In the event of a confirmed security breach, report to CERT-In (`incident@cert-in.org.in`) within 6 hours as mandated, and force-revoke all sessions via `tokenVersion` + `refresh_tokens`.

## 3. Google Play Store Personal Finance App Requirements
- **App Category:** Personal Expense & Net Worth Tracker (NOT a lending/NBFC/investment-advisory app — no RBI/SEBI license required for manual/self-tracked finance).
- **Data Safety Form Disclosures:**
  - Data collected: Name, Email, Financial entries (transactions/cards/loans user enters), Optional Audio (for AI Voice Cloning).
  - Encrypted in transit: Yes (HTTPS/TLS 1.2+ enforced via `network_security_config.xml`).
  - Data deletion: Supported in-app (**Settings → Granular Section Resets**).
- **SMS / Call Log Policy:** Keep `READ_SMS` **removed** from `AndroidManifest.xml` unless you submit Google Play's strict SMS permission declaration; use the existing webhook/Email Auto-Sync instead so Play Store review passes smoothly.
