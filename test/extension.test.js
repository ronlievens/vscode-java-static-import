const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const uri = 'file:///Example.java';
const doc = { uri: { scheme: 'file', toString: () => uri }, languageId: 'java', getText: () => 'foo', validateRange: r => r, offsetAt: p => p.character };
const events = {};
const listen = name => fn => { events[name] = fn; };
const java = { serverMode: 'Standard', status: 'Started',
    onDidClasspathUpdate: listen('classpath'), onDidProjectsImport: listen('import') };
const candidate = { name: 'foo', declaringType: 'p.A', kind: 'method', signature: 'void foo()', importStatement: 'import static p.A.foo;' };
const start = { line: 0, character: 0 };
const edits = [{ range: { start, end: start }, newText: candidate.importStatement }];
const commands = {};
let provider, calls, applied, errors, token, limit, logs, picks, changed, configured, info;
const api = {
    commands: { registerCommand(id, handler) { commands[id] = handler; } },
    extensions: { getExtension: () => ({ isActive: true, exports: java }) },
    languages: { registerCodeActionsProvider(_, p) { provider = p; } },
    ProgressLocation: { Notification: 15 },
    window: {
        withProgress: (_, run) => run({}, token),
        activeTextEditor: { document: doc }, createOutputChannel: () => ({ appendLine() { logs++; } }),
        showInputBox: () => 'foo', showQuickPick: items => { picks++; return items[0]; },
        showInformationMessage: msg => { info = msg; },
        showErrorMessage: msg => errors.push(msg),
    },
    workspace: {
        asRelativePath: () => 'Example.java',
        createFileSystemWatcher: () => ({ onDidCreate: listen('create'), onDidChange: listen('change'), onDidDelete: listen('delete') }),
        onDidChangeTextDocument(fn) { changed = (scheme = 'file') => fn({ document: { uri: { scheme } } }); },
        onDidChangeConfiguration(fn) { configured = fn; },
        getConfiguration: () => ({ get: () => limit }),
        applyEdit() { applied++; doc.version++; return true; },
    },
    CodeActionKind: { QuickFix: 'quickfix' }, CodeAction: class {},
    WorkspaceEdit: class { replace() {} }, Range: class { constructor(a, b, line, character) { this.isEmpty = a === line && b === character; this.end = { line, character }; } isEqual() { return true; } },
};
const load = Module._load;
try {
    Module._load = (id, ...args) => id === 'vscode' ? api : load(id, ...args);
    require('../dist/extension').activate({ subscriptions: [] });
} finally { Module._load = load; }

test.beforeEach(() => {
    changed();
    info = undefined;
    doc.version = 1;
    calls = applied = logs = picks = 0;
    limit = 1;
    errors = [];
    token = { isCancellationRequested: false };
    api.commands.executeCommand = (_, id, ...args) => {
        calls++;
        if (id === 'java.staticimport.apply') return { changes: { [uri]: edits } };
        return { candidates: [{ ...candidate, kind: args[3] === token ? 'method' : args[3] }], hasMore: false };
    };
});
const fixes = (...codes) => provider.provideCodeActions(doc, null, {
    diagnostics: codes.map(code => ({ code, message: '', source: 'Java' })),
}, token);
const apply = () => commands['javaStaticImport.apply'](uri, 1, candidate);

test('output preserves cached results while Java project and file events invalidate them', async () => {
    await fixes(67108964);
    changed('output');
    await fixes(67108964);
    assert.equal(calls, 1);
    for (const name of ['classpath', 'import', 'create', 'change', 'delete']) {
        const before = calls;
        events[name]();
        await fixes(67108964);
        assert.equal(calls, before + 1, name);
    }
});

test('groups by kind and name, prefers only complete singletons', async () => {
    const actions = await fixes(67108964, 67108964, 33554502);
    assert.deepEqual(actions.map(a => a.command.arguments[2].kind), ['method', 'field']);
    assert.equal(actions[0].diagnostics.length, 2);
    assert.equal(actions[0].isPreferred, true);
    configured();
    api.commands.executeCommand = () => ({ candidates: [candidate], hasMore: true });
    assert.equal((await fixes(67108964))[0].isPreferred, false);
});

test('drops cancelled and outdated searches', async () => {
    const search = api.commands.executeCommand;
    for (const change of [() => doc.version++, () => token.isCancellationRequested = true]) {
        api.commands.executeCommand = (...args) => { change(); return search(...args); };
        assert.deepEqual(await fixes(67108964), []);
    }
});

