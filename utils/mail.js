import { logger } from '#utils/logger';

const deliveryMode = () => {
  if (process.env.SMTP_HOST) {
    return 'smtp';
  }
  if (process.env.NODE_ENV === 'production') {
    return 'unconfigured';
  }
  return 'log';
};

const sendPasswordReset = async ({ to, resetUrl }) => {
  const mode = deliveryMode();

  if (mode === 'log') {
    logger.info(`Password reset link for ${to}: ${resetUrl}`);
    return { delivered: false, logged: true };
  }

  if (mode === 'unconfigured') {
    logger.error('Password reset mail was not sent because SMTP_HOST is not set.');
    return { delivered: false, logged: false };
  }

  const { default: nodemailer } = await import('nodemailer');
  const transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: ['1', 'true', 'yes', 'on'].includes(String(process.env.SMTP_SECURE || '').toLowerCase()),
    auth: process.env.SMTP_USER
      ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD }
      : undefined
  });

  await transport.sendMail({
    from: process.env.MAIL_FROM || process.env.SMTP_USER,
    to,
    subject: 'Reset your password',
    text: `Reset your password:\n${resetUrl}\n\nThis link expires in one hour.`
  });

  return { delivered: true, logged: false };
};

export { deliveryMode, sendPasswordReset };
