import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Avatar } from './StaffPhoto';

const when = (value) => {
  if (!value) return '';
  const date = new Date(value);
  const today = new Date();
  const sameDay = date.toDateString() === today.toDateString();
  return sameDay
    ? date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
    : date.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
};

// Shows "@Name" in bold when it names a mentioned team member.
function MessageText({ text, mentions, team, groups }) {
  const names = [
    ...team.filter((person) => (mentions || []).includes(person._id)).map((person) => `@${person.name}`),
    ...groups.filter((group) => (mentions || []).includes(`group:${group._id}`)).map((group) => `@${group.name}`)
  ];
  if (!names.length) return <span>{text}</span>;
  const pattern = new RegExp(`(${names.map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'g');
  return (
    <span>
      {text.split(pattern).map((part, index) => (names.includes(part) ? <strong key={index} className="team-mention">{part}</strong> : <React.Fragment key={index}>{part}</React.Fragment>))}
    </span>
  );
}

// Finds "!command" words (at the start or after a space) and splits the text into
// the plain message before them and each command with the words after it.
// "Called her !payment !task follow up Friday @Blake" ->
//   lead "Called her", [payment ""], [task "follow up Friday @Blake"]
export function parseCommands(text, commands) {
  const pattern = /(^|\s)!([a-z-]+)/gi;
  const found = [];
  let match;
  while ((match = pattern.exec(text))) {
    const word = match[2].toLowerCase();
    const command = commands.find((entry) => entry.id === word || (entry.aliases || []).includes(word));
    found.push({ command, word, start: match.index + match[1].length, end: pattern.lastIndex });
  }
  if (!found.length) return null;
  return {
    lead: text.slice(0, found[0].start).trim(),
    steps: found.map((entry, index) => ({ ...entry, rest: text.slice(entry.end, found[index + 1]?.start ?? text.length).trim() }))
  };
}

// A conversation: messages plus a box to write one, with @mention suggestions.
// Used for team chat, direct messages, and discussion on an order or customer.
// On an order or customer, "!" brings up shortcuts: !task, !message, !payment and so on.
// `taskContext` ({ orderId, orderRef, customerEmail, label }) turns on !task;
// `commands` adds more: { id, label, hint, aliases, run(rest, word) } where run
// returns { draft } to open a ready-written message, { post } to add a line to
// the discussion, or { note } to show a confirmation.
function TeamThread({ request, thread, team, groups = [], me, placeholder = 'Write a message. Type @ to tag someone.', compact = false, onSent, taskContext = null, commands: extraCommands = [], onCompose, onTaskCreated }) {
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState('');
  const [mentions, setMentions] = useState([]);
  const [suggest, setSuggest] = useState(null);
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState('');
  const listRef = useRef(null);
  const boxRef = useRef(null);

  const load = useCallback(async () => {
    if (!thread) return;
    try {
      const payload = await request(`/team/messages?thread=${encodeURIComponent(thread)}`);
      setMessages(payload.messages || []);
      await request('/team/read', { method: 'POST', body: { thread } });
    } catch (loadError) {
      setError(loadError.message);
    }
  }, [request, thread]);

  useEffect(() => {
    setMessages([]);
    setText('');
    setMentions([]);
    load();
    const timer = setInterval(load, 8000);
    return () => clearInterval(timer);
  }, [load]);

  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [messages.length]);

  // Who an @mention in the text refers to (a person's id or "group:<id>").
  const mentionedIn = (value) =>
    mentions.filter((id) => {
      const named = id.startsWith('group:') ? groups.find((group) => `group:${group._id}` === id) : team.find((entry) => entry._id === id);
      return named && value.includes(`@${named.name}`);
    });
  const nameOf = (id) => (id.startsWith('group:') ? groups.find((group) => `group:${group._id}` === id)?.name : team.find((entry) => entry._id === id)?.name) || '';

  const commands = [
    ...(taskContext
      ? [
          {
            id: 'task',
            aliases: ['todo', 'remind'],
            hint: `Make a task for this ${taskContext.orderId ? 'order' : 'customer'}. Add @name to assign it.`,
            run: async (rest) => {
              const tagged = mentionedIn(rest);
              const assigneeId = tagged[0] || '';
              let title = rest;
              tagged.forEach((id) => {
                title = title.replace(`@${nameOf(id)}`, '');
              });
              title = title.replace(/\s+/g, ' ').trim() || `Follow up${taskContext.label ? ` with ${taskContext.label}` : ''}`;
              if (taskContext.orderRef && !title.includes(taskContext.orderRef)) title = `Order #${taskContext.orderRef}: ${title}`;
              const { task } = await request('/tasks', {
                method: 'POST',
                body: { title, assigneeId, orderId: taskContext.orderId || '', orderRef: taskContext.orderRef || '', customerEmail: taskContext.customerEmail || '' }
              });
              onTaskCreated?.(task);
              return { post: `Created a task: ${task.title}${assigneeId ? ` (assigned to ${nameOf(assigneeId)})` : ''}` };
            }
          }
        ]
      : []),
    ...extraCommands
  ];

  // Looks for "@partial" (people) or "!partial" (shortcuts) right before the cursor.
  const updateSuggest = (value, caret) => {
    const before = value.slice(0, caret);
    const bang = commands.length ? /(^|\s)!([a-z-]{0,20})$/i.exec(before) : null;
    if (bang) {
      const query = bang[2].toLowerCase();
      const options = commands
        .filter((command) => !query || command.id.startsWith(query) || (command.aliases || []).some((alias) => alias.startsWith(query)))
        .map((command) => ({ id: command.id, name: `!${command.id}`, hint: command.hint }));
      return setSuggest(options.length ? { start: before.length - bang[2].length - 1, options, index: 0, kind: 'command' } : null);
    }
    const match = /(^|\s)@([\w .'-]{0,30})$/.exec(before);
    if (!match) return setSuggest(null);
    const query = match[2].toLowerCase().trimStart();
    // Tag people, or a whole group (not in direct messages, which are private).
    const people = team.filter((person) => person._id !== me).map((person) => ({ id: person._id, name: person.name, hint: person.role }));
    const tagGroups = thread.startsWith('dm:') ? [] : groups.filter((group) => !thread.startsWith('group:') || thread === `group:${group._id}`).map((group) => ({ id: `group:${group._id}`, name: group.name, hint: `group · ${group.memberIds.length}` }));
    const options = [...people, ...tagGroups].filter((option) => option.name.toLowerCase().startsWith(query)).slice(0, 8);
    setSuggest(options.length ? { start: before.length - match[2].length - 1, options, index: 0 } : null);
  };

  const pick = (person) => {
    const box = boxRef.current;
    if (suggest.kind === 'command') {
      const caret = box ? box.selectionStart : text.length;
      setText(`${text.slice(0, suggest.start)}!${person.id} ${text.slice(caret)}`);
      setSuggest(null);
      requestAnimationFrame(() => {
        const position = suggest.start + person.id.length + 2;
        box?.focus();
        box?.setSelectionRange(position, position);
      });
      return;
    }
    const caret = box ? box.selectionStart : text.length;
    const next = `${text.slice(0, suggest.start)}@${person.name} ${text.slice(caret)}`;
    setText(next);
    setMentions((current) => [...new Set([...current, person.id])]);
    setSuggest(null);
    requestAnimationFrame(() => {
      const position = suggest.start + person.name.length + 2;
      box?.focus();
      box?.setSelectionRange(position, position);
    });
  };

  const post = async (value, tags) => {
    const { message } = await request('/team/messages', { method: 'POST', body: { thread, text: value, mentions: tags } });
    setMessages((current) => [...current, message]);
    onSent?.(message);
  };

  // Runs each !shortcut in order. Messages to the customer that come out of them
  // (a payment link and a note, say) are combined into one ready-to-send draft.
  const runCommands = async (parsed) => {
    const unknown = parsed.steps.find((step) => !step.command);
    if (unknown) throw new Error(`There's no !${unknown.word} shortcut here. Type ! to see the ones you can use.`);
    if (parsed.lead) await post(parsed.lead, mentionedIn(parsed.lead));
    const drafts = [];
    const notes = [];
    for (const step of parsed.steps) {
      const result = (await step.command.run(step.rest, step.word)) || {};
      if (result.post) await post(result.post, []);
      if (result.draft) drafts.push(result.draft);
      if (result.note) notes.push(result.note);
    }
    if (drafts.length && onCompose) {
      const [first, ...others] = drafts;
      const special = drafts.find((draft) => draft.kind && draft.kind !== 'message');
      onCompose(
        others.length
          ? { ...first, kind: special?.kind || first.kind, link: special?.link || first.link, title: 'Message customer', body: drafts.map((draft) => draft.body).filter(Boolean).join('\n\n') }
          : first
      );
    }
    setDone(notes.join(' '));
  };

  const send = async (event) => {
    event?.preventDefault();
    if (!text.trim() || sending) return;
    setSending(true);
    setError('');
    setDone('');
    try {
      const parsed = commands.length ? parseCommands(text, commands) : null;
      if (parsed) await runCommands(parsed);
      else await post(text, mentionedIn(text));
      setText('');
      setMentions([]);
    } catch (sendError) {
      setError(sendError.message);
    }
    setSending(false);
  };

  const onKeyDown = (event) => {
    if (suggest) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const step = event.key === 'ArrowDown' ? 1 : -1;
        setSuggest((current) => ({ ...current, index: (current.index + step + current.options.length) % current.options.length }));
        return;
      }
      if (event.key === 'Enter' || event.key === 'Tab') {
        event.preventDefault();
        pick(suggest.options[suggest.index]);
        return;
      }
      if (event.key === 'Escape') {
        setSuggest(null);
        return;
      }
    }
    if (event.key === 'Enter' && !event.shiftKey) send(event);
  };

  return (
    <div className={`team-thread${compact ? ' is-compact' : ''}`}>
      <div className="team-messages" ref={listRef}>
        {!messages.length ? <p className="admin-muted">No messages yet.</p> : null}
        {messages.map((message) => (
          <div key={message._id} className={`team-message${message.authorId === me ? ' is-mine' : ''}`}>
            <Avatar className="team-message-avatar" name={message.authorName} photoUrl={team.find((person) => person._id === message.authorId)?.photoUrl} size={30} />
            <div className="team-message-meta">
              <strong>{message.authorId === me ? 'You' : message.authorName}</strong>
              <span>{when(message.createdAt)}</span>
            </div>
            <div className="team-message-text">
              <MessageText text={message.text} mentions={message.mentions} team={team} groups={groups} />
            </div>
          </div>
        ))}
      </div>
      <form className="team-composer" onSubmit={send}>
        {suggest ? (
          <div className="team-suggest" role="listbox">
            {suggest.options.map((person, index) => (
              <button
                key={person.id}
                type="button"
                role="option"
                aria-selected={index === suggest.index}
                className={index === suggest.index ? 'is-active' : ''}
                onMouseDown={(event) => {
                  event.preventDefault();
                  pick(person);
                }}
              >
                <strong>{person.name}</strong> <span>{person.hint}</span>
              </button>
            ))}
          </div>
        ) : null}
        <textarea
          ref={boxRef}
          rows={compact ? 2 : 3}
          value={text}
          placeholder={placeholder}
          onChange={(event) => {
            setText(event.target.value);
            updateSuggest(event.target.value, event.target.selectionStart);
          }}
          onKeyDown={onKeyDown}
          onBlur={() => setTimeout(() => setSuggest(null), 150)}
          aria-label="Message"
        />
        <button type="submit" className="admin-button admin-button-primary" disabled={!text.trim() || sending}>
          Send
        </button>
      </form>
      {commands.length ? (
        <p className="team-command-hint">
          Type <strong>!</strong> for shortcuts: {commands.map((command) => `!${command.id}`).join(', ')}
        </p>
      ) : null}
      {done ? <p className="admin-success">{done}</p> : null}
      {error ? <p className="account-error">{error}</p> : null}
    </div>
  );
}

export default TeamThread;
