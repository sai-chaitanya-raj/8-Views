import crypto from 'node:crypto';

const capturedEmails = [];
let simulatedFailureReason = null;

const sendWithDevProvider = async ({
  to,
  toName,
  subject,
  html,
  text,
  template,
}) => {
  if (simulatedFailureReason) {
    console.error(
      JSON.stringify({
        ts: new Date().toISOString(),
        level: 'email',
        provider: 'dev',
        template,
        status: 'failed',
        reason: simulatedFailureReason,
      })
    );
    throw new Error(simulatedFailureReason);
  }

  const messageId = `dev-${crypto.randomUUID()}`;
  if (process.env.NODE_ENV === 'test') {
    capturedEmails.push({
      messageId,
      to,
      toName,
      subject,
      html,
      text,
      template,
      sentAt: new Date().toISOString(),
    });
  }

  console.info(
    JSON.stringify({
      ts: new Date().toISOString(),
      level: 'email',
      provider: 'dev',
      template,
      status: 'sent',
      messageId,
    })
  );

  return {
    delivered: true,
    provider: 'dev',
    messageId,
  };
};

const getCapturedEmails = () => [...capturedEmails];

const clearCapturedEmails = () => {
  capturedEmails.length = 0;
  simulatedFailureReason = null;
};

const setSimulatedEmailFailure = (reason) => {
  simulatedFailureReason = reason || null;
};

export {
  sendWithDevProvider,
  getCapturedEmails,
  clearCapturedEmails,
  setSimulatedEmailFailure,
};
