const assert = require('node:assert/strict');
const test = require('node:test');
const { getUnresolvedMemberName } = require('../dist/unresolvedMember.js');

test('matches JDT undefined method diagnostics by compiler code', () => {
    assert.equal(
        getUnresolvedMemberName('67108964', 'The method isNotBlank(String) is undefined for the type X', 'isNotBlank'),
        'isNotBlank',
    );
});

test('matches JDT undefined field and unresolved name diagnostics', () => {
    assert.equal(
        getUnresolvedMemberName('33554502', 'The field EMPTY is undefined for the type X', 'EMPTY'),
        'EMPTY',
    );
    assert.equal(
        getUnresolvedMemberName({ value: 570425394 }, 'EMPTY cannot be resolved', 'EMPTY'),
        'EMPTY',
    );
});

test('ignores unrelated diagnostic codes even if the message looks unresolved', () => {
    assert.equal(
        getUnresolvedMemberName('16777218', 'The type Foo cannot be resolved', 'Foo'),
        undefined,
    );
    assert.equal(
        getUnresolvedMemberName(undefined, 'The method foo() is undefined for the type X', 'foo()'),
        undefined,
    );
});
