const BREVO_API_URL = 'https://api.brevo.com/v3/smtp/email';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const sendWithBrevo = async ({
  to,
  toName,
  subject,
  html,
  text,
  template,
}) => {
  const apiKey = process.env.BREVO_API_KEY;
  const senderEmail = process.env.EMAIL_FROM_ADDRESS;
  const senderName = process.env.EMAIL_FROM_NAME || 'Client Task Tracker';

  if (!apiKey || !senderEmail) {
    throw new Error(
      'Brevo email provider requires BREVO_API_KEY and EMAIL_FROM_ADDRESS environment variables'
    );
  }

  const payload = {
    sender: {
      name: senderName,
      email: senderEmail,
    },
    to: [
      {
        email: to,
        ...(toName ? { name: toName } : {}),
      },
    ],
    subject,
    htmlContent: html,
    textContent: text,
  };

  let lastError;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      const response = await fetch(BREVO_API_URL, {
        method: 'POST',
        headers: {
          accept: 'application/json',
          'content-type': 'application/json',
          'api-key': apiKey,
        },
        body: JSON.stringify(payload),
      });

      const body = await response.json().catch(() => ({}));

      if (!response.ok) {
        const detail = body?.message ? `: ${body.message}` : '';
        const error = new Error(
          `Brevo delivery failed with status ${response.status}${detail}`
        );
        error.status = response.status;
        if (response.status >= 500 && attempt < 2) {
          lastError = error;
          await sleep(150);
          continue;
        }
        throw error;
      }

      const messageId = body?.messageId || null;
      console.info(
        JSON.stringify({
          ts: new Date().toISOString(),
          level: 'email',
          provider: 'brevo',
          template,
          status: 'sent',
          messageId,
        })
      );

      return {
        delivered: true,
        provider: 'brevo',
        messageId,
      };
    } catch (error) {
      lastError = error;
      if (attempt < 2 && (!error.status || error.status >= 500)) {
        await sleep(150);
        continue;
      }
      break;
    }
  }

  console.error(
    JSON.stringify({
      ts: new Date().toISOString(),
      level: 'email',
      provider: 'brevo',
      template,
      status: 'failed',
      reason: lastError?.message || 'Unknown error',
    })
  );

  throw lastError;
};

export { sendWithBrevo };
