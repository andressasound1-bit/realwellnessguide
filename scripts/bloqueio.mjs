// Editorial lock: no articles about the private life of real people (age, partner, money, death...).
const PERSONAL_QUERY = /\b(how old (is|was|are)|net worth|husband|wife|boyfriend|girlfriend|dating|divorced?|engaged to|cause of death|died|passed away|obituary)\b/i;
const PERSONAL_TEXT = /\b(was born (on|in) (january|february|march|april|may|june|july|august|september|october|november|december|\d{4})|net worth|making (her|him|them) \d{2}|(she|he) is \d{2} years old)/i;
const PERSONAL_NAME = /\b[Hh]ow [Oo]ld ([Ii]s|[Ww]as) (?!Too\b|The\b|Your\b|Old\b|It\b)[A-Z][a-z]+/;
export const personalQuery = q => PERSONAL_QUERY.test(String(q || ''));
export const personalText = a => { const t = [a.title, a.seoTitle, a.description, a.body, ...(a.takeaways || []), ...(a.faq || []).flatMap(x => [x.q, x.a])].join('\n'); return (t.match(PERSONAL_TEXT) || t.match(PERSONAL_NAME) || [])[0] || ''; };
