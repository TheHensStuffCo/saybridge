'use strict';

const fs = require('node:fs');
const path = require('node:path');

const WORD_LIST_PATH = path.join(__dirname, '..', '..', 'data', 'english-words.txt');
let realWordSet = null;

const STOPWORDS = new Set([
  'a', 'an', 'the',
  'i', 'me', 'my', 'mine', 'myself',
  'you', 'your', 'yours', 'yourself', 'yourselves',
  'he', 'him', 'his', 'himself', 'she', 'her', 'hers', 'herself',
  'it', 'its', 'itself', 'we', 'us', 'our', 'ours', 'ourselves',
  'they', 'them', 'their', 'theirs', 'themselves',
  'am', 'is', 'are', 'be', 'been', 'being',
  'do', 'does', 'have', 'has', 'had', 'having',
  'would', 'shall', 'may', 'might',
  'of', 'at', 'for', 'by', 'about', 'into', 'onto',
  'between', 'during', 'against', 'among', 'within',
  'and', 'so', 'then', 'as',
  'these', 'those', 'while',
  'whom', 'whose', 'which',
  'please', 'just', 'very', 'really', 'quite', 'also', 'too',
  'some', 'any', 'either', 'someone', 'somebody', 'anyone', 'everyone'
]);

// These are normally small words, but the person's direction or timing must never be lost or swapped.
const DIRECTION_TIME_WORDS = new Set([
  'on', 'off', 'up', 'down', 'in', 'out',
  'before', 'after', 'over', 'under',
  'with', 'from', 'to'
]);

const RESTRICTED_ADDED_DIRECTIONS = new Set([
  'on', 'off', 'up', 'down', 'before', 'after', 'over', 'under'
]);

const QUESTION_WORDS = new Set(['what', 'where', 'when', 'who', 'why', 'how']);
const REQUIRED_GROUP_A = new Set(['all', 'both', 'each', 'every', 'or', 'if', 'because']);
const KEEP_ONLY_GROUP_B = new Set([
  'here', 'there', 'this', 'that', 'but', 'above', 'below', 'through', 'around'
]);
const REQUIRED_AUX_WORDS = new Set([
  'did', 'was', 'were', 'will', 'can', 'could', 'should', 'must'
]);
const EXACT_ONLY_WORDS = new Set([
  ...QUESTION_WORDS,
  ...REQUIRED_GROUP_A,
  ...KEEP_ONLY_GROUP_B
]);

// Only these helpers (plus small words and people words) may sit between a negative and its word.
const NEGATIVE_GAP_HELPERS = Object.freeze([
  'want', 'need', 'like', 'go', 'have', 'take', 'get', 'feel',
  'going', 'taking', 'getting', 'having', 'feeling', 'wanted', 'needed', 'liked',
  'went', 'gone', 'took', 'taken', 'got', 'gotten', 'has', 'had', 'felt'
]);
const SMALL_NEGATIVE_GAP_WORDS = new Set([
  ...STOPWORDS,
  ...DIRECTION_TIME_WORDS,
  ...QUESTION_WORDS,
  ...REQUIRED_GROUP_A,
  ...KEEP_ONLY_GROUP_B,
  ...REQUIRED_AUX_WORDS
]);

const NEGATIVE_WORDS = new Set([
  'no', 'not', 'never', 'without', 'none', 'nothing', 'nobody', 'nowhere',
  'neither', 'nor', 'nope', 'nay'
]);

// "not breathe" means "I can't breathe", never "I do not want to breathe".
const BODY_FUNCTION_WORDS = new Set(['breathe', 'breathing', 'swallow', 'swallowing']);
const ABILITY_WORDS = new Set(['can', 'cannot', 'could', 'able', 'unable']);
const WISH_WORDS = new Set(['want', 'wants', 'wanted', 'like', 'likes', 'need', 'needs']);

const NO_DIRECT_FOLLOW_WORDS = new Set(['i', 'you', 'he', 'she', 'we', 'they', 'it', 'please']);
const DAY_NAMES = new Set([
  'sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'
]);

