package com.networth.security;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.CommandLineRunner;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

import javax.sql.DataSource;
import java.sql.Connection;

/**
 * Non-destructive schema migration for security hardening tables and columns.
 * Runs safely with spring.jpa.hibernate.ddl-auto=none without modifying or deleting any existing user data.
 */
@Component
public class SecuritySchemaMigrationRunner implements CommandLineRunner {

    private static final Logger logger = LoggerFactory.getLogger(SecuritySchemaMigrationRunner.class);

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private DataSource dataSource;

    @Override
    public void run(String... args) {
        try (Connection conn = dataSource.getConnection()) {
            String product = conn.getMetaData().getDatabaseProductName().toLowerCase();
            if (!product.contains("mysql") && !product.contains("mariadb")) {
                return; // H2 test profile uses ddl-auto=create-drop
            }
        } catch (Exception e) {
            return;
        }

        // Ensure password column can hold Argon2id hashes (120+ chars)
        try {
            jdbcTemplate.execute("ALTER TABLE users MODIFY COLUMN password VARCHAR(512) NOT NULL");
        } catch (Exception e) {
            logger.warn("Security migration notice (users.password): {}", e.getMessage());
        }

        // Ensure legacy SMS sync columns exist on users
        addColumnIfMissing("users", "smsSyncToken", "VARCHAR(128) NULL UNIQUE");
        addColumnIfMissing("users", "smsAutoTrackEnabled", "BOOLEAN DEFAULT FALSE");

        // Add 2FA & security columns to users if missing
        addColumnIfMissing("users", "twoFactorEnabled", "BOOLEAN DEFAULT FALSE");
        addColumnIfMissing("users", "twoFactorSecret", "VARCHAR(512)");
        addColumnIfMissing("users", "twoFactorPendingSecret", "VARCHAR(512)");
        addColumnIfMissing("users", "twoFactorBackupCodesJson", "TEXT");
        addColumnIfMissing("users", "twoFactorEnabledAt", "DATETIME NULL");
        addColumnIfMissing("users", "failedLoginAttempts", "INT DEFAULT 0");
        addColumnIfMissing("users", "loginCooldownUntil", "DATETIME NULL");
        addColumnIfMissing("users", "tokenVersion", "INT DEFAULT 0");

        // Add hash-chain integrity columns to user_activity_logs if missing
        addColumnIfMissing("user_activity_logs", "previousHash", "VARCHAR(128)");
        addColumnIfMissing("user_activity_logs", "entryHash", "VARCHAR(128)");
        addColumnIfMissing("email_auto_sync_configs", "syncFromAt", "DATETIME NULL");

        // Create refresh_tokens table if missing
        try {
            jdbcTemplate.execute("""
                CREATE TABLE IF NOT EXISTS refresh_tokens (
                    id BIGINT AUTO_INCREMENT PRIMARY KEY,
                    userId BIGINT NOT NULL,
                    tokenHash VARCHAR(128) NOT NULL UNIQUE,
                    deviceName VARCHAR(120),
                    ipAddress VARCHAR(64),
                    userAgent VARCHAR(512),
                    expiresAt DATETIME NOT NULL,
                    lastUsedAt DATETIME NULL,
                    revoked BOOLEAN NOT NULL DEFAULT FALSE,
                    createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
                    INDEX idx_refresh_user (userId)
                )
            """);
        } catch (Exception e) {
            logger.warn("Security migration notice (refresh_tokens): {}", e.getMessage());
        }

        // Create user_passkeys table if missing
        try {
            jdbcTemplate.execute("""
                CREATE TABLE IF NOT EXISTS user_passkeys (
                    id BIGINT AUTO_INCREMENT PRIMARY KEY,
                    userId BIGINT NOT NULL,
                    credentialId VARCHAR(512) NOT NULL UNIQUE,
                    publicKeyBase64 TEXT NOT NULL,
                    algorithm INT NOT NULL DEFAULT -7,
                    signCount BIGINT NOT NULL DEFAULT 0,
                    deviceName VARCHAR(120),
                    transports VARCHAR(255),
                    lastUsedAt DATETIME NULL,
                    createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
                    INDEX idx_passkey_user (userId)
                )
            """);
        } catch (Exception e) {
            logger.warn("Security migration notice (user_passkeys): {}", e.getMessage());
        }

        // Create email_auto_sync_configs & processed_email_records if missing
        try {
            jdbcTemplate.execute("""
                CREATE TABLE IF NOT EXISTS email_auto_sync_configs (
                    id BIGINT AUTO_INCREMENT PRIMARY KEY,
                    userId BIGINT NOT NULL UNIQUE,
                    emailAddress VARCHAR(255) NOT NULL,
                    appPassword VARCHAR(512) NOT NULL,
                    imapHost VARCHAR(255) NOT NULL DEFAULT 'imap.gmail.com',
                    imapPort INT NOT NULL DEFAULT 993,
                    foldersCsv VARCHAR(1000) NOT NULL DEFAULT 'INBOX',
                    enabled BOOLEAN NOT NULL DEFAULT FALSE,
                    syncFromAt DATETIME NULL,
                    lastSyncedAt DATETIME NULL,
                    lastSyncStatus VARCHAR(500),
                    lastImportedCount INT DEFAULT 0,
                    createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
                    updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
                )
            """);
            jdbcTemplate.execute("""
                CREATE TABLE IF NOT EXISTS processed_email_records (
                    id BIGINT AUTO_INCREMENT PRIMARY KEY,
                    userId BIGINT NOT NULL,
                    messageKey VARCHAR(512) NOT NULL,
                    folderName VARCHAR(255),
                    subject VARCHAR(500),
                    processedAt DATETIME DEFAULT CURRENT_TIMESTAMP,
                    UNIQUE KEY uk_user_msg (userId, messageKey(255))
                )
            """);
        } catch (Exception e) {
            logger.warn("Security migration notice (email_sync): {}", e.getMessage());
        }
    }

    private void addColumnIfMissing(String table, String column, String definition) {
        try {
            jdbcTemplate.execute("ALTER TABLE " + table + " ADD COLUMN " + column + " " + definition);
            logger.info("Added security column {}.{}", table, column);
        } catch (Exception e) {
            // Column already exists or DB-specific notice
            logger.debug("Column check {}.{}: {}", table, column, e.getMessage());
        }
    }
}
