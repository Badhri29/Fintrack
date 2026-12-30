package com.networth.security;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Per-IP sliding-window rate limiter protecting auth, AI, and email-sync endpoints
 * against credential stuffing, brute-force attacks, and API abuse.
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE + 10)
public class RateLimitFilter extends OncePerRequestFilter {

    private static class Bucket {
        long windowStartMs;
        int count;
    }

    private final Map<String, Bucket> buckets = new ConcurrentHashMap<>();

    @Override
    protected void doFilterInternal(
            HttpServletRequest request,
            HttpServletResponse response,
            FilterChain filterChain) throws ServletException, IOException {

        String path = request.getRequestURI();
        if (path == null || !path.startsWith("/api/") || "OPTIONS".equalsIgnoreCase(request.getMethod())) {
            filterChain.doFilter(request, response);
            return;
        }

        int limitPerMinute;
        String zone;
        if (path.startsWith("/api/auth/login")
                || path.startsWith("/api/auth/verify-2fa-login")
                || path.startsWith("/api/auth/reset-password-backup")
                || path.startsWith("/api/auth/send-registration-otp")) {
            limitPerMinute = 20;
            zone = "auth-strict";
        } else if (path.startsWith("/api/auth/")) {
            limitPerMinute = 60;
            zone = "auth";
        } else if (path.startsWith("/api/ai/") || path.startsWith("/api/email-sync/")) {
            limitPerMinute = 45;
            zone = "heavy";
        } else {
            limitPerMinute = 240;
            zone = "api";
        }

        String clientIp = com.networth.service.AuditLogService.extractClientIp(request);
        String key = zone + ":" + clientIp;
        long now = System.currentTimeMillis();

        Bucket bucket = buckets.computeIfAbsent(key, k -> {
            Bucket b = new Bucket();
            b.windowStartMs = now;
            b.count = 0;
            return b;
        });

        boolean blocked = false;
        long retryAfterSec = 1;
        synchronized (bucket) {
            if (now - bucket.windowStartMs >= 60_000L) {
                bucket.windowStartMs = now;
                bucket.count = 0;
            }
            bucket.count++;
            if (bucket.count > limitPerMinute) {
                blocked = true;
                retryAfterSec = Math.max(1, (60_000L - (now - bucket.windowStartMs)) / 1000L);
            }
        }

        // Prevent unbounded memory growth
        if (buckets.size() > 10_000) {
            buckets.clear();
        }

        if (blocked) {
            response.setStatus(429);
            response.setContentType("application/json");
            response.setHeader("Retry-After", String.valueOf(retryAfterSec));
            response.getWriter().write("{\"success\":false,\"error\":\"Too many requests. Please slow down and try again in " + retryAfterSec + " seconds.\"}");
            return;
        }

        filterChain.doFilter(request, response);
    }
}
