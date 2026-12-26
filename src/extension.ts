import * as vscode from 'vscode';
import { Kind, unresolvedMember } from './unresolvedMember';

const applyCommand = 'javaStaticImport.apply';
const workspaceCommand = 'java.execute.workspaceCommand';
const cache = new Map<string, Results>();
let generation = 0;
const pending = new Map<string, Promise<void>>();

interface Candidate {
    name: string;
    kind: Kind;
    declaringType: string;
    signature: string;
    importStatement: string;
}

interface Results {
    candidates: Candidate[];
    hasMore: boolean;
}

interface Position { line: number; character: number }
interface Edit { range: { start: Position; end: Position }; newText: string }

function ready() {
    const java = vscode.extensions.getExtension<{ serverMode: string; status: string }>('redhat.java');
    return java?.isActive && java.exports?.serverMode === 'Standard' && java.exports.status === 'Started';
}

export function activate(context: vscode.ExtensionContext) {
    const log = vscode.window.createOutputChannel('Java Static Import');
    const invalidate = () => { cache.clear(); generation++; };
    const javaApi = vscode.extensions.getExtension<{
        onDidClasspathUpdate?: vscode.Event<unknown>; onDidProjectsImport?: vscode.Event<unknown>;
    }>('redhat.java')?.exports;
    for (const event of [javaApi?.onDidClasspathUpdate, javaApi?.onDidProjectsImport]) {
        if (event) context.subscriptions.push(event(invalidate));
    }
    const watcher = vscode.workspace.createFileSystemWatcher('**/*.java');
    context.subscriptions.push(
        log, watcher, watcher.onDidCreate(invalidate), watcher.onDidChange(invalidate), watcher.onDidDelete(invalidate),
        vscode.workspace.onDidChangeTextDocument(e => { if (e.document.uri.scheme !== 'output') invalidate(); }),
        vscode.workspace.onDidChangeConfiguration(invalidate),
        vscode.commands.registerCommand('javaStaticImport.find', () => manualSearch(log).catch(report)),
        vscode.commands.registerCommand(applyCommand, apply),
        vscode.languages.registerCodeActionsProvider('java', {
            provideCodeActions: (doc, _, context, token) => quickFixes(log, doc, context, token),
        }, { providedCodeActionKinds: [vscode.CodeActionKind.QuickFix] }),
    );
}

function report(error: unknown) {
    void vscode.window.showErrorMessage(`Java Static Import: ${error instanceof Error ? error.message : error}`);
}

async function manualSearch(log: vscode.OutputChannel) {
    const doc = vscode.window.activeTextEditor?.document;
    if (doc?.languageId !== 'java') {
        return void vscode.window.showWarningMessage('Open a Java source file to find static imports.');
    }
    if (!ready()) {
        return void vscode.window.showWarningMessage('Wait for the Java server to start in Standard mode.');
    }
    const { version, uri } = doc;
    const stale = () => doc.isClosed || doc.version !== version || vscode.window.activeTextEditor?.document !== doc;
    const name = (await vscode.window.showInputBox({
        prompt: 'Enter the name of a static field or method',
        placeHolder: 'emptyList',
        validateInput: value => value.trim() ? undefined : 'Enter a Java member name.',
    }))?.trim();
    if (!name || stale()) return;
    const result = await vscode.window.withProgress({
        location: vscode.ProgressLocation.Notification, title: 'Searching static members...', cancellable: true,
    }, async (_, token) => {
        try {
            return await find(log, doc, name, () => token.isCancellationRequested || stale(), undefined, token);
        } catch (error) {
            if (!token.isCancellationRequested) throw error;
            return undefined;
        }
    });
    if (!result || stale()) return;
    const { candidates, hasMore } = result;
    if (!candidates.length) return void vscode.window.showInformationMessage(hasMore
        ? 'Search timed out before matching static members were found.'
        : `No static members named "${name}" found.`);
    const pick = await vscode.window.showQuickPick(candidates.map(candidate => ({
        label: candidate.importStatement,
        description: candidate.kind,
        detail: candidate.signature,
        candidate,
    })), { placeHolder: hasMore ? 'Add static import (results limited)' : 'Add static import' });
    if (pick && !stale()) await apply(uri.toString(), version, pick.candidate);
}

async function quickFixes(log: vscode.OutputChannel, doc: vscode.TextDocument,
    context: vscode.CodeActionContext, token: vscode.CancellationToken): Promise<vscode.CodeAction[]> {
    const { version, uri } = doc;
    const started = generation;
    const stale = () => token.isCancellationRequested || doc.isClosed || doc.version !== version || generation !== started;
    if (stale() || !ready()) return [];
    const groups = new Map<string, { name: string; kind: Kind; diagnostics: vscode.Diagnostic[] }>();
    for (const diagnostic of context.diagnostics) {
        if (diagnostic.source !== 'Java') continue;
        const member = unresolvedMember(diagnostic.code, diagnostic.message, () => doc.getText(diagnostic.range));
        if (!member) continue;
        const key = member.kind + ':' + member.name;
        const group = groups.get(key);
        if (group) group.diagnostics.push(diagnostic);
        else groups.set(key, { ...member, diagnostics: [diagnostic] });
    }

    const actions: vscode.CodeAction[] = [];
    for (const { name, kind, diagnostics } of groups.values()) {
        try {
            const result = await find(log, doc, name, stale, kind, token);
            if (!result || stale()) return [];
            const { candidates, hasMore } = result;
            for (const candidate of candidates) {
                const title = `Add static import ${candidate.declaringType}.${name}`;
                const action = new vscode.CodeAction(title, vscode.CodeActionKind.QuickFix);
                action.diagnostics = diagnostics;
                action.isPreferred = candidates.length === 1 && !hasMore;
                action.command = { command: applyCommand, title, arguments: [uri.toString(), version, candidate] };
                actions.push(action);
            }
        } catch (error) {
            if (stale()) return [];
            log.appendLine(`${vscode.workspace.asRelativePath(uri)}: search failed for ${name}: ${error instanceof Error ? error.message : String(error)}`);
        }
    }
    return actions;
}

