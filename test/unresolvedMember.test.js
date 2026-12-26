const assert = require('node:assert/strict');
const test = require('node:test');
const { unresolvedMember } = require('../dist/unresolvedMember');

test('distinguishes method, field and unresolved name codes', () => {
    assert.deepEqual(unresolvedMember('67108964', 'The method isNotBlank(String) is undefined', () => ''),
        { name: 'isNotBlank', kind: 'method' });
    assert.deepEqual(unresolvedMember(33554502, 'The field EMPTY is undefined', () => ''),
        { name: 'EMPTY', kind: 'field' });
    assert.deepEqual(unresolvedMember({ value: 570425394 }, '', () => 'EMPTY'), { name: 'EMPTY', kind: 'field' });
    assert.deepEqual(unresolvedMember(67108964, '', () => 'β(value)'), { name: 'β', kind: 'method' });
});

test('ignores unrelated diagnostics', () => {
    for (const code of ['16777218', undefined]) {
        assert.equal(unresolvedMember(code, 'The method foo() is undefined', () => assert.fail('Unexpected range read')), undefined);
    }
});
