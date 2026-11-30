'use strict';
// Quick check of the voice flow logic without a browser: node test/smoke.js
const assert = require('assert');
const nlu = require('../lib/nlu');
const { matchCases, composeUpdate, ruleAnswer } = require('../server');
const cases = require('../data/cases.json');
const gaz = new nlu.Gazetteer(cases);

const full = nlu.extractFields('मेरा बेटा राजू, रमेश का लड़का, कोतवाली वाले मार्च में ले गए, लखनऊ जेल में है', gaz).fields;
assert.strictEqual(matchCases(full).status, 'one', 'full description finds one case');

const awadhi = nlu.extractFields('hamaar laika Raju, Rames ka beta, Kotwali', gaz).fields;
assert.strictEqual(matchCases(awadhi).caseId, 'LKO-2026-0311', 'Awadhi + misspelt father still matches');

const onlyName = nlu.extractFields('मेरा बेटा राजू', gaz).fields;
const many = matchCases(onlyName);
assert.strictEqual(many.status, 'many'); assert.strictEqual(many.ask, 'month');
assert.ok(!JSON.stringify(many).includes('सुरेश'), 'disambiguation does not leak the other family');

assert.strictEqual(matchCases({ ...onlyName, month: 3 }).status, 'one', 'month separates the two Rajus');
assert.strictEqual(matchCases({ prisoner: 'राजू', father: 'मोहन' }).status, 'none');

assert.strictEqual(nlu.yesNo('हाँ जी'), 'yes');
assert.strictEqual(nlu.yesNo('जी नहीं'), 'no');
assert.strictEqual(nlu.fieldChoice('नहीं, पिता का नाम गलत है'), 'father');
assert.strictEqual(nlu.intent('chaarj seet ka matlab kya'), 'chargesheet');
assert.ok(nlu.isDistressed('कुछ समझ नहीं आ रहा'));

const upd = composeUpdate(cases[0]);
assert.ok(upd.lines[0].includes('4 दिसंबर'), 'dates are spoken with month names');
assert.ok(ruleAnswer(cases[0], 'outcome').hi.includes('15100'), 'never predicts outcomes');
assert.ok(upd.linesEn[0].includes('4 December'), 'English reading text is provided');

console.log('All Peshi smoke tests passed.');