const PEOPLE_GROUPS = Object.freeze({
  i: 'first', me: 'first', my: 'first', mine: 'first', myself: 'first',
  you: 'second', your: 'second', yours: 'second', yourself: 'second', yourselves: 'second',
  he: 'he', him: 'he', his: 'he', himself: 'he',
  she: 'she', her: 'she', hers: 'she', herself: 'she',
  we: 'we', us: 'we', our: 'we', ours: 'we', ourselves: 'we',
  they: 'they', them: 'they', their: 'they', theirs: 'they', themselves: 'they'
});

const ALLOWED_EXTRA_PEOPLE = new Set(['first', 'second']);

// The one fixed helper-word list for added words. Inflected regular forms are matched by wordMatches.
const HELPER_WORDS = Object.freeze([
  'want', 'need', 'like', 'get', 'give', 'go', 'take', 'have',
  'feel', 'turn', 'bring', 'help', 'tell', 'know', 'thanks', 'thank',
  'make', 'made', 'has', 'had', 'got', 'gotten', 'went', 'gone', 'took', 'taken',
  'gave', 'given', 'felt', 'brought', 'told', 'knew', 'known'
]);

const CONTRACTIONS = Object.freeze({
  "don't": 'do not',
  "doesn't": 'does not',
  "didn't": 'did not',
  "can't": 'can not',
  'cannot': 'can not',
  "couldn't": 'could not',
  "shouldn't": 'should not',
  "wouldn't": 'would not',
  "won't": 'will not',
  "isn't": 'is not',
  "aren't": 'are not',
  "wasn't": 'was not',
  "weren't": 'were not',
  "haven't": 'have not',
  "hasn't": 'has not',
  "hadn't": 'had not',
  "mustn't": 'must not',
  "needn't": 'need not',
  "mightn't": 'might not',
  "shan't": 'shall not',
  "ain't": 'is not',
  "let's": 'let us',
  "i'm": 'i am',
  "i've": 'i have',
  "i'll": 'i will',
  "i'd": 'i would',
  "you're": 'you are',
  "you've": 'you have',
  "you'll": 'you will',
  "you'd": 'you would',
  "we're": 'we are',
  "we've": 'we have',
  "we'll": 'we will',
  "we'd": 'we would',
  "they're": 'they are',
  "they've": 'they have',
  "they'll": 'they will',
  "they'd": 'they would',
  "he's": 'he is',
  "she's": 'she is',
  "it's": 'it is',
  "that's": 'that is',
  "there's": 'there is',
  "what's": 'what is',
  "who's": 'who is',
  "where's": 'where is',
  "how's": 'how is',
  "could've": 'could have',
  "should've": 'should have',
  "would've": 'would have',
  "must've": 'must have',
  'dont': 'do not',
  'doesnt': 'does not',
  'didnt': 'did not',
  'cant': 'can not',
  'isnt': 'is not',
  'arent': 'are not',
  'wasnt': 'was not',
  'werent': 'were not',
  'couldnt': 'could not',
  'wouldnt': 'would not',
  'shouldnt': 'should not',
  'havent': 'have not',
  'hasnt': 'has not',
  'hadnt': 'had not',
  'mustnt': 'must not',
  'wont': 'will not',
  'im': 'i am',
  'ive': 'i have',
  'id': 'i would',
  'youre': 'you are',
  'youve': 'you have',
  'youll': 'you will',
  'youd': 'you would',
  'weve': 'we have',
  'theyre': 'they are',
  'theyve': 'they have',
  'theyll': 'they will',
  'theyd': 'they would',
  'hes': 'he is',
  'shes': 'she is',
  'thats': 'that is'
  // "ill" and "well" are deliberately left alone: they are real words.
});

const SMALL_NUMBERS = Object.freeze({
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7,
  eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13,
  fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70,
  eighty: 80, ninety: 90
});

const ORDINAL_NUMBERS = Object.freeze({
  first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7,
  eighth: 8, ninth: 9, tenth: 10, eleventh: 11, twelfth: 12, thirteenth: 13,
  fourteenth: 14, fifteenth: 15, sixteenth: 16, seventeenth: 17, eighteenth: 18,
  nineteenth: 19, twentieth: 20, thirtieth: 30, fortieth: 40, fiftieth: 50,
  sixtieth: 60, seventieth: 70, eightieth: 80, ninetieth: 90, hundredth: 100,
  thousandth: 1000
});

const EXTRA_NUMBERS = Object.freeze({
  dozen: 12,
  half: 0.5,
  once: 1,
  twice: 2,
  thrice: 3
});

