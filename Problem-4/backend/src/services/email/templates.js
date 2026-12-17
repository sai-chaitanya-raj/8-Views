const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const emailVerificationTemplate = ({ name, verifyUrl, expiresHours }) => {
  const safeName = escapeHtml(name || 'there');
  const safeUrl = escapeHtml(verifyUrl);
  return {
    subject: 'Verify your email — Client Task Tracker',
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; color: #1f2937;">
        <h2>Verify your email address</h2>
        <p>Hi ${safeName},</p>
        <p>Welcome to Client Task Tracker. Please verify your email address to activate full workspace access:</p>
        <p style="margin: 24px 0;">
          <a href="${safeUrl}" style="background: #2563eb; color: #ffffff; padding: 12px 20px; border-radius: 6px; text-decoration: none; font-weight: 600;">
            Verify Email
          </a>
        </p>
        <p>This link expires in ${Number(expiresHours)} hour(s). If you did not create this account, you can safely ignore this email.</p>
      </div>
    `.trim(),
    text: `Hi ${name || 'there'},\n\nPlease verify your email address for Client Task Tracker by visiting:\n${verifyUrl}\n\nThis link expires in ${Number(expiresHours)} hour(s).\n`,
  };
};

const passwordResetTemplate = ({ name, resetUrl, expiresMinutes }) => {
  const safeName = escapeHtml(name || 'there');
  const safeUrl = escapeHtml(resetUrl);
  return {
    subject: 'Reset your password — Client Task Tracker',
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; color: #1f2937;">
        <h2>Password Reset Request</h2>
        <p>Hi ${safeName},</p>
        <p>We received a request to reset your password. Click below to choose a new password:</p>
        <p style="margin: 24px 0;">
          <a href="${safeUrl}" style="background: #2563eb; color: #ffffff; padding: 12px 20px; border-radius: 6px; text-decoration: none; font-weight: 600;">
            Reset Password
          </a>
        </p>
        <p>This link expires in ${Number(expiresMinutes)} minutes and can only be used once. If you did not request a reset, ignore this email.</p>
      </div>
    `.trim(),
    text: `Hi ${name || 'there'},\n\nReset your password by visiting:\n${resetUrl}\n\nThis link expires in ${Number(expiresMinutes)} minutes and can only be used once.\n`,
  };
};

const passwordChangedTemplate = ({ name, changedAt }) => {
  const safeName = escapeHtml(name || 'there');
  const timestamp = escapeHtml(changedAt || new Date().toISOString());
  return {
    subject: 'Your password was changed — Client Task Tracker',
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; color: #1f2937;">
        <h2>Password Changed Notification</h2>
        <p>Hi ${safeName},</p>
        <p>Your Client Task Tracker account password was changed on ${timestamp}.</p>
        <p>All existing sessions have been signed out for security. If this wasn't you, reset your password immediately and contact your agency administrator.</p>
      </div>
    `.trim(),
    text: `Hi ${name || 'there'},\n\nYour password was changed on ${changedAt || new Date().toISOString()}. All existing sessions have been signed out.\n`,
  };
};

const newLoginTemplate = ({ name, ipAddress, userAgent, loginAt }) => {
  const safeName = escapeHtml(name || 'there');
  const safeIp = escapeHtml(ipAddress || 'unknown');
  const safeUa = escapeHtml(userAgent || 'unknown device');
  const safeTime = escapeHtml(loginAt || new Date().toISOString());
  return {
    subject: 'New sign-in to your account — Client Task Tracker',
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; color: #1f2937;">
        <h2>New Login Detected</h2>
        <p>Hi ${safeName},</p>
        <p>A new sign-in occurred on your account:</p>
        <ul>
          <li><strong>Time:</strong> ${safeTime}</li>
          <li><strong>IP Address:</strong> ${safeIp}</li>
          <li><strong>Device:</strong> ${safeUa}</li>
        </ul>
        <p>If this was not you, change your password and sign out of all sessions immediately.</p>
      </div>
    `.trim(),
    text: `Hi ${name || 'there'},\n\nNew sign-in detected at ${loginAt || new Date().toISOString()} from IP ${ipAddress || 'unknown'} (${userAgent || 'unknown device'}).\n`,
  };
};

export {
  emailVerificationTemplate,
  passwordResetTemplate,
  passwordChangedTemplate,
  newLoginTemplate,
};