test('startup, Lightweight and invalid limits skip search', async () => {
    java.status = 'Starting';
    assert.deepEqual(await fixes(67108964), []);
    java.status = 'Started';
    java.serverMode = 'LightWeight';
    assert.deepEqual(await fixes(67108964), []);
    java.serverMode = 'Standard';
    for (limit of [0, 1.5, 501, 2147483647]) assert.deepEqual(await fixes(67108964), []);
    assert.equal(calls, 0);
    limit = 500;
    assert.equal((await fixes(67108964)).length, 1);
});

test('rejects Java code following a static import', async () => {
    const newText = candidate.importStatement + '\nclass Injected {}';
    api.commands.executeCommand = () => ({ changes: { [uri]: [{ ...edits[0], newText }] } });
    await apply();
    assert.match(errors.pop(), /Invalid static-import edit/);
    assert.equal(applied, 0);
});

test('discards stale and foreign edits', async () => {
    api.commands.executeCommand = () => ({ changes: { 'file:///Other.java': edits } });
    await apply();
    assert.equal(errors.length, 1);
    api.commands.executeCommand = () => { doc.version++; return { changes: { [uri]: edits } }; };
    await apply();
    assert.equal(applied, 0);
});

test('serializes apply and drops the stale second request', async () => {
    await Promise.all([apply(), apply()]);
    assert.equal(calls, 1);
    assert.equal(applied, 1);
});

test('manual selection inserts the import', async () => {
    await commands['javaStaticImport.find']();
    assert.equal(applied, 1);
    assert.deepEqual(errors, []);
});

test('cancelled searches skip validation and logging', async () => {
    let read = false;
    api.commands.executeCommand = () => {
        token.isCancellationRequested = true;
        return { get hasMore() { read = true; return false; }, candidates: [] };
    };
    assert.deepEqual(await fixes(67108964), []);
    assert.equal(read, false);
    assert.equal(logs, 0);
});

test('manual search shows but does not cache results after another file changes', async () => {
    api.commands.executeCommand = (_, id) => {
        if (id === 'java.staticimport.apply') return null;
        if (++calls === 1) changed();
        return { candidates: [candidate], hasMore: false };
    };
    await commands['javaStaticImport.find']();
    await commands['javaStaticImport.find']();
    assert.equal(picks, 2);
    assert.equal(calls, 2);
});

test('manual search skips the picker after a document change', async () => {
    api.commands.executeCommand = () => {
        doc.version++;
        return { candidates: [candidate], hasMore: false };
    };
    await commands['javaStaticImport.find']();
    assert.equal(picks, 0);
    assert.deepEqual(errors, []);
});

test('passes the token last and invalidates completed searches on edits and settings changes', async () => {
    api.commands.executeCommand = (...args) => {
        calls++;
        assert.deepEqual(args.slice(0, -1), ['java.execute.workspaceCommand', 'java.staticimport.find', uri, 'foo', 1, 'method']);
        assert.equal(args.at(-1), token);
        return { candidates: [candidate], hasMore: false };
    };
    await fixes(67108964);
    await fixes(67108964);
    assert.equal(calls, 1);
    changed();
    await fixes(67108964);
    configured();
    await fixes(67108964);
    assert.equal(calls, 3);
});

test('manual timeouts are reported and never cached', async () => {
    api.commands.executeCommand = (...args) => {
        calls++;
        assert.equal(args.at(-1), token);
        return { candidates: [], hasMore: true };
    };
    await commands['javaStaticImport.find']();
    await commands['javaStaticImport.find']();
    assert.match(info, /timed out/);
    assert.equal(calls, 2);
});

test('rejects edits reaching into a Java type, including same-line declarations', async () => {
    const original = doc.getText;
    try {
        for (const kind of ['package', 'class', 'interface', 'record', 'enum']) {
            const source = kind === 'package' ? 'package p;' : `/* header */ package p; public ${kind} Example {}`;
            doc.getText = () => source;
            const range = { start, end: { line: 0, character: source.length } };
            api.commands.executeCommand = () => ({ changes: { [uri]: [{ range, newText: '' }] } });
            await apply();
            assert.match(errors.pop(), /import section/);
        }
        assert.equal(applied, 0);
    } finally { doc.getText = original; }
});

test('manual cancellation suppresses the picker and command error', async () => {
    api.commands.executeCommand = (...args) => {
        assert.equal(args.at(-1), token);
        token.isCancellationRequested = true;
        throw new Error('Cancelled');
    };
    await commands['javaStaticImport.find']();
    assert.equal(picks, 0);
    assert.deepEqual(errors, []);
});
