// Tidies the capitalization of names people type: "heather mckee" -> "Heather McKee".
// Each word (and each part of a hyphenated or apostrophe name) starts with a
// capital. A last name starting with "Mc" also gets its third letter capitalized.
// Names typed all in lower case or ALL CAPS are re-cased; a name typed with
// deliberate mixed case (DeShawn, LaToya, McDonald) keeps its inner capitals.

function capitalizePart(part, { mc }) {
  if (!part) return part;
  let out = part.charAt(0).toUpperCase() + part.slice(1);
  if (mc && /^mc[a-z]/i.test(out)) out = `Mc${out.charAt(2).toUpperCase()}${out.slice(3)}`;
  return out;
}

function formatName(value, { lastName = false } = {}) {
  const text = String(value ?? '').trim().replace(/\s+/g, ' ');
  if (!text) return text;
  const hasLetters = /[a-z]/i.test(text);
  const oneCase = hasLetters && (text === text.toLowerCase() || text === text.toUpperCase());
  const base = oneCase ? text.toLowerCase() : text;
  // Split on spaces, hyphens and apostrophes, keeping the separators.
  return base
    .split(/([\s\-'’])/)
    .map((part, index, parts) => {
      if (/^[\s\-'’]$/.test(part)) return part;
      // "O'Brien" -> capital after the apostrophe; "Ma'am"-style short tails stay as typed.
      const afterApostrophe = index > 0 && /['’]/.test(parts[index - 1]);
      if (afterApostrophe && part.length < 2) return part;
      return capitalizePart(part, { mc: lastName });
    })
    .join('');
}

// Splits "heather mckee" into first and last, then formats both.
function formatFullName(value) {
  const words = String(value ?? '').trim().split(/\s+/).filter(Boolean);
  if (words.length < 2) return formatName(words.join(' '));
  return `${formatName(words.slice(0, -1).join(' '))} ${formatName(words[words.length - 1], { lastName: true })}`;
}

module.exports = { formatName, formatFullName };
