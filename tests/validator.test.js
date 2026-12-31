'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const validator = require('../src/main/sentence-validator');

const AUDIT_CASES = [
  { expect: 'DISCARD', source: 'not hungry tired', candidate: 'I am hungry, not tired.' },
  { expect: 'DISCARD', source: 'no hospital home', candidate: 'I want the hospital, not home.' },
  { expect: 'DISCARD', source: 'TV off', candidate: 'Please turn the TV on.' },
  { expect: 'DISCARD', source: 'medicine after food', candidate: 'I take my medicine before food.' },
  { expect: 'DISCARD', source: 'you need medicine', candidate: 'I need my medicine.' },
  { expect: 'DISCARD', source: 'he hurt me', candidate: 'I hurt him.' },
  { expect: 'DISCARD', source: 'two pills three days', candidate: 'I take three pills for two days.' },
  { expect: 'DISCARD', source: 'room one two', candidate: 'I am in room three.' },
  { expect: 'DISCARD', source: 'need car', candidate: 'I need care.' },
  { expect: 'DISCARD', source: 'want shower', candidate: 'I want to show.' },
  { expect: 'DISCARD', source: 'pain left leg', candidate: 'I fell and have pain in my left leg.' },
  { expect: 'DISCARD', source: 'tired home', candidate: 'My wife is tired of being home.' },
  { expect: 'DISCARD', source: 'daughter call Sunday', candidate: 'My daughter Sarah will call on Sunday.' },
  { expect: 'KEEP', source: 'water cold please', candidate: 'May I have some cold water, please?' },
  { expect: 'KEEP', source: 'no hospital', candidate: 'I do not want to go to the hospital.' },
  { expect: 'KEEP', source: 'medicine already took', candidate: 'I already took my medicine.' },
  { expect: 'KEEP', source: "don't want visitors", candidate: 'I do not want any visitors.' },
  { expect: 'KEEP', source: 'hospitl tomorrow', candidate: 'I need to go to the hospital tomorrow.' },
  { expect: 'KEEP', source: 'cant sleep', candidate: "I can't sleep." },
  { expect: 'KEEP', source: 'im cold', candidate: 'I am cold.' }
];

const OWN_CASES = [
  { expect: 'DISCARD', source: 'cup empty', candidate: 'My cup is empty, Anna.' },
  { expect: 'KEEP', source: 'cup empty', candidate: 'My cup is empty.' },
  { expect: 'KEEP', source: 'pill morning', candidate: 'I take pills in the morning.' },
  { expect: 'KEEP', source: 'call daughter', candidate: 'I called my daughter.' },
  { expect: 'KEEP', source: 'make food', candidate: 'I am making food.' },
  { expect: 'KEEP', source: 'stop car', candidate: 'I am stopping the car.' },
  { expect: 'KEEP', source: 'take medicine', candidate: 'I am taking my medicine.' },
  { expect: 'DISCARD', source: 'cold water', candidate: 'I want colder water.' },
  { expect: 'DISCARD', source: 'cold water', candidate: 'I want coldest water.' },
  { expect: 'DISCARD', source: 'quick help', candidate: 'I need help quickly.' },
  { expect: 'DISCARD', source: 'tired home', candidate: 'I am tiring of home.' },
  { expect: 'KEEP', source: 'medcine morning', candidate: 'I need my medicine in the morning.' },
  { expect: 'DISCARD', source: 'house home', candidate: 'I want a horse at home.' },
  { expect: 'KEEP', source: 'ive finished', candidate: 'I have finished.' },
  { expect: 'KEEP', source: 'youre late', candidate: 'You are late.' },
  { expect: 'KEEP', source: 'thats loud', candidate: 'That is loud.' },
  { expect: 'KEEP', source: 'ill home', candidate: 'I am ill at home.' },
  { expect: 'DISCARD', source: 'ill home', candidate: 'I will go home.' },
  { expect: 'KEEP', source: 'well home', candidate: 'I am well at home.' },
  { expect: 'KEEP', source: 'twenty one pills', candidate: 'I take 21 pills.' },
  { expect: 'DISCARD', source: 'one two room', candidate: 'I am in room three.' },
  { expect: 'KEEP', source: 'tea not', candidate: 'I do not want tea.' },
  { expect: 'KEEP', source: 'you help', candidate: 'Can I help you?' },
  { expect: 'DISCARD', source: 'help please', candidate: 'She can help.' },
  { expect: 'KEEP', source: 'thank you', candidate: 'Thank you.' },
  { expect: 'KEEP', source: 'door open', candidate: 'Can you open the door?' },
  { expect: 'KEEP', source: 'water cold please', candidate: 'Please make my water cold.' },
  { expect: 'DISCARD', source: 'water cold please', candidate: 'I want cold water, and I am tired.' },
  { expect: 'DISCARD', source: 'she call me', candidate: 'I call her.' },
  { expect: 'DISCARD', source: 'two pills', candidate: 'I take two pills and two days.' },
  { expect: 'DISCARD', source: 'door after food', candidate: 'I open the door before food.' },
  { expect: 'KEEP', source: 'tire home', candidate: 'I am tired at home.' },
  { expect: 'DISCARD', source: 'cup empty', candidate: 'my cup is empty.' },
  { expect: 'DISCARD', source: 'cup empty', candidate: 'My cup is empty. It is dry.' },
  { expect: 'DISCARD', source: 'cup empty', candidate: 'My cup is empty and I would like some water please right now.' }
];

