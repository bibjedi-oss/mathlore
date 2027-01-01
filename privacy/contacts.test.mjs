import assert from 'node:assert/strict';
import test from 'node:test';
import { hasContactDetails, screenMessage } from './filter.mjs';

// All contacts here are invented.
const contacts = [
  'позвоните мне +7 900 000-00-00', '+7(900)000-00-00', '+79000000000',
  '89000000000', '8 900 000 00 00', '8 900 000-00-00', '8-900-000-00-00', '8 (900) 000-00-00',
  '8(900)0000000', '8 900 0000000', '8 9000000000', '8900 000 00 00', '8 900 00 00 000', '8 900 000 0000',
  '8 900 123 45 67', '8 900 123 - 45 - 67', '8 (4852) 00-00-00', '8 9 0 0 1 2 3 4 5 6 7', '89 00 000 00 00',
  'x = 5, мой тел 8 900 000-00-00', 'не понял номер 5 8 900 123 45 67', '1 800 000 - 900 000, звони 8 900 123 45 67',
  '8 900 123 - 4567', '8 900 123-4567', '8900123-4567', '8900-123-45-67', '8495-123-45-67', '8495 - 123 - 45 - 67',
  '8 900 - 1234567', '8 - 9001234567', '8 91 61 23 45 67', 'Контакты:\n1.89001234567',
  'ответ на misha.testov@example.com'
];
const maths = [
  '1 800 000 - 900 000 = 900 000, правильно?', 'Вычисли: 357 824 492 - 7 824 492',
  'Население города было 12 800 000 - 500 000 уехали, сколько осталось?',
  '800000-50000', '800000 - 50000', '8000000-5000', '800 000-50 000', '1 800 000-90 000', '834567-12345',
  '8000 - 3500 - 500', '8 500 - 1 500 - 300', '800 - 200 - 150 - 50', 'Кубы: 1 8 27 64 125 216',
  '800 000 - 90 000', '8 000 000 - 1000', '8 000 000 - 1 000 000', '89 456 123 000 : 1000',
  'Расположи по возрастанию: 8 12 15 23 31 42', 'Упорядочи: 8 42 15 31 12 23', '8 9 10 11 12 13 14',
  'корень из 8 равен 2,82842712474', 'корень из 80 равен 8,94427190999', '2,89442719099',
  '89 456 123 * 100 = 8 945 612 300', '8 945 612 300 : 25 = 357 824 492', 'а) 43/7', '2^33 = 8589934592'
];

test('invented phones and e-mail are blocked before the classifier is called', async () => {
  for (const text of contacts) {
    assert.equal(hasContactDetails(text), true, text);
    const result = await screenMessage({ text }, { iamToken: 'test', folderId: 'test',
      request: async () => assert.fail('classifier called for: ' + text) });
    assert.deepEqual(result, { status: 'blocked', reason: 'contact_details' });
  }
});

test('large numbers and number lists are not phones but still need the classifier', async () => {
  for (const text of maths) {
    assert.equal(hasContactDetails(text), false, text);
    for (const [verdict, status] of [['ALLOW', 'allowed'], ['BLOCK', 'blocked']]) {
      let calls = 0;
      const request = async () => {
        calls++;
        return Response.json({ result: { alternatives: [{ status: 'ALTERNATIVE_STATUS_FINAL', message: { text: verdict } }] } });
      };
      assert.equal((await screenMessage({ text }, { iamToken: 'test', folderId: 'test', request })).status, status, text);
      assert.equal(calls, 1);
    }
  }
});