const NUMBER_SCALE_WORDS = new Set(['hundred', 'thousand', 'million']);

// The two past forms of common irregular verbs may stand for each other, never for the present.
const IRREGULAR_PAST_PAIRS = Object.freeze([
  ['took', 'taken'], ['ate', 'eaten'], ['went', 'gone'], ['saw', 'seen'],
  ['gave', 'given'], ['wrote', 'written'], ['spoke', 'spoken'], ['broke', 'broken'],
  ['chose', 'chosen'], ['drove', 'driven'], ['rode', 'ridden'], ['flew', 'flown'],
  ['grew', 'grown'], ['knew', 'known'], ['threw', 'thrown'], ['drew', 'drawn'],
  ['fell', 'fallen'], ['forgot', 'forgotten'], ['froze', 'frozen'], ['woke', 'woken'],
  ['stole', 'stolen'], ['hid', 'hidden'], ['bit', 'bitten'], ['began', 'begun'],
  ['drank', 'drunk'], ['sang', 'sung'], ['swam', 'swum'], ['rang', 'rung'],
  ['shrank', 'shrunk'], ['sank', 'sunk'], ['wore', 'worn'], ['tore', 'torn'],
  ['bore', 'borne'], ['blew', 'blown'], ['did', 'done'], ['lay', 'lain']
]);
const IRREGULAR_PAST_MAP = new Map();
const IRREGULAR_PAST_FORMS = new Set();
for (const [first, second] of IRREGULAR_PAST_PAIRS) {
  if (!IRREGULAR_PAST_MAP.has(first)) IRREGULAR_PAST_MAP.set(first, new Set());
  if (!IRREGULAR_PAST_MAP.has(second)) IRREGULAR_PAST_MAP.set(second, new Set());
  IRREGULAR_PAST_MAP.get(first).add(second);
  IRREGULAR_PAST_MAP.get(second).add(first);
  IRREGULAR_PAST_FORMS.add(first);
  IRREGULAR_PAST_FORMS.add(second);
}

function getRealWords() {
  if (!realWordSet) {
    const content = fs.readFileSync(WORD_LIST_PATH, 'utf8');
    realWordSet = new Set(
      content
        .split(/\r?\n/)
        .map((word) => word.trim().toLowerCase())
        .filter(Boolean)
    );
  }
  return realWordSet;
}

function isRealWord(word) {
  return getRealWords().has(String(word).toLowerCase());
}

function normalizeText(text) {
  return String(text)
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/(\d),(\d)/g, '$1$2');
}

