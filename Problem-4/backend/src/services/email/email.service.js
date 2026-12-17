import { isProduction } from '../../config/env.js';
import { sendWithBrevo } from './brevo.provider.js';
import {
  sendWithDevProvider,
  getCapturedEmails,
  clearCapturedEmails,
  setSimulatedEmailFailure,
} from './dev.provider.js';
import {
  emailVerificationTemplate,
  passwordResetTemplate,
  passwordChangedTemplate,
  newLoginTemplate,
} from './templates.js';

const resolveProviderName = () => {
  if (process.env.EMAIL_PROVIDER) {
    return process.env.EMAIL_PROVIDER.toLowerCase();
  }
  if (isProduction() || process.env.BREVO_API_KEY) {
    return 'brevo';
  }
  return 'console';
};

const dispatchEmail = async (message) => {
  const provider = resolveProviderName();
  if (provider === 'brevo') {
    return sendWithBrevo(message);
  }
  return sendWithDevProvider(message);
};

const sendEmailVerification = async ({ to, name, verifyUrl, expiresHours }) => {
  const content = emailVerificationTemplate({ name, verifyUrl, expiresHours });
  return dispatchEmail({
    to,
    toName: name,
    template: 'email_verification',
    ...content,
  });
};

const sendPasswordReset = async ({ to, name, resetUrl, expiresMinutes }) => {
  const content = passwordResetTemplate({ name, resetUrl, expiresMinutes });
  return dispatchEmail({
    to,
    toName: name,
    template: 'password_reset',
    ...content,
  });
};

const sendPasswordChangedNotification = async ({ to, name, changedAt }) => {
  const content = passwordChangedTemplate({ name, changedAt });
  return dispatchEmail({
    to,
    toName: name,
    template: 'password_changed',
    ...content,
  });
};

const sendNewLoginNotification = async ({
  to,
  name,
  ipAddress,
  userAgent,
  loginAt,
}) => {
  const content = newLoginTemplate({ name, ipAddress, userAgent, loginAt });
  return dispatchEmail({
    to,
    toName: name,
    template: 'new_login',
    ...content,
  });
};

export {
  resolveProviderName,
  sendEmailVerification,
  sendPasswordReset,
  sendPasswordChangedNotification,
  sendNewLoginNotification,
  getCapturedEmails,
  clearCapturedEmails,
  setSimulatedEmailFailure,
};
