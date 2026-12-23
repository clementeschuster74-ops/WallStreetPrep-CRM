/* Stands in for Codex in the preview. It looks the answer up in the invented records with plain rules, so every
   answer is worked out, not written ahead. In the app the server's Ask takes its place and sends the same parts. */
const PreviewAsk = (() => {
  const R = Rules, day = () => Kit.today(), say = Kit.day;
  const filters = (text, type) => {
    const t = ' ' + R.fold(text) + ' ', where = {}, has = w => t.includes(' ' + w + ' ');
    for (const f of R.T[type].fields) if (f.kind === 'list') { const hit = R.schema.lists[f.list].filter(w => has(R.fold(w)) && !['yes', 'no', 'other', 'optional', 'required', 'not stated', 'not asked'].includes(R.fold(w)) || Object.entries(R.schema.also[f.list] || {}).some(([k, v]) => v === w && R.fold(k).length > 1 && !['y', 'n', 'true', 'false', 'us'].includes(k) && has(R.fold(k)))); if (hit.length) where[f.name] = hit }
    if (type === 'program') {
      if (/\b(in|for|only|just|the) us\b|\bus (programs?|only|banks?)\b|\bamerican?\b/i.test(text) && !where.Region) where.Region = ['US'];
      if (/\b(open|opened|apply|due|clos(?:e|es|ing)|deadlines?)\b/i.test(text) && !/not open|closed|open(?:ed)? (?:this|since|last)/i.test(text)) where.Status = ['Opened'];
      if (/not open(ed)? yet|still to open|opening soon|open next/i.test(text)) where.Status = ['Expected', 'Estimated'];
      if (/\bclosed\b/i.test(text)) where.Status = ['Closed'];
      const n = text.match(/next (\d+|two|three|four) (day|week)s?/i), num = { two: 2, three: 3, four: 4 };
      if (/clos|due|deadline|end/i.test(text)) { if (n) where.Deadline = [`next ${(num[n[1].toLowerCase()] || +n[1]) * (/week/i.test(n[2]) ? 7 : 1)} days`]; else if (/this week|next 7|next week|soon/i.test(text)) where.Deadline = [/next week/i.test(text) ? 'next 14 days' : 'next 7 days']; else if (/this month|january|month/i.test(text)) where.Deadline = ['next 30 days'] }
      if (/(no|without|missing|lack\w*) (?:a )?deadline/i.test(text)) where.Deadline = [''];
      if (/sponsor|visa/i.test(text)) where['Visa sponsorship'] = /not|don.t|no visa/i.test(text) ? ['No'] : ['Yes'];
    }
    if (type === 'question' && /no answer|without an answer|unanswered|missing an answer/i.test(text)) where['Good answer'] = [''];
    return where;
  };
  const kindOf = (t, was) => /\b(questions?|asked in|quiz|practice)\b/i.test(t) ? 'question' : /\b(material|guides?|templates?|videos?|worksheets?|read)\b/i.test(t) ? 'material' : /\b(clubs?|societ(?:y|ies)|student funds?)\b/i.test(t) ? 'club' : /\b(universit(?:y|ies)|schools?|colleges?|campus)\b/i.test(t) ? 'school' : /\b(programs?|internships?|deadlines?|clos(?:e|es|ing)|open|opened|due|roles?|apply|visa|sponsor\w*|rolling)\b/i.test(t) ? 'program' : /\b(firms?|banks?|boutiques?)\b/i.test(t) ? 'firm' : was || '';
  const words = { program: 'programs', firm: 'firms', club: 'clubs', school: 'universities', question: 'questions', material: 'pieces of material' };
  return async function ask({ thread, text, about }, onPart, signal, { D, id, now, wait }) {
    let th = D.ask.threads.find(t => t.id === thread); if (!th) { th = { id: id(), title: text.length > 60 ? text.slice(0, 57).replace(/\s\S*$/, '') : text, at: now(), messages: [] }; D.ask.threads.unshift(th) }
    th.at = now(); th.messages.push({ who: 'you', at: now(), text }); D.ask.threads = [th, ...D.ask.threads.filter(t => t !== th)];
    const reply = { who: 'ask', at: now(), text: '' }, stop = () => signal?.aborted; th.messages.push(reply);
    const give = async p => { if (stop()) throw new DOMException('Stopped', 'AbortError'); for (const [k, v] of Object.entries(p)) if (k === 'text') { for (const w of v.match(/\S+\s*|\n/g) || []) { if (stop()) throw new DOMException('Stopped', 'AbortError'); reply.text += w; onPart({ text: w }); await wait(14) } } else { if (k === 'step') (reply.steps ||= []).push(v); else reply[k] = v; onPart({ [k]: v }) } };
    try {
      onPart({ thread: { id: th.id, title: th.title } });
      const all = D.records, mem = D.ask.memory, remember = text.match(/^(?:please )?remember (?:that )?(.+)/i);
      if (remember) { const m = { id: id(), text: remember[1].replace(/[.]$/, '').replace(/^./, c => c.toUpperCase()), at: now() }; mem.push(m); await give({ remembered: m }); await give({ text: 'I will keep that in mind in every conversation. You can change or remove it under Memory.' }); return }
      const last = [...th.messages].reverse().find(m => m.who === 'ask' && m !== reply && m.view)?.view, follow = last && (/^(?:and|only|just|which of (?:those|these|them)|what about|of (?:those|these)|now|same)\b/i.test(text) || !kindOf(text));
      const named = R.search ? all.filter(r => ['firm', 'school', 'club'].includes(r.type) && (' ' + R.fold(text) + ' ').includes(' ' + R.shortName(R.titleOf(r)) + ' ')).sort((a, b) => R.titleOf(b).length - R.titleOf(a).length) : [], one = named[0] || (about && all.find(r => r.id === about));
      await give({ step: `Looked through ${Kit.plural(all.length, 'saved record')}` }); await wait(350);
      if (/\b(what|anything|which).*(changed|new|dropped|happened|opened)\b.*|since (?:yesterday|monday|friday|last)/i.test(text) && !follow && !/not open/i.test(text)) {
        const since = Kit.plus(day(), /yesterday|today/i.test(text) ? -1 : /month/i.test(text) ? -30 : -7), a = D.activity.filter(x => !x.undone && Kit.dayOf(x.at) >= since), opened = a.filter(x => !x.field && all.find(r => r.id === x.record)?.type === 'program'), closed = a.filter(x => x.field === 'Status' && x.value === 'Closed');
        await give({ step: `Read ${Kit.plural(a.length, 'change')} since ${say(since)}` });
        await give({ text: `${Kit.plural(opened.length, 'program')} opened since ${say(since)}${closed.length ? ` and ${closed.length} closed` : ''}. ${a.filter(x => x.by === 'watcher').length} of the ${a.length} changes saved on their own.` });
        if (opened.length) await give({ records: opened.map(x => x.record) });
        return await give({ next: ['Which of those are rolling?', 'What closes in the next 14 days?'] });
      }
      const cmp = named.filter(r => r.type === 'firm'); if (cmp.length > 1 && /compare|versus|\bvs\b|difference|\bor\b/i.test(text)) {
        const sum = r => { const p = all.filter(x => x.type === 'program' && x.values.Firm === R.titleOf(r)), o = p.filter(x => x.values.Status === 'Opened'), next = o.map(x => x.values.Deadline).filter(Boolean).sort()[0]; return `${R.titleOf(r)} is ${/^[aeiou]/i.test(r.values['Firm type']) ? 'an' : 'a'} ${r.values['Firm type'].toLowerCase()} in ${r.values.HQ} with ${Kit.plural(o.length, 'open program')}${next ? `, the first closing ${say(next)}` : ''}. Visa sponsorship: ${r.values['Visa sponsorship stated'] || 'not stated'}.` };
        await give({ text: cmp.slice(0, 2).map(sum).join('\n') }); await give({ records: all.filter(x => x.type === 'program' && x.values.Status === 'Opened' && cmp.slice(0, 2).some(r => R.titleOf(r) === x.values.Firm)).map(r => r.id) }); return await give({ next: cmp.slice(0, 2).map(r => `What has ${R.titleOf(r)} asked in interviews?`) });
      }
      if (/\b(?:thin|missing|gaps?|need(?:s|ed)?|lack)\b/i.test(text) && /prep|question|material/i.test(text)) {
        const open = [...new Set(all.filter(r => r.type === 'program' && r.values.Status === 'Opened').map(r => r.values.Firm))], bare = open.filter(f => !all.some(r => r.type === 'question' && r.values.Firm === f)); await give({ text: `${bare.length} of the ${open.length} firms with an open program have no interview question yet.` });
        await give({ records: bare.map(f => all.find(r => r.type === 'firm' && r.values.Firm === f)?.id).filter(Boolean) }); return;
      }
      let type = follow ? last.type : kindOf(text, one ? one.type === 'firm' ? 'program' : one.type : ''), where = { ...(follow ? last.where : {}), ...(type ? filters(text, type) : {}) }, used = [];
      if (follow && last.type === 'program' && /rolling/i.test(text)) where['Review type'] = ['Rolling'];
      if (!type) {
        const hits = R.search(text.replace(/\b(what|is|the|a|about|show|me|find|tell|do|we|have|on|any)\b/gi, ' '), all, 8);
        if (hits.length) { await give({ text: `Here is what is saved under those words.` }); return await give({ records: hits.map(r => r.id) }) }
        await give({ text: 'I found nothing saved about that. In this preview, Ask only knows programs, firms, universities, clubs, questions and material.' }); return await give({ next: ['What closes in the next 14 days?', 'What changed this week?', 'Show LBO questions'] });
      }
      if (one && !follow) { if (one.type === 'firm' && R.fieldOf(type, 'Firm') && type !== 'firm') where.Firm = [R.titleOf(one)]; else if (one.type === 'school' && R.fieldOf(type, 'School') && type !== 'school') where.School = [R.titleOf(one)] }
      if (type === 'program' && !where.Region && !where.Firm) { const m = mem.find(m => /\b(US|UK)\b/.test(m.text)); if (m) { where.Region = [m.text.match(/\b(US|UK)\b/)[1]]; used.push(m.id) } }
      if (type === 'program' && !where.Cycle) { const m = mem.find(m => R.schema.lists.Cycle.some(c => m.text.includes(c))); if (m) { where.Cycle = [R.schema.lists.Cycle.find(c => m.text.includes(c))]; used.push(m.id) } }
      const sort = type === 'program' ? 'Deadline' : '', list = Query.run(all, { type, where, sort }), n = list.length, by = Object.entries(where).filter(([k]) => k !== 'Region' || !used.length);
      const how = /^how many|count/i.test(text) ? `${n}.` : '', firstDue = type === 'program' && list.find(r => r.values.Deadline >= day());
      const parts = []; const noun = n === 1 ? R.T[type].one === 'material' ? 'piece of material' : R.T[type].one : words[type];
      parts.push(n ? `${how ? how + ' ' : ''}${how ? 'That is' : 'I found'} ${n} ${noun}${where.Firm ? ` at ${where.Firm[0]}` : ''}${where.Topic ? ` on ${where.Topic.join(' and ')}` : ''}${where.Region ? ` in the ${where.Region[0]}` : ''}${where.Deadline?.[0] ? ` closing in the ${where.Deadline[0]}` : where.Deadline ? ' with no deadline saved' : ''}.` : `Nothing saved fits that${where.Firm ? ` at ${where.Firm[0]}` : ''}.`);
      if (firstDue && where.Status?.[0] === 'Opened' && n > 1) parts.push(`The first to close is ${firstDue.values.Firm}, ${Kit.away(firstDue.values.Deadline)}.`);
      if (type === 'question' && n) { const no = list.filter(r => !r.values['Good answer']).length; if (no) parts.push(`${no} still ${no === 1 ? 'needs' : 'need'} an answer.`) }
      await give({ text: parts.join(' ') }); if (used.length) await give({ used }); if (n) await give({ records: list.map(r => r.id) }); await give({ view: { type, where, sort } });
      await give({ next: type === 'program' ? [where.Region?.[0] === 'UK' ? 'What about the US?' : 'What about the UK?', 'Which of those are rolling?', ...(where.Firm ? [`What has ${where.Firm[0]} asked in interviews?`] : [])] : type === 'question' ? ['Only the hard ones', 'Which questions have no answer?'] : ['What changed this week?'] });
    } catch (e) { if (e.name !== 'AbortError') throw e; reply.stopped = true; onPart({ stopped: true }) }
  };
})();
