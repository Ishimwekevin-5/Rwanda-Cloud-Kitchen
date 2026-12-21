/**
 * Client-side Gmail API helpers using the in-memory OAuth access token.
 * Every send call must be gated by explicit user confirmation in GmailConfirmModal.
 */

export interface GmailEmailPayload {
  to: string[];
  subject: string;
  htmlBody: string;
  textPreview: string;
}

export interface GmailMessageSummary {
  id: string;
  threadId: string;
  subject: string;
  from: string;
  to: string;
  date: string;
  snippet: string;
}

function escapeHtml(raw: string): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function toBase64Url(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function encodeMimeHeader(value: string): string {
  // Use UTF-8 base64 encoded-word if non-ASCII characters are present
  if (/[^\x20-\x7E]/.test(value)) {
    const bytes = new TextEncoder().encode(value);
    let binary = '';
    for (let i = 0; i < bytes.length; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return `=?UTF-8?B?${btoa(binary)}?=`;
  }
  return value;
}

export async function sendGmailEmail(
  accessToken: string,
  payload: GmailEmailPayload,
): Promise<{ id: string; threadId?: string }> {
  const cleanRecipients = payload.to.map((r) => r.trim()).filter(Boolean);
  if (cleanRecipients.length === 0) {
    throw new Error('Add at least one recipient email address.');
  }
  const mime = [
    `To: ${cleanRecipients.join(', ')}`,
    `Subject: ${encodeMimeHeader(payload.subject)}`,
    'MIME-Version: 1.0',
    'Content-Type: text/html; charset="UTF-8"',
    '',
    payload.htmlBody,
  ].join('\r\n');

  const raw = toBase64Url(mime);
  const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ raw }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    if (res.status === 401 || res.status === 403) {
      throw new Error('Gmail session expired or missing permission. Click "Reconnect Gmail" and try again.');
    }
    throw new Error(`Gmail send failed (${res.status}): ${errText.slice(0, 180)}`);
  }

  return (await res.json()) as { id: string; threadId?: string };
}

