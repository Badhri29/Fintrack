package com.networth.repository;

import com.networth.entity.ProcessedEmailRecord;
import org.springframework.data.jpa.repository.JpaRepository;

public interface ProcessedEmailRecordRepository extends JpaRepository<ProcessedEmailRecord, Long> {
    boolean existsByUserIdAndMessageKey(Long userId, String messageKey);
}
