// E-mail templates in the same "exam paper" style as the web app.
// Every mail has an HTML version and a plain-text fallback.
const APP_URL = process.env.APP_URL || 'http://localhost:8080';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function layout(title, bodyHtml) {
  return `<!doctype html>
<html><body style="margin:0;padding:32px 12px;background:#f2ede1;font-family:Georgia,'Times New Roman',serif;color:#1c1b18">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center">
    <table role="presentation" width="560" cellspacing="0" cellpadding="0" style="max-width:560px;background:#fbf8f0;border:1px solid #ddd3bf">
      <tr><td style="padding:22px 32px;border-bottom:3px double #1c1b18">
        <span style="font-size:24px;font-weight:bold">Code<em style="color:#b83a28;font-weight:normal">Arena</em></span>
      </td></tr>
      <tr><td style="padding:28px 32px 8px">
        <div style="font:bold 11px monospace;letter-spacing:2px;text-transform:uppercase;color:#b83a28;margin-bottom:10px">${esc(title)}</div>
        ${bodyHtml}
      </td></tr>
      <tr><td style="padding:18px 32px 26px;font:12px Arial,sans-serif;color:#8a8370;border-top:1px solid #ddd3bf">
        You receive this e-mail because an account on CodeArena uses this address.
      </td></tr>
    </table>
  </td></tr></table>
</body></html>`;
}

const p = (html) => `<p style="font-size:16px;line-height:1.6;margin:0 0 14px">${html}</p>`;
const button = (href, label) =>
  `<p style="margin:22px 0"><a href="${esc(href)}" style="display:inline-block;background:#1c1b18;color:#fbf8f0;text-decoration:none;font:bold 14px Arial,sans-serif;padding:12px 18px">${esc(label)}</a></p>`;

const templates = {
  welcome: ({ username }) => ({
    subject: 'Welcome to CodeArena',
    text: `Hi ${username},\n\nYour CodeArena account is ready. Pick a problem, write your answer and get it marked in seconds:\n${APP_URL}\n\nGood luck!\nCodeArena`,
    html: layout('Welcome, candidate', [
      `<h1 style="font-size:28px;margin:0 0 14px">Hi ${esc(username)},</h1>`,
      p('Your account is ready. Pick a problem, write your answer in Python, C++ or JavaScript and get it marked in a sealed Docker sandbox in seconds.'),
      button(APP_URL, 'Start practising'),
      `<p style="font:600 22px 'Segoe Print','Bradley Hand',cursive;color:#b83a28;margin:0">Good luck!</p>`,
    ].join('')),
  }),

  'password-reset': ({ username, code, expiresInMin }) => ({
    subject: `${code} is your CodeArena reset code`,
    text: `Hi ${username},\n\nYour password reset code is: ${code}\nIt expires in ${expiresInMin} minutes and can be used once.\n\nIf you did not ask for this, ignore this e-mail: your password stays the same.\nCodeArena`,
    html: layout('Password reset', [
      `<h1 style="font-size:26px;margin:0 0 14px">Your reset code</h1>`,
      p(`Hi ${esc(username)}, enter this code on the reset page to choose a new password:`),
      `<div style="margin:22px 0;padding:18px;border:2px dashed #b83a28;text-align:center;font:bold 36px monospace;letter-spacing:12px;color:#1c1b18;background:#fff">${esc(code)}</div>`,
      p(`It expires in <b>${esc(expiresInMin)} minutes</b> and works only once.`),
      p('<span style="color:#8a8370">Did not ask for this? Simply ignore this e-mail: your password stays the same.</span>'),
    ].join('')),
  }),

  'password-changed': ({ username }) => ({
    subject: 'Your CodeArena password was changed',
    text: `Hi ${username},\n\nThe password of your CodeArena account was just changed.\nIf this was not you, reset it again immediately: ${APP_URL}/#/forgot\n\nCodeArena`,
    html: layout('Security notice', [
      `<h1 style="font-size:26px;margin:0 0 14px">Password changed</h1>`,
      p(`Hi ${esc(username)}, the password of your account was just changed.`),
      p('If this was you, there is nothing else to do.'),
      p('<b>Not you?</b> Reset your password again right away:'),
      button(`${APP_URL}/#/forgot`, 'Reset my password'),
    ].join('')),
  }),
};

function render(job) {
  const template = templates[job.type];
  if (!template) throw new Error(`Unknown e-mail type "${job.type}"`);
  return template(job);
}

module.exports = { render };