export async function fetchRecentGmailMessages(
  accessToken: string,
  query = 'RCK OR "Rwanda Cloud Kitchens"',
  maxResults = 10,
): Promise<GmailMessageSummary[]> {
  const url = new URL('https://gmail.googleapis.com/gmail/v1/users/me/messages');
  url.searchParams.set('maxResults', String(maxResults));
  if (query.trim()) {
    url.searchParams.set('q', query.trim());
  }

  const listRes = await fetch(url.toString(), {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!listRes.ok) {
    if (listRes.status === 401 || listRes.status === 403) {
      throw new Error('Gmail session expired. Click "Reconnect Gmail" to refresh access.');
    }
    throw new Error(`Could not load Gmail messages (${listRes.status}).`);
  }
  const listData = (await listRes.json()) as { messages?: { id: string; threadId: string }[] };
  const ids = listData.messages ?? [];
  if (ids.length === 0) return [];

  const details = await Promise.all(
    ids.slice(0, maxResults).map(async (m) => {
      const detailUrl = new URL(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${m.id}`);
      detailUrl.searchParams.set('format', 'metadata');
      detailUrl.searchParams.append('metadataHeaders', 'Subject');
      detailUrl.searchParams.append('metadataHeaders', 'From');
      detailUrl.searchParams.append('metadataHeaders', 'To');
      detailUrl.searchParams.append('metadataHeaders', 'Date');
      const r = await fetch(detailUrl.toString(), {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!r.ok) return null;
      const d = (await r.json()) as {
        id: string;
        threadId: string;
        snippet?: string;
        payload?: { headers?: { name: string; value: string }[] };
      };
      const hdrs = new Map((d.payload?.headers ?? []).map((h) => [h.name.toLowerCase(), h.value]));
      return {
        id: d.id,
        threadId: d.threadId,
        subject: hdrs.get('subject') ?? '(No subject)',
        from: hdrs.get('from') ?? '',
        to: hdrs.get('to') ?? '',
        date: hdrs.get('date') ?? '',
        snippet: d.snippet ?? '',
      } as GmailMessageSummary;
    }),
  );

  return details.filter((x): x is GmailMessageSummary => Boolean(x));
}

export interface OrderEmailInput {
  orderNumber: string;
  employeeName: string;
  employeePhone?: string;
  locationName: string;
  expectedDate: string;
  shiftStartTime: string;
  targetArrivalTime: string;
  totalAmountRwf: number;
  prepMinutesTotal?: number;
  totalRequiredMinutes?: number;
  isTightWindow?: boolean;
  depositPlan?: string;
  items?: { name: string; quantity: number; lineTotalRwf?: number }[];
  orderStatus?: string;
  paymentStatus?: string;
}

export function buildOrderReminderEmail(
  order: OrderEmailInput,
  recipientEmail: string,
): GmailEmailPayload {
  const planLabel =
    order.depositPlan === 'main_floor_cabinets'
      ? 'Main Floor Cafeteria Cabinets'
      : 'Direct Handover';
  const itemRows = (order.items ?? [])
    .map(
      (i) =>
        `<tr><td style="padding:6px 0;border-bottom:1px solid #e7e5e4;color:#1c1917;font-size:13px;">${escapeHtml(String(i.quantity))}× ${escapeHtml(i.name)}</td><td style="padding:6px 0;border-bottom:1px solid #e7e5e4;text-align:right;color:#44403c;font-size:13px;">${i.lineTotalRwf != null ? `RWF ${Math.round(i.lineTotalRwf).toLocaleString('en-US')}` : ''}</td></tr>`,
    )
    .join('');

  const tightBanner = order.isTightWindow
    ? `<div style="margin:12px 0;padding:10px 12px;border-radius:8px;background:#fef2f2;border:1px solid #fecaca;color:#991b1b;font-size:12px;"><strong>Tight Delivery Window:</strong> Accepted on urgent schedule. If shift starts before direct handover, your meal will be placed in the <strong>Main Floor Cafeteria Cabinets</strong>.</div>`
    : '';

  const htmlBody = `
  <div style="font-family:Inter,Arial,sans-serif;max-width:520px;margin:0 auto;padding:20px;background:#f5f5f4;">
    <div style="background:#ffffff;border:1px solid #d6d3d1;border-radius:14px;overflow:hidden;">
      <div style="background:${order.isTightWindow ? '#991b1b' : '#064e3b'};color:#ffffff;padding:16px 20px;">
        <div style="font-size:11px;letter-spacing:0.12em;text-transform:uppercase;opacity:0.85;">Rwanda Cloud Kitchens · Order Card Reminder</div>
        <div style="font-size:20px;font-weight:700;margin-top:4px;">${escapeHtml(order.orderNumber)}</div>
      </div>
      <div style="padding:18px 20px;">
        <p style="margin:0 0 12px;font-size:14px;color:#292524;">Hello ${escapeHtml(order.employeeName)}, here is your scheduled workplace meal order card:</p>
        ${tightBanner}
        <table style="width:100%;border-collapse:collapse;margin-bottom:14px;font-size:13px;color:#44403c;">
          <tr><td style="padding:4px 0;"><strong>Site:</strong></td><td style="text-align:right;">${escapeHtml(order.locationName)}</td></tr>
          <tr><td style="padding:4px 0;"><strong>Scheduled Date:</strong></td><td style="text-align:right;">${escapeHtml(order.expectedDate)}</td></tr>
          <tr><td style="padding:4px 0;"><strong>Shift Start:</strong></td><td style="text-align:right;">${escapeHtml(order.shiftStartTime || 'Scheduled Shift')}</td></tr>
          <tr><td style="padding:4px 0;"><strong>Target Arrival:</strong></td><td style="text-align:right;font-weight:700;color:#065f46;">${escapeHtml(order.targetArrivalTime || '30 min pre-shift')}</td></tr>
          <tr><td style="padding:4px 0;"><strong>Handover Plan:</strong></td><td style="text-align:right;">${escapeHtml(planLabel)}</td></tr>
          <tr><td style="padding:4px 0;"><strong>Status:</strong></td><td style="text-align:right;">${escapeHtml(order.orderStatus || 'Scheduled')} (${escapeHtml(order.paymentStatus || 'Pending')})</td></tr>
        </table>
        ${itemRows ? `<div style="font-size:11px;text-transform:uppercase;letter-spacing:0.08em;color:#78716c;margin-bottom:4px;">Items</div><table style="width:100%;border-collapse:collapse;margin-bottom:12px;">${itemRows}</table>` : ''}
        <div style="display:flex;justify-content:space-between;padding-top:10px;border-top:2px solid #e7e5e4;font-size:15px;font-weight:700;color:#1c1917;">
          <span>Total Amount: RWF ${Math.round(order.totalAmountRwf).toLocaleString('en-US')}</span>
        </div>
        <p style="margin:14px 0 0;font-size:12px;color:#57534e;">Required prep + team fulfillment window: <strong>${order.prepMinutesTotal ?? 30} min prep + 50 min team SLA = ${order.totalRequiredMinutes ?? 80} min</strong>.</p>
      </div>
    </div>
  </div>`;

  return {
    to: [recipientEmail],
    subject: `[RCK Reminder] Order ${order.orderNumber} — ${order.expectedDate} (${order.locationName})`,
    htmlBody,
    textPreview: `Order Card Reminder for ${order.employeeName}: ${order.orderNumber} at ${order.locationName} on ${order.expectedDate}, shift ${order.shiftStartTime}, target arrival ${order.targetArrivalTime}, total RWF ${Math.round(order.totalAmountRwf).toLocaleString('en-US')}.`,
  };
}

export function buildTeamOrderAlertEmail(
  order: OrderEmailInput,
  recipients: string[],
): GmailEmailPayload {
  const urgency = order.isTightWindow ? 'RED TIGHT WINDOW' : '50-MIN TEAM COUNTDOWN';
  const itemLines = (order.items ?? [])
    .map((i) => `<li>${escapeHtml(String(i.quantity))}× ${escapeHtml(i.name)}</li>`)
    .join('');

  const htmlBody = `
  <div style="font-family:Inter,Arial,sans-serif;max-width:540px;margin:0 auto;padding:20px;background:#f5f5f4;">
    <div style="background:#ffffff;border:2px solid ${order.isTightWindow ? '#dc2626' : '#059669'};border-radius:14px;overflow:hidden;">
      <div style="background:${order.isTightWindow ? '#b91c1c' : '#064e3b'};color:#ffffff;padding:16px 20px;">
        <div style="font-size:11px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;">RCK Team Alert · ${urgency}</div>
        <div style="font-size:20px;font-weight:700;margin-top:4px;">${escapeHtml(order.orderNumber)} — ${escapeHtml(order.locationName)}</div>
      </div>
      <div style="padding:18px 20px;font-size:13px;color:#292524;">
        <p style="margin:0 0 12px;">Action required: verify payment, confirm kitchen prep, dispatch, and deliver within the <strong>50-minute team countdown</strong>.</p>
        <table style="width:100%;border-collapse:collapse;margin-bottom:12px;">
          <tr><td style="padding:4px 0;"><strong>Employee:</strong></td><td style="text-align:right;">${escapeHtml(order.employeeName)} ${order.employeePhone ? `(${escapeHtml(order.employeePhone)})` : ''}</td></tr>
          <tr><td style="padding:4px 0;"><strong>Site:</strong></td><td style="text-align:right;">${escapeHtml(order.locationName)}</td></tr>
          <tr><td style="padding:4px 0;"><strong>Date & Shift:</strong></td><td style="text-align:right;">${escapeHtml(order.expectedDate)} · ${escapeHtml(order.shiftStartTime || 'Shift')}</td></tr>
          <tr><td style="padding:4px 0;"><strong>Target Arrival:</strong></td><td style="text-align:right;font-weight:700;">${escapeHtml(order.targetArrivalTime || '30 min pre-shift')}</td></tr>
          <tr><td style="padding:4px 0;"><strong>Lead Time Math:</strong></td><td style="text-align:right;">${order.prepMinutesTotal ?? 30}m prep + 50m SLA = ${order.totalRequiredMinutes ?? 80}m</td></tr>
          <tr><td style="padding:4px 0;"><strong>Deposit Plan:</strong></td><td style="text-align:right;">${order.depositPlan === 'main_floor_cabinets' ? 'Main Floor Cafeteria Cabinets' : 'Direct Handover'}</td></tr>
          <tr><td style="padding:4px 0;"><strong>Total Value:</strong></td><td style="text-align:right;font-weight:700;">RWF ${Math.round(order.totalAmountRwf).toLocaleString('en-US')}</td></tr>
        </table>
        ${itemLines ? `<div style="margin:8px 0 12px;"><strong>Items:</strong><ul style="margin:4px 0 0;padding-left:18px;">${itemLines}</ul></div>` : ''}
        ${order.isTightWindow ? `<div style="padding:10px 12px;border-radius:8px;background:#fef2f2;border:1px solid #fecaca;color:#991b1b;font-size:12px;"><strong>RED WARNING:</strong> Prep + 50 min exceeds 30 min pre-shift window. Prioritize immediately or route to <strong>Main Floor Cafeteria Cabinets</strong> and record position or photo proof.</div>` : ''}
      </div>
    </div>
  </div>`;

  return {
    to: recipients,
    subject: `[RCK ${order.isTightWindow ? 'RED ALERT' : 'TEAM ALERT'}] ${order.orderNumber} · ${order.locationName} (${order.expectedDate})`,
    htmlBody,
    textPreview: `${urgency}: Order ${order.orderNumber} for ${order.employeeName} at ${order.locationName} (${order.expectedDate}, shift ${order.shiftStartTime}). Lead time: ${order.prepMinutesTotal ?? 30}m prep + 50m team SLA. Value: RWF ${Math.round(order.totalAmountRwf).toLocaleString('en-US')}.`,
  };
}

export function buildTeamCustomMessageEmail(params: {
  recipients: string[];
  subject: string;
  body: string;
  senderEmail?: string;
}): GmailEmailPayload {
  const safeBody = escapeHtml(params.body).replace(/\n/g, '<br/>');
  const htmlBody = `
  <div style="font-family:Inter,Arial,sans-serif;max-width:540px;margin:0 auto;padding:20px;background:#f5f5f4;">
    <div style="background:#ffffff;border:1px solid #d6d3d1;border-radius:14px;overflow:hidden;">
      <div style="background:#1c1917;color:#ffffff;padding:14px 20px;">
        <div style="font-size:11px;letter-spacing:0.12em;text-transform:uppercase;opacity:0.8;">Rwanda Cloud Kitchens · Team Dispatch</div>
        <div style="font-size:17px;font-weight:700;margin-top:4px;">${escapeHtml(params.subject)}</div>
      </div>
      <div style="padding:18px 20px;font-size:14px;line-height:1.55;color:#292524;">
        ${safeBody}
        ${params.senderEmail ? `<p style="margin:18px 0 0;padding-top:10px;border-top:1px solid #e7e5e4;font-size:12px;color:#78716c;">Sent by ${escapeHtml(params.senderEmail)}</p>` : ''}
      </div>
    </div>
  </div>`;

  return {
    to: params.recipients,
    subject: `[RCK Team] ${params.subject}`,
    htmlBody,
    textPreview: params.body,
  };
}