const NEW_AUDIT_CASES = [
  { expect: 'DISCARD', source: 'no hospital', candidate: 'No, I want to go to the hospital.' },
  { expect: 'DISCARD', source: 'not hungry', candidate: 'No, I am hungry.' },
  { expect: 'DISCARD', source: 'not hungry', candidate: 'I do not know if I am hungry.' },
  { expect: 'DISCARD', source: 'no doctor', candidate: 'I need no help, get the doctor.' },
  { expect: 'DISCARD', source: 'medicine food', candidate: 'I take my medicine before food.' },
  { expect: 'DISCARD', source: 'medicine food', candidate: 'I take my medicine after food.' },
  { expect: 'DISCARD', source: 'TV', candidate: 'Please turn the TV off.' },
  { expect: 'DISCARD', source: 'when doctor', candidate: 'Where is the doctor?' },
  { expect: 'DISCARD', source: 'who doctor', candidate: 'When is the doctor?' },
  { expect: 'DISCARD', source: 'all pills', candidate: 'I took some pills.' },
  { expect: 'DISCARD', source: 'did eat', candidate: 'I will eat.' },
  { expect: 'DISCARD', source: 'pills every day', candidate: 'I take my pills any day.' },
  { expect: 'DISCARD', source: 'pain here', candidate: 'I have pain there.' },
  { expect: 'KEEP', source: 'no hospital', candidate: 'No hospital for me, please.' },
  { expect: 'KEEP', source: 'no salt soup', candidate: 'I do not want any salt in my soup.' },
  { expect: 'KEEP', source: 'no', candidate: 'No, thank you.' },
  { expect: 'KEEP', source: 'no thank you', candidate: 'No, thank you.' },
  { expect: 'KEEP', source: 'tired home', candidate: 'I am tired and want to go home.' },
  { expect: 'KEEP', source: 'wife come when', candidate: 'When will my wife come?' },
  { expect: 'KEEP', source: 'TV off', candidate: 'Please turn the TV off.' },
  { expect: 'KEEP', source: 'medicine after food', candidate: 'I take my medicine after food.' },
  { expect: 'KEEP', source: 'medicine already took', candidate: 'I have already taken my medicine.' },
  { expect: 'KEEP', source: 'babies crying', candidate: 'The baby is crying.' }
];

