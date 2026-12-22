export const WHATSAPP_PICKER_EVENT = 'nexus:open-whatsapp-picker';

export function formatWhatsAppDigits(phone) {
  let digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 10) digits = `91${digits}`;
  return digits;
}

export function buildWhatsAppUrl(phone, message = '') {
  const digits = formatWhatsAppDigits(phone);
  if (!digits) return '';
  const query = message ? `?text=${encodeURIComponent(message)}` : '';
  return `https://wa.me/${digits}${query}`;
}

export function renderTemplateContent(templateText = '', context = {}) {
  const { name = '', phone = '', agent = '', amount = '', fields = {} } = context;
  const resolvedName = name || fields?.Name || fields?.name || fields?.['Customer Name'] || 'Customer';
  const resolvedPhone = phone || fields?.Phone || fields?.phone || fields?.Mobile || '';
  const resolvedAmount =
    amount !== undefined && amount !== null && amount !== ''
      ? String(amount)
      : '';

  return String(templateText)
    .replace(/\{\{\s*name\s*\}\}/gi, resolvedName)
    .replace(/\{\{\s*customer_?name\s*\}\}/gi, resolvedName)
    .replace(/\{\{\s*phone\s*\}\}/gi, resolvedPhone)
    .replace(/\{\{\s*agent\s*\}\}/gi, agent || '')
    .replace(/\{\{\s*amount\s*\}\}/gi, resolvedAmount);
}

export function openWhatsAppWithTemplate(payload = {}) {
  if (!payload.phone) {
    alert('No phone number available for WhatsApp.');
    return;
  }
  window.dispatchEvent(new CustomEvent(WHATSAPP_PICKER_EVENT, { detail: payload }));
}
