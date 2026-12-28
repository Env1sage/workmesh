import type { PersonRef } from './api.js';

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Splits text at each "@Name", so mentions can be found and shown. The longest matching name wins. */
export function splitMentions(body: string, people: PersonRef[]): { text: string; mention: boolean }[] {
  if (!people.length) return [{ text: body, mention: false }];
  const names = people.map((p) => p.name).sort((a, b) => b.length - a.length).map(escape).join('|');
  const pattern = new RegExp(`((?<![\\p{L}\\p{N}._-])@(?:${names})(?![\\p{L}\\p{N}]))`, 'giu');
  return body.split(pattern).map((text, i) => ({ text, mention: i % 2 === 1 })).filter((part) => part.text);
}

export function mentionedIds(body: string, people: PersonRef[]) {
  const names = new Set(splitMentions(body, people).filter((p) => p.mention).map((p) => p.text.slice(1).toLowerCase()));
  return people.filter((p) => names.has(p.name.toLowerCase())).map((p) => p.id);
}
