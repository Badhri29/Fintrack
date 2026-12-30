package com.networth.entity;

import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.UpdateTimestamp;

import java.time.LocalDateTime;

@Entity
@Table(name = "email_auto_sync_configs")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class EmailAutoSyncConfig {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, unique = true)
    private Long userId;

    @Builder.Default
    private Boolean enabled = false;

    private String emailAddress;

    private String appPassword;

    @Builder.Default
    private String imapHost = "imap.gmail.com";

    @Builder.Default
    private Integer imapPort = 993;

    @Column(length = 1000)
    @Builder.Default
    private String foldersCsv = "INBOX";

    private LocalDateTime syncFromAt;

    private LocalDateTime lastSyncedAt;

    private String lastSyncStatus;

    @Builder.Default
    private Integer lastImportedCount = 0;

    @UpdateTimestamp
    private LocalDateTime updatedAt;
}