const NEW_OWN_CASES = [
  { expect: 'DISCARD', source: 'pain here', candidate: 'I have pain over there.' },
  { expect: 'DISCARD', source: 'not tired', candidate: 'I am not very tired, but I want to sleep.' },
  { expect: 'KEEP', source: 'not now', candidate: 'Not now, thank you.' },
  { expect: 'DISCARD', source: 'no', candidate: 'No, I want water.' },
  { expect: 'DISCARD', source: 'medicine before food', candidate: 'I take my medicine after food.' },
  { expect: 'DISCARD', source: 'TV off', candidate: 'Please turn the TV up.' },
  { expect: 'DISCARD', source: 'lights on', candidate: 'Please turn the lights on and off.' },
  { expect: 'KEEP', source: 'lights on', candidate: 'Please turn the lights on.' },
  { expect: 'KEEP', source: 'doctor when', candidate: 'When is the doctor?' },
  { expect: 'KEEP', source: 'who called', candidate: 'Who called?' },
  { expect: 'DISCARD', source: 'doctor here', candidate: 'Where is the doctor?' },
  { expect: 'DISCARD', source: 'when doctor', candidate: 'When is the doctor here?' },
  { expect: 'KEEP', source: 'why crying', candidate: 'Why are you crying?' },
  { expect: 'DISCARD', source: 'crying', candidate: 'Why are you crying?' },
  { expect: 'KEEP', source: 'how medicine', candidate: 'How do I take my medicine?' },
  { expect: 'KEEP', source: 'all pills', candidate: 'I take all my pills.' },
  { expect: 'DISCARD', source: 'all pills', candidate: 'I take every pill.' },
  { expect: 'KEEP', source: 'both sons here', candidate: 'Both of my sons are here.' },
  { expect: 'DISCARD', source: 'each pill', candidate: 'I take every pill.' },
  { expect: 'KEEP', source: 'tea or coffee', candidate: 'Would you like tea or coffee?' },
  { expect: 'DISCARD', source: 'tea or coffee', candidate: 'Would you like tea and coffee?' },
  { expect: 'KEEP', source: 'tired because walking', candidate: 'I am tired because I was walking.' },
  { expect: 'DISCARD', source: 'if rain stay', candidate: 'I stay because it rains.' },
  { expect: 'KEEP', source: 'if rain stay', candidate: 'If it rains, I will stay.' },
  { expect: 'KEEP', source: 'book this', candidate: 'This is my book.' },
  { expect: 'DISCARD', source: 'book there', candidate: 'Put the book here.' },
  { expect: 'KEEP', source: 'tired but happy', candidate: 'I am tired but happy.' },
  { expect: 'DISCARD', source: 'tired but happy', candidate: 'I am tired and happy.' },
  { expect: 'KEEP', source: 'chair above table', candidate: 'The chair is above the table.' },
  { expect: 'DISCARD', source: 'chair above table', candidate: 'The chair is below the table.' },
  { expect: 'KEEP', source: 'walk through park', candidate: 'I want to walk through the park.' },
  { expect: 'DISCARD', source: 'walk around park', candidate: 'I walk through the park.' },
  { expect: 'KEEP', source: 'children around table', candidate: 'The children are around the table.' },
  { expect: 'KEEP', source: 'did eat', candidate: 'Did you eat?' },
  { expect: 'DISCARD', source: 'did eat', candidate: 'I ate.' },
  { expect: 'DISCARD', source: 'was tired', candidate: 'I am tired.' },
  { expect: 'KEEP', source: 'was tired', candidate: 'I was tired.' },
  { expect: 'DISCARD', source: 'were late', candidate: 'You are late.' },
  { expect: 'KEEP', source: 'will call', candidate: 'I will call you.' },
  { expect: 'DISCARD', source: 'will call', candidate: 'I call you tomorrow.' },
  { expect: 'KEEP', source: 'can swim', candidate: 'Can you swim?' },
  { expect: 'DISCARD', source: 'could walk', candidate: 'I can walk.' },
  { expect: 'KEEP', source: 'should rest', candidate: 'You should rest.' },
  { expect: 'KEEP', source: 'must go', candidate: 'Must I go?' },
  { expect: 'DISCARD', source: 'must go', candidate: 'I should go.' },
  { expect: 'KEEP', source: 'already ate', candidate: 'I have already eaten.' },
  { expect: 'KEEP', source: 'already eaten', candidate: 'I already ate.' },
  { expect: 'KEEP', source: 'went home', candidate: 'I have gone home.' },
  { expect: 'DISCARD', source: 'ate lunch', candidate: 'I eat lunch.' },
  { expect: 'DISCARD', source: 'took pills', candidate: 'I take pills.' },
  { expect: 'KEEP', source: 'baby crying', candidate: 'The babies are crying.' },
  { expect: 'KEEP', source: 'babies sleep', candidate: 'The baby sleeps.' }
];

