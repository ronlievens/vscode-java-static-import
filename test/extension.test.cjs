const { test } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const manifest = require('../package.json');

function command(t, document, response) {
  const calls = [];
  const messages = [];
  let run;
  const vscode = {
    commands: {
      registerCommand(id, callback) {
        assert.equal(id, manifest.contributes.commands[0].command);
        run = callback;
        return { dispose() {} };
      },
      async executeCommand(...args) {
        calls.push(args);
        if (response instanceof Error) throw response;
        return response;
      }
    },
    window: {
      activeTextEditor: document && { document },
      showInformationMessage: text => messages.push(['info', text]),
      showWarningMessage: text => messages.push(['warning', text]),
      showErrorMessage: text => messages.push(['error', text])
    }
  };
  const load = Module._load;
  t.mock.method(Module, '_load', function (id, ...args) {
    return id === 'vscode' ? vscode : load.call(this, id, ...args);
  });
  delete require.cache[require.resolve('../out/extension.js')];
  const subscriptions = [];
  require('../out/extension.js').activate({ subscriptions });
  assert.equal(subscriptions.length, 1);
  return { run, calls, messages };
}

const uri = 'file:///workspace/a%20b/src/App.java';
const java = { languageId: 'java', uri: { scheme: 'file', toString: () => uri } };

test('passes one URI to JDT.LS and returns the original JSON string', async t => {
  const json = JSON.stringify({ projectName: 'a "b"', classpathEntryCount: 0 });
  const { run, calls, messages } = command(t, java, json);
  assert.equal(await run(), json);
  assert.deepEqual(calls, [['java.execute.workspaceCommand', 'java.staticimport.find', uri]]);
  assert.deepEqual(messages, [['info', json]]);
});

for (const doc of [undefined, { ...java, languageId: 'javascript' },
                    { ...java, uri: { scheme: 'untitled' } }]) {
  test('skips invalid editor ' + (doc?.uri.scheme ?? 'missing'), async t => {
    const { run, calls, messages } = command(t, doc);
    await run();
    assert.equal(calls.length, 0);
    assert.equal(messages[0][0], 'warning');
  });
}

for (const reply of [undefined, 'bad json', '{"projectName":"app","classpathEntryCount":-1}', new Error('No project')]) {
  test('reports failed request for ' + String(reply), async t => {
    const { run, messages } = command(t, java, reply);
    assert.equal(await run(), undefined);
    assert.equal(messages[0][0], 'error');
  });
}