function tokenize(text) {
  const matches = normalizeText(text).match(/\d+(?:\.\d+)?|[\p{L}]+(?:'[\p{L}]+)*/gu);
  return matches ? matches.map((token) => token.toLowerCase()) : [];
}

function expandTokens(tokens) {
  const expanded = [];
  for (const token of tokens) {
    const mapped = CONTRACTIONS[token];
    if (mapped) {
      expanded.push(...mapped.split(' '));
    } else if (token.endsWith("n't") && token.length > 3) {
      expanded.push(token.slice(0, -3), 'not');
    } else {
      expanded.push(token);
    }
  }
  return expanded;
}

function negativeCount(text) {
  const tokens = expandTokens(tokenize(text));
  return tokens.reduce((count, token) => count + (NEGATIVE_WORDS.has(token) ? 1 : 0), 0);
}

function isNumberToken(token) {
  return (
    /^\d+(?:\.\d+)?$/.test(token) ||
    Object.prototype.hasOwnProperty.call(SMALL_NUMBERS, token) ||
    Object.prototype.hasOwnProperty.call(ORDINAL_NUMBERS, token) ||
    Object.prototype.hasOwnProperty.call(EXTRA_NUMBERS, token) ||
    NUMBER_SCALE_WORDS.has(token)
  );
}

function canonicalNumber(value) {
  const rounded = Math.round(Number(value) * 1000) / 1000;
  return String(rounded);
}

function parseNumberPhrase(tokens, start) {
  const first = tokens[start];
  if (first === undefined) return null;
  if (/^\d+(?:\.\d+)?$/.test(first)) {
    return { value: Number(first), end: start + 1 };
  }

  let i = start;
  let total = 0;
  let current = null;
  let consumed = false;
  let lastScale = false;

  while (i < tokens.length) {
    const token = tokens[i];

    if (/^\d+(?:\.\d+)?$/.test(token)) {
      if (!consumed) return { value: Number(token), end: i + 1 };
      break;
    }

    if (Object.prototype.hasOwnProperty.call(SMALL_NUMBERS, token)) {
      const small = SMALL_NUMBERS[token];
      if (!consumed) {
        current = small;
        consumed = true;
        i += 1;
      } else if (lastScale || current === null) {
        current = (current === null ? 0 : current) + small;
        lastScale = false;
        i += 1;
      } else {
        break;
      }

      // Only a tens word plus a unit word joins into one number: twenty one = 21.
      if (small >= 20 && small % 10 === 0) {
        const next = tokens[i];
        if (
          next !== undefined &&
          Object.prototype.hasOwnProperty.call(SMALL_NUMBERS, next) &&
          SMALL_NUMBERS[next] < 10
        ) {
          current += SMALL_NUMBERS[next];
          i += 1;
        }
      }
      lastScale = false;
      continue;
    }

    if (token === 'hundred' || token === 'thousand' || token === 'million') {
      const scale = token === 'hundred' ? 100 : token === 'thousand' ? 1000 : 1000000;
      if (scale === 100) {
        if (!consumed) {
          current = 100;
          consumed = true;
        } else if (current !== null) {
          current *= 100;
        } else {
          current = 100;
        }
      } else if (!consumed) {
        total += scale;
        consumed = true;
      } else {
        const base = current === null ? 1 : current;
        total += base * scale;
        current = null;
      }
      lastScale = true;
      consumed = true;
      i += 1;
      continue;
    }

    if (Object.prototype.hasOwnProperty.call(ORDINAL_NUMBERS, token)) {
      if (!consumed) return { value: ORDINAL_NUMBERS[token], end: i + 1 };
      break;
    }

    if (Object.prototype.hasOwnProperty.call(EXTRA_NUMBERS, token)) {
      if (!consumed) return { value: EXTRA_NUMBERS[token], end: i + 1 };
      break;
    }

    break;
  }

  if (!consumed) return null;
  return { value: total + (current === null ? 0 : current), end: i };
}

function extractNumberPhrases(tokens) {
  const phrases = [];
  for (let i = 0; i < tokens.length; ) {
    if (isNumberToken(tokens[i])) {
      const parsed = parseNumberPhrase(tokens, i);
      if (parsed && parsed.end > i) {
        phrases.push({
          start: i,
          end: parsed.end,
          value: canonicalNumber(parsed.value)
        });
        i = parsed.end;
        continue;
      }
    }
    i += 1;
  }
  return phrases;
}

function numbersIn(text) {
  const tokens = expandTokens(tokenize(text));
  return extractNumberPhrases(tokens).map((phrase) => phrase.value);
}

function followingMainWord(tokens, startIndex, sourceMainWords) {
  for (let i = startIndex; i < tokens.length; i += 1) {
    const token = tokens[i];
    for (const required of sourceMainWords) {
      if (wordMatches(required, token)) return required;
    }
  }
  return null;
}

function numberSignatures(text, sourceMainWords) {
  const tokens = expandTokens(tokenize(text));
  return extractNumberPhrases(tokens).map((phrase) => ({
    value: phrase.value,
    following: followingMainWord(tokens, phrase.end, sourceMainWords)
  }));
}

function mainWords(text) {
  const tokens = expandTokens(tokenize(text));
  const words = [];
  for (const token of tokens) {
    if (STOPWORDS.has(token)) continue;
    if (NEGATIVE_WORDS.has(token)) continue;
    if (isNumberToken(token)) continue;
    if (Object.prototype.hasOwnProperty.call(PEOPLE_GROUPS, token)) continue;
    if (!/^\p{L}+$/u.test(token) || token.length < 2) continue;
    if (!words.includes(token)) words.push(token);
  }
  return words;
}

function negativeAnchors(text, sourceMainWords) {
  const tokens = expandTokens(tokenize(text));
  const anchors = [];

  function findSourceWord(start, step) {
    for (let i = start; i >= 0 && i < tokens.length; i += step) {
      for (const required of sourceMainWords) {
        if (wordMatches(required, tokens[i])) return required;
      }
    }
    return null;
  }

  for (let i = 0; i < tokens.length; i += 1) {
    if (!NEGATIVE_WORDS.has(tokens[i])) continue;
    const after = findSourceWord(i + 1, 1);
    const anchor = after || findSourceWord(i - 1, -1);
    anchors.push(anchor || '');
  }
  return anchors;
}

function peopleSequence(text) {
  const tokens = expandTokens(tokenize(text));
  const sequence = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (
      token === 'you' &&
      i > 0 &&
      (tokens[i - 1] === 'thank' || tokens[i - 1] === 'thanks')
    ) {
      continue;
    }
    const group = PEOPLE_GROUPS[token];
    if (group) sequence.push(group);
  }
  return sequence;
}

function peopleValid(requiredPeople, candidatePeople) {
  let requiredIndex = 0;
  for (const group of candidatePeople) {
    if (requiredIndex < requiredPeople.length && group === requiredPeople[requiredIndex]) {
      requiredIndex += 1;
    } else if (!ALLOWED_EXTRA_PEOPLE.has(group)) {
      return false;
    }
  }
  return requiredIndex === requiredPeople.length;
}

function directionSequence(text) {
  return expandTokens(tokenize(text)).filter((token) => DIRECTION_TIME_WORDS.has(token));
}

function isSubsequence(required, candidate) {
  let index = 0;
  for (const item of candidate) {
    if (index < required.length && item === required[index]) index += 1;
  }
  return index === required.length;
}

function isCVC(word) {
  return word.length >= 3 && /[^aeiou][aeiou][^aeiouwxy]$/.test(word);
}

// Direct forms only: -s, -es, -ed, -ing, a dropped final e, or a doubled final consonant.
function directForms(word) {
  const forms = new Set([word]);
  const add = (value) => {
    if (value && value.length >= 2) forms.add(value);
  };

  add(word + 's');
  if (/(s|x|z|ch|sh)$/.test(word)) add(word + 'es');
  if (/[^aeiou]y$/.test(word)) add(word.slice(0, -1) + 'ies');

  if (word.endsWith('e')) {
    add(word + 'd');
  } else {
    add(word + 'ed');
    if (isCVC(word)) add(word + word.slice(-1) + 'ed');
    if (/[^aeiou]y$/.test(word)) add(word.slice(0, -1) + 'ied');
  }

  if (word.endsWith('e') && !word.endsWith('ee')) {
    add(word.slice(0, -1) + 'ing');
  } else {
    add(word + 'ing');
    if (isCVC(word)) add(word + word.slice(-1) + 'ing');
  }

  return forms;
}

function editDistanceAtMostOne(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i += 1;
      j += 1;
      continue;
    }
    edits += 1;
    if (edits > 1) return false;
    if (a.length > b.length) i += 1;
    else if (b.length > a.length) j += 1;
    else {
      i += 1;
      j += 1;
    }
  }
  if (i < a.length || j < b.length) edits += 1;
  return edits <= 1;
}

