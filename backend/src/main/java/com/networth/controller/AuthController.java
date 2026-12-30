package com.networth.controller;

import com.networth.dto.AuthRequest;
import com.networth.dto.AuthResponse;
import com.networth.dto.UserDto;
import com.networth.entity.SystemSetting;
import com.networth.entity.User;
import com.networth.entity.UserActivityLog;
import com.networth.entity.UserNotificationSetting;
import com.networth.repository.SystemSettingRepository;
import com.networth.repository.UserActivityLogRepository;
import com.networth.repository.UserNotificationSettingRepository;
import com.networth.repository.UserRepository;
import com.networth.security.JwtUtil;
import com.networth.security.UserPrincipal;
import com.networth.service.CategorySeedService;
import com.networth.service.EmailService;
import com.networth.service.OtpService;
import com.networth.service.ValidationService;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDateTime;
import java.util.Map;
import java.util.Optional;

@RestController
@RequestMapping("/api/auth")
public class AuthController {

    private static final Logger logger = LoggerFactory.getLogger(AuthController.class);

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private PasswordEncoder passwordEncoder;

    @Autowired
    private JwtUtil jwtUtil;

    @Autowired
    private CategorySeedService categorySeedService;

    @Autowired
    private ValidationService validationService;

    @Autowired
    private OtpService otpService;

    @Autowired
    private EmailService emailService;

    @Autowired
    private UserActivityLogRepository userActivityLogRepository;

    @Autowired
    private UserNotificationSettingRepository userNotificationSettingRepository;

    @Autowired
    private SystemSettingRepository systemSettingRepository;

    @Autowired
    private com.networth.repository.SubscriptionPlanRepository subscriptionPlanRepository;

    @Autowired
    private com.networth.service.TotpService totpService;

    @Autowired
    private com.networth.security.SensitiveDataEncryptor sensitiveDataEncryptor;

    @Autowired
    private com.networth.service.AuditLogService auditLogService;

    @Autowired
    private com.networth.service.SecurityHardeningService securityHardeningService;

    @Autowired
    private com.networth.repository.UserPasskeyRepository userPasskeyRepository;

    @GetMapping("/captcha")
    public ResponseEntity<?> getCaptcha() {
        return ResponseEntity.ok(Map.of("success", true, "data", securityHardeningService.generateCaptcha()));
    }

    /**
     * Step 1 of Registration: Send OTP to Email after strict domain and disposable checks.
     */
    @PostMapping("/send-registration-otp")
    public ResponseEntity<AuthResponse> sendRegistrationOtp(@RequestBody AuthRequest request) {
        String email = request.getEffectiveEmail();

        if (email == null || email.trim().isEmpty()) {
            return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                    .body(AuthResponse.builder().success(false).error("Please provide a valid email address.").build());
        }

        try {
            validationService.validateEmail(email);

            if (userRepository.existsByEmail(email)) {
                return ResponseEntity.status(HttpStatus.CONFLICT)
                        .body(AuthResponse.builder().success(false).error("This email address is already registered. Please sign in.").build());
            }

            String otp = otpService.generateAndSendOtp(email, "Account Registration");
            logger.info("Sent registration OTP to email: {}", email);

            return ResponseEntity.ok(AuthResponse.builder()
                    .success(true)
                    .identifier(email)
                    .devOtp(otpService.isRealChannelConfigured() ? null : otp)
                    .expiresInSeconds(300)
                    .message("A 6-digit verification code has been sent to " + email)
                    .build());

        } catch (IllegalArgumentException e) {
            return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                    .body(AuthResponse.builder().success(false).error(e.getMessage()).build());
        } catch (Exception e) {
            logger.error("Failed to process registration OTP for {}: {}", email, e.getMessage());
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                    .body(AuthResponse.builder().success(false).error("Could not send verification email. Please check your email address.").build());
        }
    }

    /**
     * Step 2 of Registration: Verify OTP and Create New User.
     */
    @PostMapping("/verify-registration-otp")
    public ResponseEntity<AuthResponse> verifyRegistrationOtp(@RequestBody AuthRequest request, HttpServletResponse response) {
        String email = request.getEffectiveEmail();

        if (email == null || email.trim().isEmpty() || request.getOtp() == null || request.getPassword() == null) {
            return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                    .body(AuthResponse.builder().success(false).error("Email, OTP code, and password are required.").build());
        }

        if (request.getPassword().trim().length() < 6) {
            return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                    .body(AuthResponse.builder().success(false).error("Password must be at least 6 characters long.").build());
        }

        try {
            validationService.validateEmail(email);

            if (userRepository.existsByEmail(email)) {
                return ResponseEntity.status(HttpStatus.CONFLICT)
                        .body(AuthResponse.builder().success(false).error("This email is already registered.").build());
            }

            // Verify OTP
            otpService.verifyOtp(email, "Account Registration", request.getOtp());

            // Determine Name
            String name = request.getName();
            if (name == null || name.isBlank()) {
                name = email.split("@")[0];
            }

            User user = User.builder()
                    .email(email)
                    .password(passwordEncoder.encode(request.getPassword()))
                    .name(name.trim())
                    .isVerified(true)
                    .role("USER")
                    .status("ACTIVE")
                    .subscriptionTier("FREE")
                    .cardLimit(2)
                    .canAccessDashboard(true)
                    .canAccessReports(true)
                    .canEditSettings(true)
                    .lastLoginAt(LocalDateTime.now())
                    .loginCount(1)
                    .build();

            user = userRepository.save(user);
            categorySeedService.seedUserCategories(user.getId());

            // Default notification settings
            userNotificationSettingRepository.save(UserNotificationSetting.builder().userId(user.getId()).build());

            userActivityLogRepository.save(UserActivityLog.builder()
                    .userId(user.getId())
                    .userEmail(user.getEmail())
                    .action("REGISTER")
                    .details("New user account created and verified")
                    .build());

            String token = jwtUtil.generateToken(user.getId(), user.getEmail());
            setAuthCookie(response, token);

            return ResponseEntity.ok(AuthResponse.builder()
                    .success(true)
                    .user(UserDto.fromEntity(user))
                    .token(token)
                    .message("Account created and verified successfully!")
                    .build());

        } catch (IllegalArgumentException e) {
            return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                    .body(AuthResponse.builder().success(false).error(e.getMessage()).build());
        }
    }

    /**
     * Resend OTP.
     */
    @PostMapping("/resend-otp")
    public ResponseEntity<AuthResponse> resendOtp(@RequestBody AuthRequest request) {
        String email = request.getEffectiveEmail();
        if (email == null || email.trim().isEmpty()) {
            return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                    .body(AuthResponse.builder().success(false).error("Email address is required.").build());
        }

        try {
            validationService.validateEmail(email);
            String purpose = request.getPurpose() != null ? request.getPurpose() : "Account Registration";
            String otp = otpService.generateAndSendOtp(email, purpose);

            return ResponseEntity.ok(AuthResponse.builder()
                    .success(true)
                    .identifier(email)
                    .devOtp(otpService.isRealChannelConfigured() ? null : otp)
                    .expiresInSeconds(300)
                    .message("A new 6-digit code has been sent to " + email)
                    .build());
        } catch (Exception e) {
            return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                    .body(AuthResponse.builder().success(false).error(e.getMessage()).build());
        }
    }

