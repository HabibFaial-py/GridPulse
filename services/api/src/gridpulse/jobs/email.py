"""Responsive email presentation for computed GridPulse advice."""

from dataclasses import dataclass
from html import escape

from gridpulse.jobs.copilot import MessageInput, digest


@dataclass(frozen=True)
class EmailContent:
    subject: str
    text: str
    html: str


def email_content(subject: str, lines: list[str], base_url: str) -> EmailContent:
    dashboard = f"{base_url}/dashboard"
    preferences = f"{base_url}/settings#email-notifications"
    footer = "To unsubscribe, open Email notifications in GridPulse and select Stop daily emails."
    text = "\n\n".join([subject, *lines, f"Open GridPulse: {dashboard}", footer, preferences])
    body = "".join(
        f'<p style="margin:0 0 12px;line-height:1.55">{escape(line)}</p>' for line in lines
    )
    html = f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>{escape(subject)}</title></head>
<body style="margin:0;background:#f6f7f3;color:#17211e;font:16px Arial,sans-serif">
<table role="presentation" width="100%" style="background:#f6f7f3">
<tr><td align="center" style="padding:16px">
<table role="presentation" width="100%" style="max-width:560px;background:#fff">
<tr><td style="background:#17211e;color:#c4ed65;font-weight:bold;font-size:23px;padding:20px">
GridPulse</td></tr>
<tr><td style="padding:24px">
<h1 style="font-size:24px;line-height:1.2;margin:0 0 18px">{escape(subject)}</h1>
{body}
<p style="margin:22px 0 0"><a href="{escape(dashboard, quote=True)}"
style="display:inline-block;background:#c4ed65;color:#17211e;text-decoration:none;
font-weight:bold;padding:12px 16px">Open my energy plan</a></p>
</td></tr><tr><td style="border-top:1px solid #d9ded6;padding:18px 24px;
color:#52615a;font-size:14px;line-height:1.5">
{escape(footer)} <a href="{escape(preferences, quote=True)}" style="color:#315536">
Manage email preferences</a>
</td></tr></table></td></tr></table></body></html>"""
    return EmailContent(subject, text, html)


def plan_email(data: MessageInput, base_url: str, now=None) -> EmailContent:
    subject, *lines, _copilot_link = digest(data, base_url, now).splitlines()
    return email_content(subject, lines, base_url)
