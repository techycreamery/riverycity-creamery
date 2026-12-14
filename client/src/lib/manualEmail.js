// Shared BCC drafts and copied text must never contain one person's signed link.
export function manualEmail(body = '') {
  return body.trimEnd() + '\n\nUnsubscribe by email: mailto:hello@steelbarrelcreamery.com?subject=Unsubscribe';
}

export function emailShortcut(address) {
  return 'mailto:' + encodeURIComponent(address) + '?body=' + encodeURIComponent(manualEmail());
}