    /**
     * Login: Sign in with Email and Password.
     * Checks:
     * 1. Unregistered -> returns 404 + unregistered: true (auto redirect to signup)
     * 2. Scheduled maintenance -> regular users blocked with maintenance details
     * 3. Account locks (TEMP, FULL, PERMANENT) -> blocked with specific warning message
     * 4. Session tracking -> increments loginCount, records lastLoginAt, logs activity, sends mail alert
     */
    @PostMapping("/login")
    public ResponseEntity<AuthResponse> login(@RequestBody AuthRequest request, HttpServletRequest httpRequest, HttpServletResponse response) {
        String email = request.getEffectiveEmail();

        if (email == null || email.trim().isEmpty() || request.getPassword() == null) {
            return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                    .body(AuthResponse.builder().success(false).error("Please provide email and password.").build());
        }

        String identifier = email.trim();
        Optional<User> userOpt = userRepository.findByEmail(identifier.toLowerCase());
        if (userOpt.isEmpty()) {
            userOpt = userRepository.findByMemberId(identifier.toUpperCase());
        }
        if (userOpt.isEmpty()) {
            userOpt = userRepository.findByMemberId(identifier);
        }

        // 1. Unregistered account check
        if (userOpt.isEmpty()) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND)
                    .body(AuthResponse.builder()
                            .success(false)
                            .unregistered(true)
                            .error("Account not found with this identifier. We're redirecting you to Create an Account.")
                            .build());
        }

        User user = userOpt.get();

        // 2. Account Lock Checks (Evaluate first so locked users immediately receive warning notice with admin description)
        String lockType = user.getLockType() != null ? user.getLockType().toUpperCase() : "NONE";
        String lockReason = (user.getLockReason() != null && !user.getLockReason().isBlank())
                ? user.getLockReason()
                : "Account restricted by administrator.";

        if ("TEMP".equals(lockType)) {
            if (user.getLockUntil() != null && LocalDateTime.now().isBefore(user.getLockUntil())) {
                return ResponseEntity.status(HttpStatus.FORBIDDEN)
                        .body(AuthResponse.builder()
                                .success(false)
                                .isLocked(true)
                                .lockType("TEMP")
                                .lockUntil(user.getLockUntil().toString())
                                .lockReason(lockReason)
                                .error("Your account has been temporarily locked until " + user.getLockUntil() + ". Reason: " + lockReason)
                                .build());
            } else if (user.getLockUntil() != null) {
                // Auto-expired temp lock -> unlock account automatically
                user.setLockType("NONE");
                user.setStatus("ACTIVE");
                user.setLockReason(null);
                user.setLockUntil(null);
                userRepository.save(user);
            } else {
                return ResponseEntity.status(HttpStatus.FORBIDDEN)
                        .body(AuthResponse.builder()
                                .success(false)
                                .isLocked(true)
                                .lockType("TEMP")
                                .lockReason(lockReason)
                                .error("Your account is temporarily locked. Reason: " + lockReason)
                                .build());
            }
        } else if (!"NONE".equalsIgnoreCase(lockType) || "LOCKED".equalsIgnoreCase(user.getStatus()) || "SUSPENDED".equalsIgnoreCase(user.getStatus())) {
            String effectiveLockType = "PERMANENT".equalsIgnoreCase(lockType) ? "PERMANENT" : "FULL";
            return ResponseEntity.status(HttpStatus.FORBIDDEN)
                    .body(AuthResponse.builder()
                            .success(false)
                            .isLocked(true)
                            .lockType(effectiveLockType)
                            .lockReason(lockReason)
                            .error("Your account is currently locked. Reason: " + lockReason)
                            .build());
        }

        // Check member expiration
        if (user.getMemberExpiresAt() != null && LocalDateTime.now().isAfter(user.getMemberExpiresAt())) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN)
                    .body(AuthResponse.builder()
                            .success(false)
                            .error("Your member access expired on " + user.getMemberExpiresAt().format(java.time.format.DateTimeFormatter.ofPattern("dd MMM yyyy, HH:mm")) + ". Please contact the workspace owner to renew access.")
                            .build());
        }

        // Brute-force cooldown check
        if (user.getLoginCooldownUntil() != null) {
            if (LocalDateTime.now().isBefore(user.getLoginCooldownUntil())) {
                long secsLeft = Math.max(1, java.time.temporal.ChronoUnit.SECONDS.between(LocalDateTime.now(), user.getLoginCooldownUntil()));
                return ResponseEntity.status(HttpStatus.TOO_MANY_REQUESTS)
                        .body(AuthResponse.builder()
                                .success(false)
                                .error("Too many failed attempts. Please wait " + secsLeft + " seconds before trying again, or reset your password using a Backup Code.")
                                .build());
            } else {
                user.setFailedLoginAttempts(0);
                user.setLoginCooldownUntil(null);
            }
        }

        // Require server-verified CAPTCHA after 2 failed attempts
        int currentFails = user.getFailedLoginAttempts() != null ? user.getFailedLoginAttempts() : 0;
        if (currentFails >= 2) {
            if (!securityHardeningService.verifyCaptcha(request.getCaptchaAnswer(), request.getCaptchaToken())) {
                Map<String, String> cap = securityHardeningService.generateCaptcha();
                return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                        .body(AuthResponse.builder()
                                .success(false)
                                .requiresCaptcha(true)
                                .captchaQuestion(cap.get("question"))
                                .captchaToken(cap.get("token"))
                                .error("Please solve the security verification challenge to continue.")
                                .build());
            }
        }

        // Check password
        if (!passwordEncoder.matches(request.getPassword(), user.getPassword())) {
            int fails = currentFails + 1;
            user.setFailedLoginAttempts(fails);
            if (fails >= 5) {
                user.setLoginCooldownUntil(LocalDateTime.now().plusMinutes(5));
            }
            userRepository.save(user);

            auditLogService.record(
                    user.getId(),
                    user.getEmail(),
                    fails >= 5 ? "LOGIN_COOLDOWN" : "FAILED_LOGIN",
                    fails >= 5 ? "5 failed login attempts — 5 minute cooldown activated" : "Failed login attempt (invalid password)",
                    httpRequest);

            Map<String, String> cap = fails >= 2 ? securityHardeningService.generateCaptcha() : null;
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                    .body(AuthResponse.builder()
                            .success(false)
                            .requiresCaptcha(fails >= 2)
                            .captchaQuestion(cap != null ? cap.get("question") : null)
                            .captchaToken(cap != null ? cap.get("token") : null)
                            .error(fails >= 5
                                    ? "Too many failed attempts. Login temporarily locked for 5 minutes."
                                    : "Invalid email or password.")
                            .build());
        }

        // Transparently upgrade legacy BCrypt password hashes to Argon2id on login
        String originalEncodedPassword = user.getPassword();
        boolean upgradedToArgon2 = false;
        if (originalEncodedPassword != null && !originalEncodedPassword.startsWith("{argon2")) {
            try {
                user.setPassword(passwordEncoder.encode(request.getPassword()));
                upgradedToArgon2 = true;
            } catch (Exception ex) {
                logger.warn("Argon2id upgrade skipped for {}: {}", user.getEmail(), ex.getMessage());
            }
        }

        // Reset failed attempt counter on valid password
        if (currentFails > 0 || user.getLoginCooldownUntil() != null) {
            user.setFailedLoginAttempts(0);
            user.setLoginCooldownUntil(null);
        }
        try {
            user = userRepository.save(user);
        } catch (Exception ex) {
            if (upgradedToArgon2) {
                // Fallback if DB column length rejected Argon2id hash
                user.setPassword(originalEncodedPassword);
                user = userRepository.save(user);
            } else {
                throw ex;
            }
        }

        boolean isAdminUser = user.getRole() != null &&
                (user.getRole().equalsIgnoreCase("ADMIN") || user.getRole().equalsIgnoreCase("SUPER_ADMIN"));

        // Enforce Portal Isolation: Admin login works ONLY in Admin portal, User login works ONLY in User portal
        String portal = request.getLoginPortal() != null ? request.getLoginPortal().trim().toUpperCase() : null;
        if (portal != null) {
            if ("USER".equals(portal) && isAdminUser) {
                return ResponseEntity.status(HttpStatus.FORBIDDEN)
                        .body(AuthResponse.builder()
                                .success(false)
                                .error("Administrator accounts must sign in using the Admin Login portal. Please switch to the Admin tab.")
                                .build());
            }
            if ("ADMIN".equals(portal) && !isAdminUser) {
                return ResponseEntity.status(HttpStatus.FORBIDDEN)
                        .body(AuthResponse.builder()
                                .success(false)
                                .error("Access denied: This portal is strictly for Administrators. Regular users please sign in via the User Login tab.")
                                .build());
            }
        }

        // 3. Scheduled Maintenance Check
        Optional<SystemSetting> maintSetting = systemSettingRepository.findBySettingKey("MAINTENANCE_ACTIVE");
        if (maintSetting.isPresent() && "true".equalsIgnoreCase(maintSetting.get().getSettingValue()) && !isAdminUser) {
            String maintMsg = systemSettingRepository.findBySettingKey("MAINTENANCE_MESSAGE")
                    .map(SystemSetting::getSettingValue)
                    .orElse("System maintenance is underway. Regular logins are temporarily paused.");
            String maintEnd = systemSettingRepository.findBySettingKey("MAINTENANCE_END")
                    .map(SystemSetting::getSettingValue)
                    .orElse("Shortly");

            return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
                    .body(AuthResponse.builder()
                            .success(false)
                            .isMaintenance(true)
                            .maintenanceMessage(maintMsg)
                            .maintenanceEnd(maintEnd)
                            .error("Scheduled Maintenance Underway: " + maintMsg)
                            .build());
        }

        // Check if account has been verified
        if (user.getIsVerified() == null || !user.getIsVerified()) {
            String otp = otpService.generateAndSendOtp(user.getEmail(), "Account Verification");

            return ResponseEntity.ok(AuthResponse.builder()
                    .success(false)
                    .requiresVerification(true)
                    .identifier(user.getEmail())
                    .devOtp(otpService.isRealChannelConfigured() ? null : otp)
                    .expiresInSeconds(300)
                    .message("Your account is not verified yet. We have sent a 6-digit verification code to " + user.getEmail())
                    .build());
        }

        // Check if Two-Step Authentication (2FA) is enabled
        if (Boolean.TRUE.equals(user.getTwoFactorEnabled())) {
            String pending2faToken = jwtUtil.generateTwoFactorPendingToken(user.getId(), user.getEmail());
            return ResponseEntity.ok(AuthResponse.builder()
                    .success(true)
                    .requiresTwoFactor(true)
                    .twoFactorToken(pending2faToken)
                    .identifier(user.getEmail())
                    .expiresInSeconds(300)
                    .message("Enter the 6-digit code from your Google/Microsoft Authenticator app or a backup code.")
                    .build());
        }

        return completeUserLogin(user, httpRequest, response, "LOGIN",
                "Signed in successfully (" + (user.getRole() != null ? user.getRole() : "USER") + ")");
    }

    private ResponseEntity<AuthResponse> completeUserLogin(
            User user,
            HttpServletRequest httpRequest,
            HttpServletResponse response,
            String actionName,
            String actionDetails) {
        boolean suspicious = false;
        try {
            suspicious = securityHardeningService.isNewDeviceOrIp(user.getId(), httpRequest);
        } catch (Exception ignored) {}

        // Update login stats
        user.setLastLoginAt(LocalDateTime.now());
        user.setLastActivityAt(LocalDateTime.now());
        user.setLoginCount((user.getLoginCount() != null ? user.getLoginCount() : 0) + 1);
        user = userRepository.save(user);

        // Record tamper-resistant hash-chained Activity Log
        try {
            auditLogService.record(
                    user.getId(),
                    user.getEmail(),
                    suspicious ? "SUSPICIOUS_LOGIN" : actionName,
                    suspicious ? (actionDetails + " [New IP/Device detected]") : actionDetails,
                    httpRequest);
        } catch (Exception ex) {
            logger.warn("Audit log record failed for {}: {}", user.getEmail(), ex.getMessage());
        }

        // Check temporary password expiry
        boolean isTempPwd = Boolean.TRUE.equals(user.getIsTemporaryPassword());
        boolean mustChangePwd = Boolean.TRUE.equals(user.getMustChangePassword()) || isTempPwd;

        if (isTempPwd && user.getTemporaryPasswordExpiresAt() != null) {
            if (user.getTemporaryPasswordExpiresAt().isBefore(LocalDateTime.now())) {
                return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                        .body(AuthResponse.builder()
                                .success(false)
                                .error("Your temporary password has expired. Please ask your administrator to generate a new one.")
                                .build());
            }
        }

        // Dispatch Login Alert Email if enabled OR if suspicious new device/IP detected
        Optional<UserNotificationSetting> notifOpt = userNotificationSettingRepository.findByUserId(user.getId());
        if (suspicious || (notifOpt.isPresent() && Boolean.TRUE.equals(notifOpt.get().getLoginMail()))) {
            final String uEmail = user.getEmail();
            final String uName = user.getName();
            final String clientIp = com.networth.service.AuditLogService.extractClientIp(httpRequest);
            final String timeNow = LocalDateTime.now().toString();
            java.util.concurrent.CompletableFuture.runAsync(() -> {
                try {
                    emailService.sendLoginAlertEmail(uEmail, uName, clientIp, timeNow);
                } catch (Exception ignored) {}
            });
        }

        String token = jwtUtil.generateToken(user.getId(), user.getEmail(), user.getTokenVersion());
        setAuthCookie(response, token);
        try {
            securityHardeningService.issueRefreshToken(user, httpRequest, response);
        } catch (Exception ex) {
            logger.warn("Refresh token issue skipped for {}: {}", user.getEmail(), ex.getMessage());
        }

        User parent = null;
        if (user.getParentUserId() != null) {
            parent = userRepository.findById(user.getParentUserId()).orElse(null);
        }

        return ResponseEntity.ok(AuthResponse.builder()
                .success(true)
                .user(UserDto.fromEntity(user, parent))
                .token(token)
                .isTemporaryPassword(isTempPwd)
                .mustChangePassword(mustChangePwd)
                .build());
    }

    /**
     * Step 2 of Login when Two-Step Authentication (2FA) is enabled.
     * Accepts either a 6-digit TOTP code (Google/Microsoft Authenticator) or a single-use Backup Code.
     */
    @PostMapping("/verify-2fa-login")
    public ResponseEntity<AuthResponse> verifyTwoFactorLogin(
            @RequestBody AuthRequest request,
            HttpServletRequest httpRequest,
            HttpServletResponse response) {
        String pendingToken = request.getTwoFactorToken();
        if (pendingToken == null || !jwtUtil.validateToken(pendingToken) || !jwtUtil.isTwoFactorPendingToken(pendingToken)) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                    .body(AuthResponse.builder().success(false).error("2FA session expired. Please sign in again.").build());
        }

        Long userId = jwtUtil.extractUserId(pendingToken);
        User user = userId != null ? userRepository.findById(userId).orElse(null) : null;
        if (user == null) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND)
                    .body(AuthResponse.builder().success(false).error("Account not found.").build());
        }

        if (user.getLoginCooldownUntil() != null && LocalDateTime.now().isBefore(user.getLoginCooldownUntil())) {
            long secsLeft = Math.max(1, java.time.temporal.ChronoUnit.SECONDS.between(LocalDateTime.now(), user.getLoginCooldownUntil()));
            return ResponseEntity.status(HttpStatus.TOO_MANY_REQUESTS)
                    .body(AuthResponse.builder().success(false).error("Too many failed attempts. Wait " + secsLeft + "s before retrying.").build());
        }

        String totpCode = request.getTotpCode();
        String backupCode = request.getBackupCode();

        boolean verified = false;
        boolean usedBackup = false;
        if (totpCode != null && !totpCode.isBlank()) {
            verified = totpService.verifyCode(sensitiveDataEncryptor.decrypt(user.getTwoFactorSecret()), totpCode);
        } else if (backupCode != null && !backupCode.isBlank()) {
            verified = totpService.consumeBackupCode(user, backupCode, passwordEncoder);
            usedBackup = verified;
        }

        if (!verified) {
            int fails = (user.getFailedLoginAttempts() != null ? user.getFailedLoginAttempts() : 0) + 1;
            user.setFailedLoginAttempts(fails);
            if (fails >= 5) {
                user.setLoginCooldownUntil(LocalDateTime.now().plusMinutes(5));
            }
            userRepository.save(user);

            userActivityLogRepository.save(UserActivityLog.builder()
                    .userId(user.getId())
                    .userEmail(user.getEmail())
                    .action("FAILED_2FA")
                    .details("Failed Two-Step verification attempt")
                    .ipAddress(httpRequest.getRemoteAddr())
                    .userAgent(httpRequest.getHeader("User-Agent"))
                    .build());

            return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                    .body(AuthResponse.builder().success(false).error(
                            fails >= 5
                                    ? "Too many invalid codes. Locked for 5 minutes."
                                    : "Invalid verification code. Please check your Authenticator app or backup code."
                    ).build());
        }

        user.setFailedLoginAttempts(0);
        user.setLoginCooldownUntil(null);

        String action = usedBackup ? "BACKUP_CODE_USED" : "LOGIN";
        String details = usedBackup
                ? "Signed in using single-use Backup Recovery Code (" + totpService.countRemainingBackupCodes(user) + " remaining)"
                : "Signed in with Two-Step Authentication (" + (user.getRole() != null ? user.getRole() : "USER") + ")";

        return completeUserLogin(user, httpRequest, response, action, details);
    }

    /**
     * Forgot Password recovery using a single-use Backup Code.
     * Enforces strong password policy, consumes the backup code, and revokes all existing sessions.
     */
    @PostMapping("/reset-password-backup")
    public ResponseEntity<?> resetPasswordWithBackupCode(
            @RequestBody AuthRequest request,
            HttpServletRequest httpRequest) {
        String email = request.getEffectiveEmail();
        String backupCode = request.getBackupCode();
        String newPassword = request.getNewPassword() != null ? request.getNewPassword() : request.getPassword();

        if (email == null || backupCode == null || backupCode.isBlank() || newPassword == null) {
            return ResponseEntity.badRequest().body(Map.of("success", false, "error", "Email, backup code, and new password are required."));
        }

        try {
            totpService.validateStrongPassword(newPassword);
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest().body(Map.of("success", false, "error", e.getMessage()));
        }

        Optional<User> userOpt = userRepository.findByEmail(email.trim().toLowerCase());
        if (userOpt.isEmpty()) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of("success", false, "error", "No account found for this email."));
        }
        User user = userOpt.get();

        if (user.getLoginCooldownUntil() != null && LocalDateTime.now().isBefore(user.getLoginCooldownUntil())) {
            long secsLeft = Math.max(1, java.time.temporal.ChronoUnit.SECONDS.between(LocalDateTime.now(), user.getLoginCooldownUntil()));
            return ResponseEntity.status(HttpStatus.TOO_MANY_REQUESTS)
                    .body(Map.of("success", false, "error", "Too many failed attempts. Please wait " + secsLeft + " seconds."));
        }

        if (!totpService.consumeBackupCode(user, backupCode, passwordEncoder)) {
            int fails = (user.getFailedLoginAttempts() != null ? user.getFailedLoginAttempts() : 0) + 1;
            user.setFailedLoginAttempts(fails);
            if (fails >= 5) {
                user.setLoginCooldownUntil(LocalDateTime.now().plusMinutes(5));
            }
            userRepository.save(user);

            userActivityLogRepository.save(UserActivityLog.builder()
                    .userId(user.getId())
                    .userEmail(user.getEmail())
                    .action("FAILED_BACKUP_RESET")
                    .details("Invalid backup code entered during password reset")
                    .ipAddress(httpRequest.getRemoteAddr())
                    .userAgent(httpRequest.getHeader("User-Agent"))
                    .build());

            return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                    .body(Map.of("success", false, "error", "Invalid or already used backup code."));
        }

        user.setPassword(passwordEncoder.encode(newPassword));
        user.setIsTemporaryPassword(false);
        user.setTemporaryPasswordExpiresAt(null);
        user.setMustChangePassword(false);
        user.setFailedLoginAttempts(0);
        user.setLoginCooldownUntil(null);
        user.setTokenVersion((user.getTokenVersion() != null ? user.getTokenVersion() : 0) + 1);
        userRepository.save(user);

        int remaining = totpService.countRemainingBackupCodes(user);
        userActivityLogRepository.save(UserActivityLog.builder()
                .userId(user.getId())
                .userEmail(user.getEmail())
                .action("PASSWORD_RESET_VIA_BACKUP")
                .details("Password reset using Backup Recovery Code (" + remaining + " codes remaining). All active sessions signed out.")
                .ipAddress(httpRequest.getRemoteAddr())
                .userAgent(httpRequest.getHeader("User-Agent"))
                .build());

        try {
            Optional<UserNotificationSetting> notifOpt = userNotificationSettingRepository.findByUserId(user.getId());
            if (notifOpt.isEmpty() || Boolean.TRUE.equals(notifOpt.get().getPwdResetMail())) {
                emailService.sendPasswordResetEmail(user.getEmail(), user.getName());
            }
        } catch (Exception ignored) {}

        return ResponseEntity.ok(Map.of(
                "success", true,
                "message", "Password reset successfully! All previous sessions were signed out. You can now sign in with your new password.",
                "backupCodesRemaining", remaining
        ));
    }

    /**
     * Verify unverified existing account via Email OTP.
     */
    @PostMapping("/verify-existing-account")
    public ResponseEntity<AuthResponse> verifyExistingAccount(@RequestBody AuthRequest request, HttpServletResponse response) {
        String email = request.getEffectiveEmail();

        if (email == null || email.trim().isEmpty() || request.getOtp() == null) {
            return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                    .body(AuthResponse.builder().success(false).error("Email and OTP code are required.").build());
        }

        Optional<User> userOpt = userRepository.findByEmail(email);

        if (userOpt.isEmpty()) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND)
                    .body(AuthResponse.builder().success(false).error("Account not found.").build());
        }

        User user = userOpt.get();

        try {
            otpService.verifyOtp(user.getEmail(), "Account Verification", request.getOtp());

            user.setIsVerified(true);
            user.setLastLoginAt(LocalDateTime.now());
        user.setLastActivityAt(LocalDateTime.now());
            user.setLoginCount((user.getLoginCount() != null ? user.getLoginCount() : 0) + 1);
            user = userRepository.save(user);

            String token = jwtUtil.generateToken(user.getId(), user.getEmail());
            setAuthCookie(response, token);

            return ResponseEntity.ok(AuthResponse.builder()
                    .success(true)
                    .user(UserDto.fromEntity(user))
                    .token(token)
                    .message("Account verified successfully! Welcome to FinTrack.")
                    .build());

        } catch (IllegalArgumentException e) {
            return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                    .body(AuthResponse.builder().success(false).error(e.getMessage()).build());
        }
    }

    /**
     * Fallback register endpoint (keeps demo login functional, auto-marks demo as verified).
     */
    @PostMapping("/register")
    public ResponseEntity<AuthResponse> register(@RequestBody AuthRequest request, HttpServletResponse response) {
        String email = request.getEffectiveEmail();
        if (email == null || request.getPassword() == null) {
            return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                    .body(AuthResponse.builder().success(false).error("Email and password required").build());
        }

        if (userRepository.existsByEmail(email)) {
            return ResponseEntity.status(HttpStatus.CONFLICT)
                    .body(AuthResponse.builder().success(false).error("Email already in use").build());
        }

        boolean isDemo = "demo@fintrack.io".equalsIgnoreCase(email);
        String defaultTier = systemSettingRepository.findBySettingKey("DEFAULT_SUBSCRIPTION_PLAN")
                .map(SystemSetting::getSettingValue)
                .orElse("FREE")
                .toUpperCase();

        int cardLimit = isDemo ? 5 : 2;
        boolean canDash = true;
        boolean canRep = true;

        var planOpt = subscriptionPlanRepository.findByPlanCode(defaultTier);
        if (planOpt.isPresent()) {
            var plan = planOpt.get();
            cardLimit = isDemo ? 5 : plan.getMaxCreditCards();
            canDash = plan.getCanAccessDashboard();
            canRep = plan.getCanAccessReports();
        }

        User user = User.builder()
                .email(email)
                .password(passwordEncoder.encode(request.getPassword()))
                .name(request.getName() != null ? request.getName() : email.split("@")[0])
                .isVerified(isDemo)
                .role("USER")
                .status("ACTIVE")
                .subscriptionTier(defaultTier)
                .cardLimit(cardLimit)
                .canAccessDashboard(canDash)
                .canAccessReports(canRep)
                .canEditSettings(true)
                .lastLoginAt(LocalDateTime.now())
                .loginCount(1)
                .build();

        user = userRepository.save(user);
        categorySeedService.seedUserCategories(user.getId());

        String token = jwtUtil.generateToken(user.getId(), user.getEmail());
        setAuthCookie(response, token);

        return ResponseEntity.ok(AuthResponse.builder().success(true).user(UserDto.fromEntity(user)).token(token).build());
    }

    @PostMapping("/check-email")
    public ResponseEntity<?> checkEmail(@RequestBody Map<String, String> body) {
        String email = body.get("email");
        if (email == null || email.trim().isEmpty()) {
            return ResponseEntity.badRequest().body(Map.of("error", "Email is required"));
        }
        boolean exists = userRepository.existsByEmail(email.trim().toLowerCase());
        return ResponseEntity.ok(Map.of("exists", exists));
    }

    @GetMapping("/me")
    public ResponseEntity<AuthResponse> me(@AuthenticationPrincipal UserPrincipal principal) {
        if (principal == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(AuthResponse.builder().success(false).error("Not authenticated").build());
        }
        Long currentUserId = principal.getActualUserId();
        User user = userRepository.findById(currentUserId).orElse(null);
        if (user == null) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND).body(AuthResponse.builder().success(false).error("User not found").build());
        }

        // Auto-expire TEMP lock if time has passed
        String lockType = user.getLockType() != null ? user.getLockType().toUpperCase() : "NONE";
        if ("TEMP".equals(lockType) && user.getLockUntil() != null && LocalDateTime.now().isAfter(user.getLockUntil())) {
            user.setLockType("NONE");
            user.setStatus("ACTIVE");
            user.setLockUntil(null);
            user.setLockReason(null);
            user = userRepository.save(user);
            lockType = "NONE";
        }

        boolean isLocked = false;
        String lockReason = (user.getLockReason() != null && !user.getLockReason().isBlank())
                ? user.getLockReason()
                : "Account restricted by administrator.";
        if ("TEMP".equals(lockType)) {
            if (user.getLockUntil() != null && LocalDateTime.now().isBefore(user.getLockUntil())) {
                isLocked = true;
            }
        } else if (!"NONE".equalsIgnoreCase(lockType) || "LOCKED".equalsIgnoreCase(user.getStatus()) || "SUSPENDED".equalsIgnoreCase(user.getStatus())) {
            isLocked = true;
        }

        User parent = null;
        if (user.getParentUserId() != null) {
            parent = userRepository.findById(user.getParentUserId()).orElse(null);
        }

        user.setLastActivityAt(LocalDateTime.now());
        user = userRepository.save(user);

        // Attach system maintenance status
        Optional<SystemSetting> maintSetting = systemSettingRepository.findBySettingKey("MAINTENANCE_ACTIVE");
        boolean isMaint = maintSetting.isPresent() && "true".equalsIgnoreCase(maintSetting.get().getSettingValue());
        String maintMsg = systemSettingRepository.findBySettingKey("MAINTENANCE_MESSAGE").map(SystemSetting::getSettingValue).orElse(null);
        String maintEnd = systemSettingRepository.findBySettingKey("MAINTENANCE_END").map(SystemSetting::getSettingValue).orElse(null);

        return ResponseEntity.ok(AuthResponse.builder()
                .success(true)
                .user(UserDto.fromEntity(user, parent))
                .isLocked(isLocked)
                .lockType(user.getLockType())
                .lockUntil(user.getLockUntil() != null ? user.getLockUntil().toString() : null)
                .lockReason(lockReason)
                .isMaintenance(isMaint)
                .maintenanceMessage(maintMsg)
                .maintenanceEnd(maintEnd)
                .build());
    }

    @PostMapping("/logout")
    public ResponseEntity<Map<String, Object>> logout(@AuthenticationPrincipal UserPrincipal principal, HttpServletResponse response) {
        if (principal != null) {
            User user = userRepository.findById(principal.getId()).orElse(null);
            if (user != null) {
                user.setLastLogoutAt(LocalDateTime.now());
                user.setLastActivityAt(null);
                userRepository.save(user);

                userActivityLogRepository.save(UserActivityLog.builder()
                        .userId(user.getId())
                        .userEmail(user.getEmail())
                        .action("LOGOUT")
                        .details("User signed out")
                        .build());
            }
        }

        Cookie cookie = new Cookie("token", "");
        cookie.setHttpOnly(true);
        cookie.setPath("/");
        cookie.setMaxAge(0);
        response.addCookie(cookie);
        return ResponseEntity.ok(Map.of("success", true, "message", "Logged out successfully"));
    }

    @PostMapping("/change-password")
    public ResponseEntity<?> changePassword(
            @AuthenticationPrincipal UserPrincipal principal,
            @RequestBody Map<String, String> body,
            HttpServletRequest httpRequest,
            HttpServletResponse response) {
        if (principal == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(Map.of("success", false, "error", "Unauthorized"));
        }

        String currentPassword = body.get("currentPassword");
        String newPassword = body.get("newPassword");

        if (currentPassword == null || newPassword == null) {
            return ResponseEntity.badRequest().body(Map.of("success", false, "error", "Current password and new password are required."));
        }

        try {
            totpService.validateStrongPassword(newPassword);
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest().body(Map.of("success", false, "error", e.getMessage()));
        }

        User user = userRepository.findById(principal.getId()).orElse(null);
        if (user == null) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of("success", false, "error", "User not found."));
        }

        if (!passwordEncoder.matches(currentPassword, user.getPassword())) {
            return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(Map.of("success", false, "error", "Current password does not match."));
        }

        user.setPassword(passwordEncoder.encode(newPassword));
        user.setTokenVersion((user.getTokenVersion() != null ? user.getTokenVersion() : 0) + 1);
        user = userRepository.save(user);

        String freshToken = jwtUtil.generateToken(user.getId(), user.getEmail(), user.getTokenVersion());
        setAuthCookie(response, freshToken);

        userActivityLogRepository.save(UserActivityLog.builder()
                .userId(user.getId())
                .userEmail(user.getEmail())
                .action("PASSWORD_RESET")
                .details("Password changed by user (other sessions signed out)")
                .ipAddress(httpRequest.getRemoteAddr())
                .userAgent(httpRequest.getHeader("User-Agent"))
                .build());

        // Send confirmation email
        Optional<UserNotificationSetting> notifOpt = userNotificationSettingRepository.findByUserId(user.getId());
        if (notifOpt.isEmpty() || Boolean.TRUE.equals(notifOpt.get().getPwdResetMail())) {
            emailService.sendPasswordResetEmail(user.getEmail(), user.getName());
        }

        return ResponseEntity.ok(Map.of(
                "success", true,
                "message", "Password changed successfully. Other sessions have been signed out.",
                "token", freshToken
        ));
    }

    @GetMapping("/security-status")
    public ResponseEntity<?> getSecurityStatus(@AuthenticationPrincipal UserPrincipal principal) {
        if (principal == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(Map.of("success", false, "error", "Unauthorized"));
        }
        User user = userRepository.findById(principal.getId()).orElse(null);
        if (user == null) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of("success", false, "error", "User not found."));
        }

        var logs = userActivityLogRepository.findByUserIdOrderByCreatedAtDesc(
                user.getId(),
                org.springframework.data.domain.PageRequest.of(0, 12)
        );
        java.util.List<Map<String, Object>> recentActivity = new java.util.ArrayList<>();
        for (UserActivityLog log : logs) {
            Map<String, Object> item = new java.util.LinkedHashMap<>();
            item.put("id", log.getId());
            item.put("action", log.getAction());
            item.put("details", log.getDetails());
            item.put("ipAddress", log.getIpAddress());
            item.put("userAgent", log.getUserAgent());
            item.put("createdAt", log.getCreatedAt());
            recentActivity.add(item);
        }

        Map<String, Object> data = new java.util.LinkedHashMap<>();
        data.put("twoFactorEnabled", Boolean.TRUE.equals(user.getTwoFactorEnabled()));
        data.put("twoFactorEnabledAt", user.getTwoFactorEnabledAt());
        data.put("backupCodesRemaining", totpService.countRemainingBackupCodes(user));
        data.put("isVerified", Boolean.TRUE.equals(user.getIsVerified()));
        data.put("email", user.getEmail());
        data.put("recentActivity", recentActivity);

        return ResponseEntity.ok(Map.of("success", true, "data", data));
    }

    @PostMapping("/2fa/setup")
    public ResponseEntity<?> setupTwoFactor(@AuthenticationPrincipal UserPrincipal principal) {
        if (principal == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(Map.of("success", false, "error", "Unauthorized"));
        }
        User user = userRepository.findById(principal.getId()).orElse(null);
        if (user == null) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of("success", false, "error", "User not found."));
        }

        String secret = totpService.generateBase32Secret();
        user.setTwoFactorPendingSecret(sensitiveDataEncryptor.encrypt(secret));
        userRepository.save(user);

        String otpAuthUri = totpService.buildOtpAuthUri(user.getEmail(), secret);
        return ResponseEntity.ok(Map.of(
                "success", true,
                "data", Map.of(
                        "secret", secret,
                        "otpAuthUri", otpAuthUri
                )
        ));
    }

    @PostMapping("/2fa/enable")
    public ResponseEntity<?> enableTwoFactor(
            @AuthenticationPrincipal UserPrincipal principal,
            @RequestBody Map<String, String> body,
            HttpServletRequest httpRequest) {
        if (principal == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(Map.of("success", false, "error", "Unauthorized"));
        }
        User user = userRepository.findById(principal.getId()).orElse(null);
        if (user == null) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of("success", false, "error", "User not found."));
        }

        String code = body.get("totpCode");
        String storedSecret = user.getTwoFactorPendingSecret() != null && !user.getTwoFactorPendingSecret().isBlank()
                ? user.getTwoFactorPendingSecret()
                : user.getTwoFactorSecret();
        String secret = sensitiveDataEncryptor.decrypt(storedSecret);

        if (secret == null || secret.isBlank()) {
            return ResponseEntity.badRequest().body(Map.of("success", false, "error", "Please start 2FA setup first."));
        }
        if (!totpService.verifyCode(secret, code)) {
            return ResponseEntity.badRequest().body(Map.of("success", false, "error", "Invalid 6-digit Authenticator code. Make sure your device time is synced."));
        }

        java.util.List<String> backupCodes = totpService.generateBackupCodes(8);
        user.setTwoFactorSecret(sensitiveDataEncryptor.encrypt(secret));
        user.setTwoFactorPendingSecret(null);
        user.setTwoFactorEnabled(true);
        user.setTwoFactorEnabledAt(LocalDateTime.now());
        user.setTwoFactorBackupCodesJson(totpService.hashBackupCodes(backupCodes, passwordEncoder));
        userRepository.save(user);

        userActivityLogRepository.save(UserActivityLog.builder()
                .userId(user.getId())
                .userEmail(user.getEmail())
                .action("2FA_ENABLED")
                .details("Enabled Google/Microsoft Two-Step Authentication & generated 8 backup codes")
                .ipAddress(httpRequest.getRemoteAddr())
                .userAgent(httpRequest.getHeader("User-Agent"))
                .build());

        return ResponseEntity.ok(Map.of(
                "success", true,
                "message", "Two-Step Authentication is now active! Save these 8 single-use backup codes safely.",
                "data", Map.of(
                        "backupCodes", backupCodes,
                        "backupCodesRemaining", backupCodes.size()
                )
        ));
    }

    @PostMapping("/2fa/disable")
    public ResponseEntity<?> disableTwoFactor(
            @AuthenticationPrincipal UserPrincipal principal,
            @RequestBody Map<String, String> body,
            HttpServletRequest httpRequest) {
        if (principal == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(Map.of("success", false, "error", "Unauthorized"));
        }
        User user = userRepository.findById(principal.getId()).orElse(null);
        if (user == null) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of("success", false, "error", "User not found."));
        }

        String password = body.get("password");
        if (password == null || !passwordEncoder.matches(password, user.getPassword())) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(Map.of("success", false, "error", "Incorrect account password."));
        }

        if (Boolean.TRUE.equals(user.getTwoFactorEnabled())) {
            String totpCode = body.get("totpCode");
            String backupCode = body.get("backupCode");
            boolean ok = (totpCode != null && totpService.verifyCode(sensitiveDataEncryptor.decrypt(user.getTwoFactorSecret()), totpCode))
                    || (backupCode != null && totpService.consumeBackupCode(user, backupCode, passwordEncoder));
            if (!ok) {
                return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                        .body(Map.of("success", false, "error", "Enter a valid Authenticator code or Backup Code to disable 2FA."));
            }
        }

        user.setTwoFactorEnabled(false);
        user.setTwoFactorSecret(null);
        user.setTwoFactorPendingSecret(null);
        user.setTwoFactorBackupCodesJson(null);
        user.setTwoFactorEnabledAt(null);
        userRepository.save(user);

        userActivityLogRepository.save(UserActivityLog.builder()
                .userId(user.getId())
                .userEmail(user.getEmail())
                .action("2FA_DISABLED")
                .details("Disabled Two-Step Authentication")
                .ipAddress(httpRequest.getRemoteAddr())
                .userAgent(httpRequest.getHeader("User-Agent"))
                .build());

        return ResponseEntity.ok(Map.of("success", true, "message", "Two-Step Authentication disabled."));
    }

    @PostMapping("/2fa/regenerate-backup-codes")
    public ResponseEntity<?> regenerateBackupCodes(
            @AuthenticationPrincipal UserPrincipal principal,
            @RequestBody Map<String, String> body,
            HttpServletRequest httpRequest) {
        if (principal == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(Map.of("success", false, "error", "Unauthorized"));
        }
        User user = userRepository.findById(principal.getId()).orElse(null);
        if (user == null) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of("success", false, "error", "User not found."));
        }
        if (!Boolean.TRUE.equals(user.getTwoFactorEnabled())) {
            return ResponseEntity.badRequest().body(Map.of("success", false, "error", "Enable Two-Step Authentication first."));
        }

        String password = body.get("password");
        if (password == null || !passwordEncoder.matches(password, user.getPassword())) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(Map.of("success", false, "error", "Incorrect account password."));
        }

        java.util.List<String> backupCodes = totpService.generateBackupCodes(8);
        user.setTwoFactorBackupCodesJson(totpService.hashBackupCodes(backupCodes, passwordEncoder));
        userRepository.save(user);

        userActivityLogRepository.save(UserActivityLog.builder()
                .userId(user.getId())
                .userEmail(user.getEmail())
                .action("BACKUP_CODES_REGENERATED")
                .details("Generated 8 new single-use Backup Recovery Codes (old codes invalidated)")
                .ipAddress(httpRequest.getRemoteAddr())
                .userAgent(httpRequest.getHeader("User-Agent"))
                .build());

        return ResponseEntity.ok(Map.of(
                "success", true,
                "message", "8 new backup codes generated. Previous backup codes are now invalid.",
                "data", Map.of(
                        "backupCodes", backupCodes,
                        "backupCodesRemaining", backupCodes.size()
                )
        ));
    }

    @PostMapping("/revoke-all-sessions")
    public ResponseEntity<?> revokeAllSessions(
            @AuthenticationPrincipal UserPrincipal principal,
            HttpServletRequest httpRequest,
            HttpServletResponse response) {
        if (principal == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(Map.of("success", false, "error", "Unauthorized"));
        }
        User user = userRepository.findById(principal.getId()).orElse(null);
        if (user == null) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of("success", false, "error", "User not found."));
        }

        user.setTokenVersion((user.getTokenVersion() != null ? user.getTokenVersion() : 0) + 1);
        user = userRepository.save(user);
        securityHardeningService.revokeAllForUser(user.getId());

        String freshToken = jwtUtil.generateToken(user.getId(), user.getEmail(), user.getTokenVersion());
        setAuthCookie(response, freshToken);
        securityHardeningService.issueRefreshToken(user, httpRequest, response);

        auditLogService.record(
                user.getId(),
                user.getEmail(),
                "SESSIONS_REVOKED",
                "Signed out all other active devices & browsers",
                httpRequest);

        return ResponseEntity.ok(Map.of(
                "success", true,
                "message", "All other devices and browser sessions have been signed out.",
                "token", freshToken
        ));
    }

    @PostMapping("/refresh")
    public ResponseEntity<?> refreshSession(
            @RequestBody(required = false) Map<String, String> body,
            HttpServletRequest request,
            HttpServletResponse response) {
        String rawRefresh = body != null ? body.get("refreshToken") : null;
        if ((rawRefresh == null || rawRefresh.isBlank()) && request.getCookies() != null) {
            for (Cookie c : request.getCookies()) {
                if ("refresh_token".equals(c.getName())) {
                    rawRefresh = c.getValue();
                    break;
                }
            }
        }
        try {
            var rotated = securityHardeningService.rotateRefreshToken(rawRefresh, request, response);
            User user = userRepository.findById(rotated.getUserId()).orElse(null);
            if (user == null) {
                return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(Map.of("success", false, "error", "User not found."));
            }
            String newAccessToken = jwtUtil.generateToken(user.getId(), user.getEmail(), user.getTokenVersion());
            setAuthCookie(response, newAccessToken);
            return ResponseEntity.ok(Map.of("success", true, "token", newAccessToken));
        } catch (SecurityException se) {
            securityHardeningService.clearRefreshCookie(response);
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(Map.of("success", false, "error", se.getMessage()));
        } catch (Exception e) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(Map.of("success", false, "error", "Session expired. Please sign in again."));
        }
    }

    @GetMapping("/sessions")
    public ResponseEntity<?> listSessions(@AuthenticationPrincipal UserPrincipal principal) {
        if (principal == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(Map.of("success", false, "error", "Unauthorized"));
        }
        return ResponseEntity.ok(Map.of("success", true, "data", securityHardeningService.listActiveSessions(principal.getId())));
    }

    @DeleteMapping("/sessions/{id}")
    public ResponseEntity<?> revokeSingleSession(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable Long id,
            HttpServletRequest request) {
        if (principal == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(Map.of("success", false, "error", "Unauthorized"));
        }
        boolean removed = securityHardeningService.revokeSession(principal.getId(), id);
        if (!removed) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of("success", false, "error", "Session not found."));
        }
        auditLogService.record(principal.getId(), principal.getEmail(), "SESSION_REMOTE_LOGOUT", "Remotely logged out session #" + id, request);
        return ResponseEntity.ok(Map.of("success", true, "message", "Device session signed out."));
    }

    // ==================== FIDO2 / WEBAUTHN PASSKEYS ====================

    @GetMapping("/passkeys")
    public ResponseEntity<?> listPasskeys(@AuthenticationPrincipal UserPrincipal principal) {
        if (principal == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(Map.of("success", false, "error", "Unauthorized"));
        }
        var list = userPasskeyRepository.findByUserIdOrderByCreatedAtDesc(principal.getId());
        java.util.List<Map<String, Object>> out = new java.util.ArrayList<>();
        for (var pk : list) {
            Map<String, Object> m = new java.util.LinkedHashMap<>();
            m.put("id", pk.getId());
            m.put("deviceName", pk.getDeviceName());
            m.put("createdAt", pk.getCreatedAt());
            m.put("lastUsedAt", pk.getLastUsedAt());
            out.add(m);
        }
        return ResponseEntity.ok(Map.of("success", true, "data", out));
    }

    @PostMapping("/passkeys/register/options")
    public ResponseEntity<?> passkeyRegisterOptions(@AuthenticationPrincipal UserPrincipal principal) {
        if (principal == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(Map.of("success", false, "error", "Unauthorized"));
        }
        String signedChallenge = securityHardeningService.createWebAuthnChallenge(principal.getId(), principal.getEmail());
        String decoded = new String(java.util.Base64.getUrlDecoder().decode(signedChallenge), java.nio.charset.StandardCharsets.UTF_8);
        String rawChallenge = decoded.split("\\|")[2];
        return ResponseEntity.ok(Map.of(
                "success", true,
                "data", Map.of(
                        "challenge", rawChallenge,
                        "signedChallengeToken", signedChallenge,
                        "rpName", "FinTrack Personal Finance",
                        "userId", java.util.Base64.getUrlEncoder().withoutPadding().encodeToString(
                                String.valueOf(principal.getId()).getBytes(java.nio.charset.StandardCharsets.UTF_8)),
                        "userEmail", principal.getEmail(),
                        "userName", principal.getUser().getName() != null ? principal.getUser().getName() : principal.getEmail()
                )
        ));
    }

    @PostMapping("/passkeys/register/finish")
    public ResponseEntity<?> passkeyRegisterFinish(
            @AuthenticationPrincipal UserPrincipal principal,
            @RequestBody Map<String, String> body,
            HttpServletRequest request) {
        if (principal == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(Map.of("success", false, "error", "Unauthorized"));
        }
        User user = userRepository.findById(principal.getId()).orElse(null);
        if (user == null) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of("success", false, "error", "User not found."));
        }
        var pk = securityHardeningService.registerPasskey(
                user,
                body.get("signedChallengeToken"),
                body.get("credentialId"),
                body.get("publicKeyBase64"),
                body.get("clientDataJSON"),
                body.get("deviceName"),
                body.get("transports")
        );
        auditLogService.record(user.getId(), user.getEmail(), "PASSKEY_REGISTERED", "Registered FIDO2 Passkey / Hardware Key: " + pk.getDeviceName(), request);
        return ResponseEntity.ok(Map.of("success", true, "message", "Passkey / Security Key registered!"));
    }

    @DeleteMapping("/passkeys/{id}")
    public ResponseEntity<?> deletePasskey(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable Long id,
            HttpServletRequest request) {
        if (principal == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(Map.of("success", false, "error", "Unauthorized"));
        }
        var list = userPasskeyRepository.findByUserIdOrderByCreatedAtDesc(principal.getId());
        var target = list.stream().filter(p -> p.getId().equals(id)).findFirst().orElse(null);
        if (target == null) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of("success", false, "error", "Passkey not found."));
        }
        userPasskeyRepository.delete(target);
        auditLogService.record(principal.getId(), principal.getEmail(), "PASSKEY_REMOVED", "Removed Passkey: " + target.getDeviceName(), request);
        return ResponseEntity.ok(Map.of("success", true, "message", "Passkey removed."));
    }

    @PostMapping("/passkeys/login/options")
    public ResponseEntity<?> passkeyLoginOptions(@RequestBody Map<String, String> body) {
        String email = body.get("email");
        if (email == null || email.isBlank()) {
            return ResponseEntity.badRequest().body(Map.of("success", false, "error", "Email is required."));
        }
        User user = userRepository.findByEmail(email.trim().toLowerCase()).orElse(null);
        if (user == null) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of("success", false, "error", "Account not found."));
        }
        var keys = userPasskeyRepository.findByUserIdOrderByCreatedAtDesc(user.getId());
        if (keys.isEmpty()) {
            return ResponseEntity.badRequest().body(Map.of("success", false, "error", "No passkey registered for this account."));
        }
        String signedChallenge = securityHardeningService.createWebAuthnChallenge(user.getId(), user.getEmail());
        String decoded = new String(java.util.Base64.getUrlDecoder().decode(signedChallenge), java.nio.charset.StandardCharsets.UTF_8);
        String rawChallenge = decoded.split("\\|")[2];
        java.util.List<String> allowIds = keys.stream().map(com.networth.entity.UserPasskey::getCredentialId).toList();
        return ResponseEntity.ok(Map.of(
                "success", true,
                "data", Map.of(
                        "challenge", rawChallenge,
                        "signedChallengeToken", signedChallenge,
                        "allowCredentialIds", allowIds
                )
        ));
    }

    @PostMapping("/passkeys/login/finish")
    public ResponseEntity<AuthResponse> passkeyLoginFinish(
            @RequestBody Map<String, String> body,
            HttpServletRequest httpRequest,
            HttpServletResponse response) {
        User user = securityHardeningService.verifyPasskeyAssertion(
                body.get("signedChallengeToken"),
                body.get("credentialId"),
                body.get("clientDataJSON"),
                body.get("authenticatorData")
        );
        return completeUserLogin(user, httpRequest, response, "LOGIN", "Signed in via FIDO2 Passkey / Hardware Security Key");
    }

    @GetMapping("/audit-integrity")
    @org.springframework.security.access.prepost.PreAuthorize("hasAnyRole('ADMIN', 'SUPER_ADMIN')")
    public ResponseEntity<?> checkAuditIntegrity() {
        boolean intact = auditLogService.verifyChainIntegrity(200);
        return ResponseEntity.ok(Map.of("success", true, "intact", intact));
    }

    @PostMapping("/change-temp-password")
    public ResponseEntity<?> changeTempPassword(@AuthenticationPrincipal UserPrincipal principal, @RequestBody Map<String, String> body) {
        if (principal == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(Map.of("success", false, "error", "Unauthorized"));
        }

        String newPassword = body.get("newPassword");
        if (newPassword == null || newPassword.trim().length() < 6) {
            return ResponseEntity.badRequest().body(Map.of("success", false, "error", "Password must be at least 6 characters long."));
        }

        User user = userRepository.findById(principal.getId()).orElse(null);
        if (user == null) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of("success", false, "error", "User not found."));
        }

        user.setPassword(passwordEncoder.encode(newPassword.trim()));
        user.setIsTemporaryPassword(false);
        user.setTemporaryPasswordExpiresAt(null);
        user.setMustChangePassword(false);
        user = userRepository.save(user);

        userActivityLogRepository.save(UserActivityLog.builder()
                .userId(user.getId())
                .userEmail(user.getEmail())
                .action("TEMP_PASSWORD_RESET")
                .details("User successfully configured new permanent password from temporary password session.")
                .build());

        // Send confirmation email
        Optional<UserNotificationSetting> notifOpt = userNotificationSettingRepository.findByUserId(user.getId());
        if (notifOpt.isEmpty() || Boolean.TRUE.equals(notifOpt.get().getPwdResetMail())) {
            emailService.sendPasswordResetEmail(user.getEmail(), user.getName());
        }

        return ResponseEntity.ok(Map.of(
                "success", true,
                "message", "New password configured successfully! Welcome to FinTrack.",
                "user", UserDto.fromEntity(user)
        ));
    }

    private void setAuthCookie(HttpServletResponse response, String token) {
        Cookie cookie = new Cookie("token", token);
        cookie.setHttpOnly(true);
        cookie.setPath("/");
        cookie.setMaxAge(7 * 24 * 60 * 60); // 7 days
        cookie.setAttribute("SameSite", "Lax");
        response.addCookie(cookie);
    }
}
