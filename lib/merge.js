// Moves everything that belongs to one portal account onto another, then deletes the old account.
// Used when a Roblox-only account (id "rbx:<Roblox ID>") and a Discord account turn out to be the same person.

import { get, list, update, remove, insert, setting, setSetting } from './db.js';

const quiet = p => p.catch(() => {}); // a table that isn't set up yet (e.g. banking.sql not run) is skipped

export async function moveUser(fromId, toId) {
  if (!fromId || !toId || fromId === toId) return;
  const from = await get('users', { id: fromId });

  // Records that store the portal account ID
  for (const st of await list('students', { where: { discord_id: fromId } })) await update('students', { id: st.id }, { discord_id: toId });
  await quiet(update('enroll_apps', { discord_id: fromId }, { discord_id: toId }));
  await quiet(update('job_apps', { discord_id: fromId }, { discord_id: toId }));
  await quiet(update('payments', { recipient_id: fromId }, { recipient_id: toId }));
  await quiet(update('appointments', { organizer_id: fromId }, { organizer_id: toId }));
  await quiet((async () => {
    for (const p of await list('appointment_people', { where: { person: `u:${fromId}` } })) {
      const id = `${String(p.id).split('|')[0]}|u:${toId}`;
      if (!(await get('appointment_people', { id }))) await insert('appointment_people', { ...p, id, person: `u:${toId}` });
      await remove('appointment_people', { id: p.id });
    }
  })());

  // Certifications
  const certs = await setting('staff_certs', {});
  if (certs[fromId]) { certs[toId] = [...new Set([...(certs[toId] || []), ...certs[fromId]])]; delete certs[fromId]; await setSetting('staff_certs', certs); }

  // Course teacher and substitute lists
  for (const key of ['course_teachers', 'course_subs']) {
    const map = await setting(key, {});
    let changed = false;
    for (const c of Object.keys(map)) if (map[c] === fromId) { map[c] = toId; changed = true; }
    if (changed) await setSetting(key, map);
  }

  // Keep profile details the new account doesn't have yet
  const to = await get('users', { id: toId });
  if (from && to) {
    const keep = {};
    for (const k of ['bio', 'display_name', 'roblox_id']) if (!to[k] && from[k]) keep[k] = from[k];
    if (Object.keys(keep).length) await update('users', { id: toId }, keep);
  }
  if (from) await remove('users', { id: fromId });
}