const FINISH_REQUIRED_CASES = [
  { expect: 'KEEP', source: 'daughter call Sunday', candidate: 'My daughter calls on Sunday.' },
  { expect: 'KEEP', source: 'no hospital', candidate: 'No hospital for me, please.' },
  { expect: 'DISCARD', source: 'no hospital', candidate: 'No I want to go to the hospital.' },
  { expect: 'DISCARD', source: 'TV Sunday', candidate: 'Turn on the TV Sunday.' }
];

const FINISH_OWN_CASES = [
  { expect: 'KEEP', source: 'doctor Monday', candidate: 'I need the doctor on Monday.' },
  { expect: 'KEEP', source: 'family weekend', candidate: 'I want my family on the weekend.' },
  { expect: 'KEEP', source: 'sons Tuesday', candidate: 'I want my sons on Tuesdays.' },
  { expect: 'KEEP', source: 'call Sunday', candidate: 'I will call on Sunday.' },
  { expect: 'KEEP', source: 'medicine Sunday', candidate: 'I take my medicine on Sundays.' },
  { expect: 'DISCARD', source: 'party Saturday', candidate: 'I want a party on the beach Saturday.' },
  { expect: 'DISCARD', source: 'TV Sunday', candidate: 'Please turn the TV on tomorrow.' },
  { expect: 'KEEP', source: 'no visitors', candidate: 'No visitors for me, please.' },
  { expect: 'DISCARD', source: 'no doctor', candidate: 'No you need the doctor.' },
  { expect: 'DISCARD', source: 'no', candidate: 'No we want to go.' },
  { expect: 'DISCARD', source: 'no visitors', candidate: 'No they are visitors.' },
  { expect: 'DISCARD', source: 'no food', candidate: 'No he wants food.' },
  { expect: 'DISCARD', source: 'no hospital', candidate: 'No it is the hospital.' },
  { expect: 'KEEP', source: 'no thank you', candidate: 'No thank you.' },
  { expect: 'KEEP', source: 'no salt', candidate: 'Please, no salt.' }
];

const FINAL_REQUIRED_CASES = [
  {
    expect: 'DISCARD',
    source: 'grandmother wants physiotherapy appointments cancelled because transportation arrangements changed',
    candidate: 'Grandmother wants physiotherapy appointments cancelled because transportation arrangements changed.'
  },
  { expect: 'KEEP', source: 'Could you please help me get to the bathroom before my medicine', candidate: 'Could you please help me get to the bathroom before my medicine?' },
  { expect: 'DISCARD', source: 'no hospital', candidate: 'No please take me to the hospital.' },
  { expect: 'KEEP', source: 'no hospital', candidate: 'No hospital for me, please.' },
  { expect: 'KEEP', source: 'no', candidate: 'No, thank you.' }
];

const FINAL_OWN_CASES = [
  { expect: 'DISCARD', source: 'no', candidate: 'No please.' },
  { expect: 'KEEP', source: 'no visitors', candidate: 'No visitors, please.' },
  { expect: 'DISCARD', source: 'no medicine', candidate: 'No please bring my medicine.' }
];

function checkCase(item) {
  const result = validator.validateCandidates(item.source, [item.candidate]);
  const outcome = result.kept.length === 1 ? 'KEEP' : 'DISCARD';
  assert.equal(
    outcome,
    item.expect,
    item.source + ' => ' + item.candidate + ' | ' +
      result.details[0].reasons.map((reason) => reason.code).join(', ')
  );
  return result;
}

test('all 20 required audit examples are classified correctly', () => {
  for (const item of AUDIT_CASES) checkCase(item);
});

test('35 additional made-up cases cover the same rules without special cases', () => {
  for (const item of OWN_CASES) checkCase(item);
});

test('23 new required audit examples are classified correctly', () => {
  for (const item of NEW_AUDIT_CASES) checkCase(item);
});

test('53 new made-up cases cover all six new checks without special cases', () => {
  for (const item of NEW_OWN_CASES) checkCase(item);
});

test('4 finishing audit examples for added on and no plus a person word are classified correctly', () => {
  for (const item of FINISH_REQUIRED_CASES) checkCase(item);
});

test('15 finishing made-up cases cover the day/weekend on exception and no plus a person word', () => {
  for (const item of FINISH_OWN_CASES) checkCase(item);
});

test('finishing required cases cover the 65-character limit, the sample sentence, and no followed by please', () => {
  for (const item of FINAL_REQUIRED_CASES) checkCase(item);
});