async function find(log: vscode.OutputChannel, doc: vscode.TextDocument, name: string,
    stale: () => boolean, kind?: Kind, token?: vscode.CancellationToken) {
    const { uri, version } = doc;
    if (uri.scheme !== 'file') return;
    const limit = vscode.workspace.getConfiguration('java.staticimport', uri).get<number>('maxResults', 50);
    if (!Number.isInteger(limit) || limit < 1 || limit > 500) {
        throw new Error('java.staticimport.maxResults must be an integer from 1 to 500.');
    }
    const started = generation;
    const key = JSON.stringify([uri.toString(), version, name, kind, limit]);
    const hit = cache.get(key);
    if (hit) return hit;
    const result = await vscode.commands.executeCommand<Results>(
        workspaceCommand, 'java.staticimport.find', uri.toString(), name, limit, ...(kind ? [kind] : []), ...(token ? [token] : []),
    );
    if (stale()) return;
    if (typeof result?.hasMore !== 'boolean' || !Array.isArray(result.candidates)
        || result.candidates.length > limit || !result.candidates.every(c => c?.name === name
            && (kind ? c.kind === kind : c.kind === 'method' || c.kind === 'field')
            && typeof c.declaringType === 'string' && typeof c.signature === 'string'
            && c.importStatement === `import static ${c.declaringType}.${name};`)) {
        throw new Error('Invalid static-import search response.');
    }
    if (!result.hasMore && generation === started) {
        cache.set(key, result);
        if (cache.size > 50) cache.delete(cache.keys().next().value!);
    }
    log.appendLine(`${vscode.workspace.asRelativePath(uri)}: ${name}: ${result.candidates.length}${result.hasMore ? '+' : ''} candidates`);
    return result;
}

function apply(uri: string, version: number, candidate: Candidate) {
    const previous = pending.get(uri) ?? Promise.resolve();
    const task = previous.then(() => insert(uri, version, candidate)).catch(report).finally(() => {
        if (pending.get(uri) === task) pending.delete(uri);
    });
    pending.set(uri, task);
    return task;
}

async function insert(uri: string, version: number, candidate: Candidate) {
    const doc = vscode.window.activeTextEditor?.document;
    const current = () => doc && !doc.isClosed && doc.version === version && vscode.window.activeTextEditor?.document === doc;
    if (doc?.languageId !== 'java' || doc.uri.scheme !== 'file' || doc.uri.toString() !== uri || !current()) return;
    if (!ready()) throw new Error('Java server is not ready in Standard mode.');
    const result = await vscode.commands.executeCommand<{ changes: Record<string, Edit[]> } | null>(
        workspaceCommand, 'java.staticimport.apply', uri, candidate.declaringType, candidate.name, candidate.kind,
    );
    if (!current() || result === null) return;
    const changes = result?.changes;
    if (!changes || Object.keys(changes).length !== 1 || !Array.isArray(changes[uri]) || !changes[uri].length) {
        throw new Error('Invalid static-import edit target.');
    }
    const source = doc.getText();
    const header = /\s+|\/\/[^\r\n]*|\/\*[\s\S]*?\*\/|(?:package|import)\s[\p{ID_Continue}$.\s*]*;/uy;
    let boundary = 0;
    while (header.exec(source)) boundary = header.lastIndex;
    if (/\\u/.test(source.slice(0, boundary))) boundary = 0;
    const imports = /^\s*(?:import\s+static\s+(?:[\p{ID_Start}$_][\p{ID_Continue}$]*\.){2,}[\p{ID_Start}$_][\p{ID_Continue}$]*;\s*)*$/u;
    const edit = new vscode.WorkspaceEdit();
    for (const { range: { start, end }, newText } of changes[uri]) {
        const coords = [start.line, start.character, end.line, end.character] as const;
        if (typeof newText !== 'string' || !imports.test(newText)
            || !coords.every(n => Number.isSafeInteger(n) && n >= 0)
            || start.line > end.line || (start.line === end.line && start.character > end.character)) {
            throw new Error('Invalid static-import edit.');
        }
        const range = new vscode.Range(...coords);
        if (!doc.validateRange(range).isEqual(range) || doc.offsetAt(range.end) > boundary
            || (!range.isEmpty && !/^\s*(?:import\s+(?:static\s+)?(?:[\p{ID_Start}$_][\p{ID_Continue}$]*\.)+(?:[\p{ID_Start}$_][\p{ID_Continue}$]*|\*);\s*)*$/u.test(doc.getText(range)))) {
            throw new Error('Edit outside Java import section.');
        }
        edit.replace(doc.uri, range, newText);
    }
    if (!await vscode.workspace.applyEdit(edit)) throw new Error('Could not apply static import.');
}
