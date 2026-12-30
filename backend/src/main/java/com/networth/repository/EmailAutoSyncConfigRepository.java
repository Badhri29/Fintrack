package com.networth.repository;

import com.networth.entity.EmailAutoSyncConfig;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface EmailAutoSyncConfigRepository extends JpaRepository<EmailAutoSyncConfig, Long> {
    Optional<EmailAutoSyncConfig> findByUserId(Long userId);
    List<EmailAutoSyncConfig> findByEnabledTrue();
}
