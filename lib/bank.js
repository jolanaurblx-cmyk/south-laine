// Banking: Robux payment notices sent as Discord DMs from the Laine SIS bot.
// Notices always say they come from Laine ISD (not Roblox) and whether real Robux was sent.

export const CATEGORIES = ['Paycheck', 'Bonus', 'Event Prize', 'Reimbursement', 'Other'];
export const KINDS = ['Group payout', 'Roleplay'];

const robux = n => `R$ ${Number(n).toLocaleString('en-US')}`;
const day = iso => new Date(iso || Date.now()).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'America/Chicago' });
const FOOT = '\n-# Laine ISD Banking · This is a notice from the Laine SIS, not a receipt from Roblox. Questions? Open a ticket in the Laine ISD Discord.';
const kindLine = k => (k === 'Group payout'
  ? '**Type:** Group payout. The Robux is sent to you through the South Laine MS Roblox group. You can see it in your Roblox transactions.'
  : '**Type:** Roleplay pay. This payment is part of the South Laine roleplay. No real Robux is sent.');

export function paymentNotice(p, who) {
  return `## Laine ISD · Payment Notice\nHi ${p.recipient_name}, a payment has been recorded for you.\n\n**Amount:** ${robux(p.amount)}\n**For:** ${p.category}${p.memo ? ` · ${p.memo}` : ''}\n${kindLine(p.kind)}\n**Recorded by:** ${who} · ${day(p.created_at)}` + FOOT;
}

export function voidNotice(p, who) {
  return `## Laine ISD · Payment Voided\nHi ${p.recipient_name}, the payment below was voided by ${who}. It no longer counts on your statement.\n\n**Amount:** ${robux(p.amount)}\n**For:** ${p.category}${p.memo ? ` · ${p.memo}` : ''} (recorded ${day(p.created_at)})\n**Type:** ${p.kind === 'Group payout' ? 'Group payout' : 'Roleplay pay (no real Robux)'}` + FOOT;
}

export function statement(name, rows) {
  const live = rows.filter(r => r.status !== 'Voided');
  const sum = k => live.filter(r => !k || r.kind === k).reduce((a, r) => a + r.amount, 0);
  return `## Laine ISD · Payment Statement\nHi ${name}, here is your payment history as of ${day()}.\n\n**Total:** ${robux(sum())} · Group payouts ${robux(sum('Group payout'))} · Roleplay pay ${robux(sum('Roleplay'))}\n\n` +
    (rows.length ? '```\nDate          Amount        Type       For\n' + rows.map(r => `${day(r.created_at).padEnd(13)} ${robux(r.amount).padStart(10)}   ${(r.kind === 'Group payout' ? 'Payout' : 'Roleplay').padEnd(9)}  ${r.category}${r.memo ? ' · ' + r.memo : ''}${r.status === 'Voided' ? ' (voided)' : ''}`).join('\n') + '\n```' : 'No payments yet.') + FOOT;
}