function wordMatches(required, candidate) {
  if (required === candidate) return true;
  if (IRREGULAR_PAST_MAP.has(required) && IRREGULAR_PAST_MAP.get(required).has(candidate)) return true;
  if (directForms(required).has(candidate)) return true;
  if (directForms(candidate).has(required)) return true;

  if (required.length < 5) return false;
  if (isRealWord(required)) return false;

  for (const form of directForms(candidate)) {
    if (form.length < 5) continue;
    if (!isRealWord(form)) continue;
    if (editDistanceAtMostOne(required, form)) return true;
  }
  return false;
}

function countWord(tokens, word) {
  return tokens.filter((token) => token === word).length;
}

function countCandidateForms(tokens, requiredWords, required) {
  return tokens.filter((token) => wordMatches(required, token)).length;
}

function exactSourceWordCounts(sourceTokens, sourceMainWords) {
  return sourceMainWords.map((word) => ({
    word,
    exact: countWord(sourceTokens, word),
    forms: countCandidateForms(sourceTokens, sourceMainWords, word)
  }));
}

function collectReason(reasons, code, message) {
  if (!reasons.some((item) => item.code === code)) reasons.push({ code, message });
}

function negativeGapAllowed(token, sourceMainWords) {
  if (SMALL_NEGATIVE_GAP_WORDS.has(token)) return true;
  if (Object.prototype.hasOwnProperty.call(PEOPLE_GROUPS, token)) return true;
  if (NEGATIVE_WORDS.has(token)) return true;
  if (NEGATIVE_GAP_HELPERS.some((helper) => wordMatches(helper, token))) return true;
  return sourceMainWords.some((required) => wordMatches(required, token));
}