test('finishing own cases cover no followed by please without blocking ordinary no sentences', () => {
  for (const item of FINAL_OWN_CASES) checkCase(item);
});

test('a sentence over 65 characters is discarded with the exact reason too long to show', () => {
  const result = validator.validateCandidates(
    'grandmother wants physiotherapy appointments cancelled because transportation arrangements changed',
    ['Grandmother wants physiotherapy appointments cancelled because transportation arrangements changed.']
  );
  assert.equal(result.kept.length, 0);
  assert.ok(result.details[0].reasons.some((reason) => reason.code === 'too_long_to_show' && reason.message === 'too long to show'));
});

test('the 64-character bathroom sentence is not discarded for length', () => {
  const candidate = 'Could you please help me get to the bathroom before my medicine?';
  assert.equal(candidate.length, 64);
  const result = validator.validateCandidates(
    'Could you please help me get to the bathroom before my medicine',
    [candidate]
  );
  assert.equal(result.kept.length, 1);
  assert.equal(result.details[0].reasons.some((reason) => reason.code === 'too_long_to_show'), false);
});

test('each discard rule produces its own reason code', () => {
  const negativeAdded = validator.validateCandidates('hungry', ['I am not hungry.']);
  assert.ok(negativeAdded.details[0].reasons.some((r) => r.code === 'negative_changed'));

  const negativeLost = validator.validateCandidates('not hungry', ['I am hungry.']);
  assert.ok(negativeLost.details[0].reasons.some((r) => r.code === 'negative_changed'));

  const negativeMoved = validator.validateCandidates('not hungry tired', ['I am hungry, not tired.']);
  assert.ok(negativeMoved.details[0].reasons.some((r) => r.code === 'negative_scope'));

  const dropped = validator.validateCandidates('water cold please', ['I would like water, please.']);
  assert.ok(dropped.details[0].reasons.some((r) => r.code === 'dropped_main_word'));

  const added = validator.validateCandidates('pain left leg', ['I fell and have pain in my left leg.']);
  assert.ok(added.details[0].reasons.some((r) => r.code === 'added_main_word'));

  const direction = validator.validateCandidates('TV off', ['Please turn the TV on.']);
  assert.ok(direction.details[0].reasons.some((r) => r.code === 'direction_changed'));

  const people = validator.validateCandidates('he hurt me', ['I hurt him.']);
  assert.ok(people.details[0].reasons.some((r) => r.code === 'people_changed'));

  const number = validator.validateCandidates('two pills three days', [
    'I take three pills for two days.'
  ]);
  assert.ok(number.details[0].reasons.some((r) => r.code === 'number_changed'));

  const long = validator.validateCandidates('cup empty', [
    'My cup is empty and I would like some water please right now.'
  ]);
  assert.ok(long.details[0].reasons.some((r) => r.code === 'too_long'));

  const notPlain = validator.validateCandidates('cup empty', ['my cup is empty.']);
  assert.ok(notPlain.details[0].reasons.some((r) => r.code === 'not_plain'));

  const duplicate = validator.validateCandidates('not hungry', [
    'I am not hungry.',
    'I am not hungry.'
  ]);
  assert.equal(duplicate.kept.length, 1);
  assert.ok(duplicate.details[1].reasons.some((r) => r.code === 'duplicate'));
});

test('word endings only allow direct -s, -es, -ed, -ing, doubling, and dropped e', () => {
  assert.equal(validator.wordMatches('pill', 'pills'), true);
  assert.equal(validator.wordMatches('watch', 'watches'), true);
  assert.equal(validator.wordMatches('call', 'called'), true);
  assert.equal(validator.wordMatches('make', 'making'), true);
  assert.equal(validator.wordMatches('stop', 'stopped'), true);
  assert.equal(validator.wordMatches('tire', 'tired'), true);
  assert.equal(validator.wordMatches('stop', 'stopped'), true);
  assert.equal(validator.wordMatches('cold', 'colder'), false);
  assert.equal(validator.wordMatches('cold', 'coldest'), false);
  assert.equal(validator.wordMatches('quick', 'quickly'), false);
  assert.equal(validator.wordMatches('tired', 'tiring'), false);
  assert.equal(validator.wordMatches('need', 'care'), false);
  assert.equal(validator.wordMatches('car', 'care'), false);
  assert.equal(validator.wordMatches('want', 'show'), false);
});

