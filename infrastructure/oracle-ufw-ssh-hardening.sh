#!/usr/bin/env bash
set -euo pipefail

# Oracle Cloud Ubuntu Host Hardening Script (Run as root/sudo)
# 1. Firewall: Allow ONLY SSH (22), HTTP (80), HTTPS (443). Keep MySQL (3307) & Spring Boot (8081) localhost-only.

ufw default deny incoming
ufw default allow outgoing
ufw allow 22/tcp
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable

# 2. SSH Hardening: Disable password authentication & root login
sed -i 's/^#*PasswordAuthentication.*/PasswordAuthentication no/' /etc/ssh/sshd_config
sed -i 's/^#*PermitRootLogin.*/PermitRootLogin no/' /etc/ssh/sshd_config
sed -i 's/^#*MaxAuthTries.*/MaxAuthTries 3/' /etc/ssh/sshd_config
systemctl reload ssh || systemctl reload sshd

# 3. Install & Enable Fail2Ban for SSH & Nginx brute-force protection
apt-get update && apt-get install -y fail2ban unattended-upgrades
systemctl enable --now fail2ban
dpkg-reconfigure -f noninteractive unattended-upgrades

echo "Host firewall, SSH hardening, Fail2Ban, and unattended security upgrades enabled."