function commaAwareTokens(text) {
  const parts = text.match(/[A-Za-z]+(?:['\u2019][A-Za-z]+)?|,/g) || [];
  const tokens = [];
  for (const part of parts) {
    if (part === ',') {
      tokens.push(',');
      continue;
    }
    for (const expanded of expandTokens(tokenize(part))) tokens.push(expanded);
  }
  return tokens;
}

function isAllowedAddedOn(tokens, index) {
  const next = tokens[index + 1];
  if (!next) return false;
  if (DAY_NAMES.has(next)) return true;
  if (next.endsWith('s') && DAY_NAMES.has(next.slice(0, -1))) return true;
  if (next === 'weekend' || next === 'weekends') return true;
  return next === 'the' && tokens[index + 2] === 'weekend';
}

function hasBadNoFollow(candidateText, reasons) {
  const tokens = commaAwareTokens(candidateText);
  for (let i = 0; i < tokens.length - 1; i += 1) {
    if (tokens[i] === 'no' && NO_DIRECT_FOLLOW_WORDS.has(tokens[i + 1])) {
      collectReason(reasons, 'no_follow', 'no is followed directly by a person word or please');
      return;
    }
  }
}

function hasBadNegativeGap(rawText, candidateText, sourceMainWords, reasons) {
  const allowedThankYou = /^\s*no\s*,\s*thank\s+you\s*[.!?]?\s*$/i.test(rawText);
  if (allowedThankYou) return;
  const tokens = commaAwareTokens(candidateText);
  for (let i = 0; i < tokens.length; i += 1) {
    if (!NEGATIVE_WORDS.has(tokens[i])) continue;
    for (let j = i + 1; j < tokens.length; j += 1) {
      const token = tokens[j];
      if (token === ',') {
        collectReason(reasons, 'negative_gap', 'a comma splits a negative from its word');
        return;
      }
      if (NEGATIVE_WORDS.has(token)) break;
      if (sourceMainWords.some((required) => wordMatches(required, token))) break;
      if (!negativeGapAllowed(token, sourceMainWords)) {
        collectReason(reasons, 'negative_gap', 'a word comes between a negative and its word');
        return;
      }
    }
  }
}

function exactOnlyWordChanged(candidateTokens, sourceTokens, reasons) {
  for (const word of EXACT_ONLY_WORDS) {
    const sourceCount = countWord(sourceTokens, word);
    const required = sourceCount > 0;
    const count = countWord(candidateTokens, word);
    if (required && count === 0) {
      collectReason(reasons, 'required_word', 'a word the person entered was left out');
      return;
    }
    if (!required && count > 0) {
      collectReason(reasons, 'added_word', 'a word the person did not enter was added');
      return;
    }
    if (required && sourceCount === 1 && count > 1) {
      collectReason(reasons, 'added_word', 'a word the person entered once was repeated');
      return;
    }
  }
}

function requiredAuxChanged(candidateTokens, sourceTokens, reasons) {
  for (const word of REQUIRED_AUX_WORDS) {
    if (sourceTokens.includes(word) && !candidateTokens.includes(word)) {
      collectReason(reasons, 'required_auxiliary', 'a helping word the person entered was left out');
      return;
    }
  }
}

function hasPlainStructure(text) {
  if (typeof text !== 'string') return false;
  const value = text.trim();
  if (!value || value.length > 240) return false;
  if (/[\r\n\t]/.test(value)) return false;
  if (/["`<>{}[\]*#|~=_\\]/.test(value)) return false;
  if (/^['\u2018\u2019]/.test(value)) return false;
  if (!/^[\p{Lu}\p{N}]/u.test(value)) return false;
  if (!/[.!?]$/.test(value)) return false;
  if (/[.!?]{2,}$/.test(value)) return false;
  if (!/^[\p{L}\p{N} ,.!?'\u2019-]+$/u.test(value)) return false;
  if (!/\p{L}/u.test(value)) return false;

  const inner = value.slice(0, -1).replace(/(\d)\.(?=\d)/g, '$1');
  if (/[.!?]/.test(inner)) return false;
  return true;
}

function wordCount(text) {
  const trimmed = String(text).trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

function comparisonKey(text) {
  return expandTokens(tokenize(text)).join(' ');
}

function addedMainWords(text, sourceMainWords) {
  const tokens = expandTokens(tokenize(text));
  const added = [];
  for (const token of tokens) {
    if (!/^\p{L}+$/u.test(token)) continue;
    if (STOPWORDS.has(token)) continue;
    if (NEGATIVE_WORDS.has(token)) continue;
    if (isNumberToken(token)) continue;
    if (DIRECTION_TIME_WORDS.has(token)) continue;
    if (REQUIRED_AUX_WORDS.has(token)) continue;
    if (EXACT_ONLY_WORDS.has(token)) continue;
    if (Object.prototype.hasOwnProperty.call(PEOPLE_GROUPS, token)) continue;
    if (sourceMainWords.some((required) => wordMatches(required, token))) continue;
    if (HELPER_WORDS.some((helper) => wordMatches(helper, token))) continue;
    if (!added.includes(token)) added.push(token);
  }
  return added;
}

function losesBodyTrouble(candidateTokens, sourceTokens) {
  return (
    sourceTokens.some((token) => NEGATIVE_WORDS.has(token)) &&
    sourceTokens.some((token) => BODY_FUNCTION_WORDS.has(token)) &&
    !sourceTokens.some((token) => WISH_WORDS.has(token)) &&
    (candidateTokens.some((token) => WISH_WORDS.has(token)) ||
      !candidateTokens.some((token) => ABILITY_WORDS.has(token)))
  );
}

function validateCandidates(sourceText, rawCandidates) {
  const source = typeof sourceText === 'string' ? sourceText.trim() : '';
  const requiredWords = mainWords(source);
  const sourceTokens = expandTokens(tokenize(source));
  const sourceNegativeCount = negativeCount(source);
  const sourceAnchors = negativeAnchors(source, requiredWords);
  const sourcePeople = peopleSequence(source);
  const sourceDirections = directionSequence(source);
  const sourceNumbers = numberSignatures(source, requiredWords);
  const seen = new Set();
  const exactKey = comparisonKey(source);
  // Only a complete exact sentence can duplicate the "My exact words" choice.
  if (exactKey && hasPlainStructure(source)) seen.add(exactKey);

  const kept = [];
  const discarded = [];
  const details = [];

  for (const raw of Array.isArray(rawCandidates) ? rawCandidates : []) {
    if (typeof raw !== 'string') {
      const reasons = [{ code: 'not_plain', message: 'not a plain sentence' }];
      discarded.push({ raw, reasons });
      details.push({ raw, text: '', kept: false, reasons });
      continue;
    }

    const text = raw.trim().replace(/\s+/g, ' ');
    const reasons = [];

    if (!hasPlainStructure(text)) {
      reasons.push({ code: 'not_plain', message: 'not a plain sentence' });
    }
    const count = wordCount(text);
    if (count > 12) {
      reasons.push({ code: 'too_long', message: 'longer than 12 words' });
    } else if (count < 2 && hasPlainStructure(text)) {
      reasons.push({ code: 'not_plain', message: 'not a plain sentence' });
    }
    if (text.length > 65) {
      reasons.push({ code: 'too_long_to_show', message: 'too long to show' });
    }

    const candidateNegativeCount = negativeCount(text);
    if (candidateNegativeCount !== sourceNegativeCount) {
      reasons.push({ code: 'negative_changed', message: 'adds or loses a negative' });
    } else if (
      JSON.stringify(negativeAnchors(text, requiredWords)) !== JSON.stringify(sourceAnchors)
    ) {
      reasons.push({
        code: 'negative_scope',
        message: 'changes which word the negative applies to'
      });
    }

    if (losesBodyTrouble(expandTokens(tokenize(text)), sourceTokens)) {
      reasons.push({ code: 'added_wish', message: 'turns cannot into does not want to' });
    }

    const candidateNumbers = numberSignatures(text, requiredWords);
    if (JSON.stringify(candidateNumbers) !== JSON.stringify(sourceNumbers)) {
      reasons.push({
        code: 'number_changed',
        message: 'adds, loses, reorders, or changes a number or the word after it'
      });
    }

    const candidateTokens = expandTokens(tokenize(text));
    const missing = requiredWords.filter(
      (required) => !candidateTokens.some((candidate) => wordMatches(required, candidate))
    );
    if (missing.length > 0) {
      reasons.push({
        code: 'dropped_main_word',
        message: 'drops main word' + (missing.length > 1 ? 's' : '') + ': ' +
          missing.map((word) => '"' + word + '"').join(', '),
        words: missing
      });
    }

    const added = addedMainWords(text, requiredWords);
    if (added.length > 0) {
      reasons.push({
        code: 'added_main_word',
        message: 'adds main word' + (added.length > 1 ? 's' : '') + ': ' +
          added.map((word) => '"' + word + '"').join(', '),
        words: added
      });
    }

    const candidateDirections = directionSequence(text);
    if (!isSubsequence(sourceDirections, candidateDirections)) {
      reasons.push({
        code: 'direction_changed',
        message: 'changes or swaps a direction or time word'
      });
    }
    const directionTokens = commaAwareTokens(text);
    for (let i = 0; i < directionTokens.length; i += 1) {
      const word = directionTokens[i];
      if (!RESTRICTED_ADDED_DIRECTIONS.has(word)) continue;
      if (sourceTokens.includes(word)) continue;
      if (word === 'on' && isAllowedAddedOn(directionTokens, i)) continue;
      reasons.push({
        code: 'added_direction',
        message: 'adds a direction or time word the person did not enter'
      });
      break;
    }

    hasBadNegativeGap(raw, text, requiredWords, reasons);
    hasBadNoFollow(text, reasons);
    exactOnlyWordChanged(candidateTokens, sourceTokens, reasons);
    requiredAuxChanged(candidateTokens, sourceTokens, reasons);

    if (requiredWords.some((word) => REQUIRED_GROUP_A.has(word))) {
      const allCounts = exactSourceWordCounts(sourceTokens, requiredWords);
      for (const word of REQUIRED_GROUP_A) {
        if (!requiredWords.includes(word)) continue;
        const info = allCounts.find((item) => item.word === word);
        const candidateCount = countWord(candidateTokens, word);
        if (!info || (info.exact === info.forms && candidateCount !== info.exact)) {
          reasons.push({
            code: 'quantifier_changed',
            message: 'adds, loses, or changes an all, both, each, every, or, if, or because word'
          });
          break;
        }
      }
    }
    if (requiredWords.includes('all')) {
      const allCounts = exactSourceWordCounts(sourceTokens, requiredWords);
      const allOk = allCounts.every((item) => {
        const candidateCount = countCandidateForms(candidateTokens, requiredWords, item.word);
        return candidateCount > 0 && candidateCount <= item.forms;
      });
      if (!allOk) {
        reasons.push({
          code: 'all_changed_to_some',
          message: 'all or every became some without saying how many'
        });
      }
    }

    const candidatePeople = peopleSequence(text);
    if (!peopleValid(sourcePeople, candidatePeople)) {
      reasons.push({
        code: 'people_changed',
        message: 'changes the people or their order'
      });
    }

    const key = comparisonKey(text);
    if (key && seen.has(key)) {
      reasons.push({ code: 'duplicate', message: 'repeats another choice' });
    }

    const accepted = reasons.length === 0;
    if (accepted) {
      kept.push(text);
      if (key) seen.add(key);
    } else {
      discarded.push({ raw, reasons });
    }
    details.push({ raw, text, kept: accepted, reasons });
  }

  return {
    kept,
    discarded,
    details,
    source: {
      mainWords: requiredWords,
      negativeCount: sourceNegativeCount,
      negativeAnchors: sourceAnchors,
      people: sourcePeople,
      directions: sourceDirections,
      numbers: sourceNumbers
    }
  };
}

module.exports = {
  validateCandidates,
  mainWords,
  negativeCount,
  negativeAnchors,
  numbersIn,
  numberSignatures,
  peopleSequence,
  peopleValid,
  directionSequence,
  addedMainWords,
  wordCount,
  hasPlainStructure,
  comparisonKey,
  wordMatches,
  directForms,
  isRealWord,
  editDistanceAtMostOne,
  tokenize,
  expandTokens,
  STOPWORDS,
  NEGATIVE_WORDS,
  DIRECTION_TIME_WORDS,
  PEOPLE_GROUPS,
  HELPER_WORDS
};
