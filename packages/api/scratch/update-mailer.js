const fs = require('fs');
const mailerPath = 'd:/SourceCode/gitlab/ems/packages/api/src/lib/mailer.ts';
const logoPath = 'd:/SourceCode/gitlab/ems/packages/web/public/logo-coteccons.png';

const logoB64 = fs.readFileSync(logoPath).toString('base64');
let content = fs.readFileSync(mailerPath, 'utf8');

const base64Const = `const LOGO_BASE64 = "data:image/png;base64,${logoB64}";\nconst LOGO_URL = \`\${(process.env.FRONTEND_URL ?? "http://localhost:3003").replace(/\\/$/, "")}/logo-coteccons.png\`;`;

content = content.replace(/const LOGO_URL = [^;]+;/, base64Const);

const oldImg = `<img src="\${LOGO_URL}" alt="Coteccons EMS" height="36" style="display:block;height:36px;width:auto;max-width:180px;background:#ffffff;padding:4px 8px;border-radius:4px;border:0;outline:none;" />`;

const newImg = `<table cellpadding="0" cellspacing="0" style="background:#ffffff;padding:6px 14px;border-radius:6px;border:0;">
                  <tr>
                    <td style="vertical-align:middle;padding-right:8px;">
                      <img src="\${LOGO_BASE64}" alt="Coteccons" height="28" style="display:block;height:28px;width:auto;border:0;outline:none;" />
                    </td>
                    <td style="vertical-align:middle;font-family:Arial,Helvetica,sans-serif;">
                      <span style="font-size:16px;font-weight:900;color:#16315E;letter-spacing:1px;line-height:1;display:inline-block;">COTECCONS</span>
                    </td>
                  </tr>
                </table>`;

if (content.includes(oldImg)) {
  content = content.replace(oldImg, newImg);
  fs.writeFileSync(mailerPath, content, 'utf8');
  console.log("Successfully updated mailer.ts with Base64 logo & brand header!");
} else {
  console.log("oldImg pattern not found, checking mailer.ts...");
}
