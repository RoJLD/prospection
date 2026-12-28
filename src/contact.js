import { isHoliday, paris } from './dates.js';

// The rules a call is checked against, in one place, each with its source and the day it was read. A reading, not legal advice.
export const LAW = {
  read: '2026-12-28',
  consent: { from: '2026-08-11', source: 'loi n° 2025-594 du 30 juin 2025; https://cnil.fr/fr/prospection-commerciale-par-telephone-hors-automate-dappel-quelles-sont-les-regles' },
  hours: { slots: [[10, 13], [14, 20]], days: [1, 2, 3, 4, 5], source: 'the same page of the CNIL' },
  // Taken over from an older program, whose source was décret n° 2022-1313. Not read again since: to be confirmed by a lawyer.
  monthly: { calls: 4, source: 'décret n° 2022-1313 du 13 octobre 2022, unchecked since' },
};

export function lineType(phone) {
  const n = String(phone ?? '').replace(/[\s.()-]/g, '').replace(/^(\+33|0033)0?/, '0');
  return /^0[67]\d{8}$/.test(n) ? 'mobile' : /^0[1-59]\d{8}$/.test(n) ? 'landline' : 'unknown';
}

/**
 * May this number be called now? Refused unless every rule is met. It calls no one.
 * A person, a mobile or a number of unknown kind is treated as a consumer: the strict side of a grey area.
 */
export function checkCall({ phone, person, consent = false, callsIn30Days }, now = Date.now()) {
  const line = lineType(phone), regime = person === false && line === 'landline' ? 'business' : 'consumer', { date, hour, weekday } = paris(now), reasons = [], warnings = [];
  const open = LAW.hours.days.includes(weekday) && !isHoliday(date) && LAW.hours.slots.some(([a, b]) => hour >= a && hour < b);
  if (line === 'unknown') reasons.push('unknown_number');
  if (regime === 'business') { if (!open) warnings.push('outside_courtesy_hours'); warnings.push('say_who_calls_and_offer_refusal'); }
  else {
    if (!open) reasons.push('outside_legal_hours');
    if (date >= LAW.consent.from && consent !== true) reasons.push('consent_required');
    if (!Number.isInteger(callsIn30Days) || callsIn30Days < 0) reasons.push('call_history_unknown');
    else if (callsIn30Days >= LAW.monthly.calls) reasons.push('too_many_calls');
  }
  return { allowed: !reasons.length, regime, reasons, warnings };
}