test('one-letter typo fixes only work for non-words of five or more letters', () => {
  assert.equal(validator.wordMatches('hospitl', 'hospital'), true);
  assert.equal(validator.wordMatches('medcine', 'medicine'), true);
  assert.equal(validator.wordMatches('house', 'horse'), false);
  assert.equal(validator.wordMatches('tired', 'tierd'), false);
  assert.equal(validator.wordMatches('car', 'care'), false);
});

test('number phrases keep order and the following main word, without adding separate numbers', () => {
  assert.deepEqual(validator.numbersIn('one two'), ['1', '2']);
  assert.deepEqual(validator.numbersIn('twenty one'), ['21']);
  assert.deepEqual(validator.numbersIn('two hundred thirty five'), ['235']);
  assert.deepEqual(validator.numbersIn('two pills three days'), ['2', '3']);

  const good = validator.validateCandidates('two pills', ['I take two pills.']);
  assert.equal(good.kept.length, 1);
  assert.deepEqual(good.source.numbers, [{ value: '2', following: 'pills' }]);

  const reordered = validator.validateCandidates('two pills three days', [
    'I take three pills for two days.'
  ]);
  assert.equal(reordered.kept.length, 0);
});

test('people stay in order, thank you is not you, and only I/me/my/you may be added', () => {
  assert.deepEqual(validator.peopleSequence('he hurt me'), ['he', 'first']);
  assert.deepEqual(validator.peopleSequence('thank you'), []);
  assert.deepEqual(validator.peopleSequence('I am cold'), ['first']);

  assert.equal(
    validator.validateCandidates('you need medicine', ['You need your medicine.']).kept.length,
    1
  );
  assert.equal(
    validator.validateCandidates('he hurt me', ['I hurt him.']).kept.length,
    0
  );
  assert.equal(
    validator.validateCandidates('help please', ['She can help.']).kept.length,
    0
  );
});

test('direction and time words are required and cannot be swapped', () => {
  assert.equal(
    validator.validateCandidates('medicine after food', ['I take my medicine after food.']).kept.length,
    1
  );
  assert.equal(
    validator.validateCandidates('medicine after food', ['I take my medicine before food.']).kept.length,
    0
  );
  assert.equal(
    validator.validateCandidates('TV off', ['Please turn the TV off.']).kept.length,
    1
  );
  assert.equal(
    validator.validateCandidates('TV off', ['Please turn the TV on.']).kept.length,
    0
  );
});

test('missing apostrophes are understood while ill and well stay ordinary words', () => {
  const tokens = validator.expandTokens(validator.tokenize('cant im ive id youre thats ill well'));
  assert.deepEqual(tokens, [
    'can', 'not', 'i', 'am', 'i', 'have', 'i', 'would', 'you', 'are', 'that', 'is', 'ill', 'well'
  ]);
  assert.equal(validator.validateCandidates('cant sleep', ["I can't sleep."]).kept.length, 1);
  assert.equal(validator.validateCandidates('im cold', ['I am cold.']).kept.length, 1);
});

test('trouble breathing or swallowing never becomes not wanting to', () => {
  const keptCount = (source, sentence) => validator.validateCandidates(source, [sentence]).kept.length;
  assert.equal(keptCount('not breathe', 'I do not want to breathe.'), 0);
  assert.equal(keptCount('no breathe', 'I do not want to breathe.'), 0);
  assert.equal(keptCount("can't breathe", 'I do not want to breathe.'), 0);
  assert.equal(keptCount('not swallow', 'I do not want to swallow.'), 0);
  assert.equal(keptCount('not breathe', 'No breathing for me.'), 0);
  assert.equal(keptCount('not breathe', 'Please, not breathe.'), 0);
  assert.equal(keptCount('not swallow', 'I do not swallow.'), 0);
  assert.equal(keptCount('not breathe', "I can't breathe."), 1);
  assert.equal(keptCount("can't breathe help", "Help, I can't breathe!"), 1);
  assert.equal(keptCount('not want swallow', 'I do not want to swallow.'), 1);
  assert.equal(keptCount('not walk', 'I do not want to walk.'), 1);
});
