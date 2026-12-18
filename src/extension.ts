import * as vscode from 'vscode';
import { getUnresolvedMemberName } from './unresolvedMember';

const findStaticMembersCommand = 'javaStaticImport.find';
const applyStaticImportCommand = 'javaStaticImport.apply';
const workspaceCommand = 'java.execute.workspaceCommand';
const backendCommand = 'java.staticimport.find';
const applyBackendCommand = 'java.staticimport.apply';
const logPrefix = '[Java Static Import]';
const defaultMaxResults = 50;
let lightweightWarningShown = false;

interface JavaExtensionApi {
    serverMode: 'Standard' | 'Hybrid' | 'LightWeight';
    serverReady(): Promise<boolean>;
}

/** Mirrors `StaticImportCommandHandler.Candidate` in the JDT.LS plugin. */
interface StaticImportCandidate {
    name: string;
    kind: 'field' | 'method';
    declaringType: string;
    signature: string;
    importStatement: string;
}

interface SerializedWorkspaceEdit {
    changes?: Record<string, Array<{
        range: {
            start: { line: number; character: number };
            end: { line: number; character: number };
        };
        newText: string;
    }>>;
}

export function activate(context: vscode.ExtensionContext): void {
    const outputChannel = vscode.window.createOutputChannel('Java Static Import');
    outputChannel.appendLine(`${logPrefix} Extension activated.`);
    context.subscriptions.push(
        outputChannel,
        vscode.commands.registerCommand(
            findStaticMembersCommand,
            () => findStaticMembers(outputChannel),
        ),
        vscode.commands.registerCommand(
            applyStaticImportCommand,
            (documentUri: string, declaringType: string, memberName: string, kind: 'field' | 'method') =>
                applyStaticImport(outputChannel, documentUri, declaringType, memberName, kind),
        ),
        vscode.languages.registerCodeActionsProvider(
            'java',
            new StaticImportQuickFixProvider(outputChannel),
            { providedCodeActionKinds: [vscode.CodeActionKind.QuickFix] },
        ),
    );
}

export function deactivate(): void {}

async function findStaticMembers(outputChannel: vscode.OutputChannel): Promise<void> {
    outputChannel.appendLine(`${logPrefix} Static member search started.`);
    try {
        const document = vscode.window.activeTextEditor?.document;
        if (document?.languageId !== 'java') {
            outputChannel.appendLine(`${logPrefix} Search cancelled: no active Java source file.`);
            await vscode.window.showWarningMessage('Open a Java source file to find static imports.');
            return;
        }

        if (!(await isStandardServerReady(outputChannel, true))) {
            return;
        }

        const memberName = (await vscode.window.showInputBox({
            prompt: 'Enter the name of a static field or method',
            placeHolder: 'emptyList',
            validateInput: (value) => value.trim() ? undefined : 'Enter a Java member name.',
        }))?.trim();
        if (!memberName) {
            outputChannel.appendLine(`${logPrefix} Search cancelled: no member name entered.`);
            return;
        }

        outputChannel.appendLine(`${logPrefix} Searching for static members named "${memberName}".`);
        const candidates = await findCandidates(outputChannel, document.uri, memberName);
        outputChannel.appendLine(`${logPrefix} Search completed: ${candidates.length} candidate(s) found.`);
        if (candidates.length === 0) {
            await vscode.window.showInformationMessage(`No static fields or methods named "${memberName}" were found.`);
            return;
        }

        await vscode.window.showQuickPick(
            candidates.map((candidate) => ({
                label: `${candidate.declaringType}.${candidate.name}`,
                description: candidate.kind,
                detail: candidate.signature,
            })),
            { placeHolder: `Static members named "${memberName}"` },
        );
    } catch (error: unknown) {
        const detail = error instanceof Error ? error.stack ?? error.message : String(error);
        outputChannel.appendLine(`${logPrefix} Static member search failed: ${detail}`);
        await vscode.window.showErrorMessage(
            `Could not search for static members: ${error instanceof Error ? error.message : String(error)}`,
        );
    }
}

class StaticImportQuickFixProvider implements vscode.CodeActionProvider {
    constructor(private readonly outputChannel: vscode.OutputChannel) {}

    async provideCodeActions(
        document: vscode.TextDocument,
        _range: vscode.Range,
        context: vscode.CodeActionContext,
        token: vscode.CancellationToken,
    ): Promise<vscode.CodeAction[]> {
        const diagnosticsByName = new Map<string, vscode.Diagnostic[]>();
        for (const diagnostic of context.diagnostics) {
            if (diagnostic.source !== 'Java') {
                continue;
            }
            const memberName = getUnresolvedMemberName(
                diagnostic.code,
                diagnostic.message,
                document.getText(diagnostic.range),
            );
            if (memberName) {
                const diagnostics = diagnosticsByName.get(memberName) ?? [];
                diagnostics.push(diagnostic);
                diagnosticsByName.set(memberName, diagnostics);
            }
        }

        if (diagnosticsByName.size === 0 || token.isCancellationRequested) {
            return [];
        }
        try {
            if (!(await isStandardServerReady(this.outputChannel, true))) {
                return [];
            }
        } catch (error: unknown) {
            logError(this.outputChannel, 'Could not prepare Java server for quick fixes', error);
            return [];
        }

        const actions: vscode.CodeAction[] = [];
        for (const [memberName, diagnostics] of diagnosticsByName) {
            if (token.isCancellationRequested) {
                break;
            }
            let candidates: StaticImportCandidate[];
            try {
                candidates = await findCandidates(this.outputChannel, document.uri, memberName);
            } catch (error: unknown) {
                logError(this.outputChannel, `Could not find static members named "${memberName}"`, error);
                continue;
            }
            const uniqueCandidates = new Map(candidates.map((candidate) => [candidate.importStatement, candidate]));
            for (const candidate of uniqueCandidates.values()) {
                for (const diagnostic of diagnostics) {
                    const action = new vscode.CodeAction(
                        `Add static import ${candidate.declaringType}.${candidate.name}`,
                        vscode.CodeActionKind.QuickFix,
                    );
                    action.diagnostics = [diagnostic];
                    action.isPreferred = uniqueCandidates.size === 1;
                    action.command = {
                        command: applyStaticImportCommand,
                        title: action.title,
                        arguments: [
                            document.uri.toString(),
                            candidate.declaringType,
                            candidate.name,
                            candidate.kind,
                        ],
                    };
                    actions.push(action);
                }
            }
        }

        this.outputChannel.appendLine(`${logPrefix} Provided ${actions.length} static-import quick fix(es).`);
        return actions;
    }
}

async function applyStaticImport(
    outputChannel: vscode.OutputChannel,
    documentUri: string,
    declaringType: string,
    memberName: string,
    kind: 'field' | 'method',
): Promise<void> {
    outputChannel.appendLine(`${logPrefix} Applying static import ${declaringType}.${memberName}.`);
    try {
        const edit = await vscode.commands.executeCommand<SerializedWorkspaceEdit>(
            workspaceCommand,
            applyBackendCommand,
            documentUri,
            declaringType,
            memberName,
            kind,
        );
        if (!edit?.changes) {
            throw new Error('JDT.LS returned no workspace changes for the static import.');
        }

        const workspaceEdit = new vscode.WorkspaceEdit();
        let editCount = 0;
        for (const [uriString, textEdits] of Object.entries(edit.changes)) {
            const uri = vscode.Uri.parse(uriString);
            for (const textEdit of textEdits) {
                workspaceEdit.replace(
                    uri,
                    new vscode.Range(
                        textEdit.range.start.line,
                        textEdit.range.start.character,
                        textEdit.range.end.line,
                        textEdit.range.end.character,
                    ),
                    textEdit.newText,
                );
                editCount++;
            }
        }
        if (editCount === 0 || !(await vscode.workspace.applyEdit(workspaceEdit))) {
            throw new Error('VS Code could not apply the static import edit.');
        }
        outputChannel.appendLine(`${logPrefix} Applied ${editCount} static import edit(s).`);
    } catch (error: unknown) {
        logError(outputChannel, `Failed to apply static import ${declaringType}.${memberName}`, error);
        await vscode.window.showErrorMessage(`Could not add static import: ${error instanceof Error ? error.message : String(error)}`);
    }
}

async function findCandidates(
    outputChannel: vscode.OutputChannel,
    documentUri: vscode.Uri,
    memberName: string,
): Promise<StaticImportCandidate[]> {
    outputChannel.appendLine(`${logPrefix} Searching for static members named "${memberName}".`);
    const maxResults = vscode.workspace
        .getConfiguration('java.staticimport')
        .get<number>('maxResults', defaultMaxResults);
    if (!Number.isSafeInteger(maxResults) || maxResults < 1 || maxResults > 2147483647) {
        throw new Error('The java.staticimport.maxResults setting must be an integer from 1 to 2147483647.');
    }
    const result = await vscode.commands.executeCommand<unknown>(
        workspaceCommand,
        backendCommand,
        documentUri.toString(),
        memberName,
        maxResults,
    );
    if (!Array.isArray(result) || !result.every(isStaticImportCandidate)) {
        throw new Error('JDT.LS returned an invalid static-import candidate list.');
    }
    const candidates = result;
    outputChannel.appendLine(`${logPrefix} Search completed: ${candidates.length} candidate(s) found.`);
    return candidates;
}

function isStaticImportCandidate(value: unknown): value is StaticImportCandidate {
    if (typeof value !== 'object' || value === null) {
        return false;
    }
    return 'name' in value
        && typeof value.name === 'string'
        && 'kind' in value
        && (value.kind === 'field' || value.kind === 'method')
        && 'declaringType' in value
        && typeof value.declaringType === 'string'
        && 'signature' in value
        && typeof value.signature === 'string'
        && 'importStatement' in value
        && typeof value.importStatement === 'string';
}

async function isStandardServerReady(
    outputChannel: vscode.OutputChannel,
    showWarning: boolean,
): Promise<boolean> {
    const javaApi = await vscode.extensions.getExtension<JavaExtensionApi>('redhat.java')?.activate();
    if (javaApi && await javaApi.serverReady() && javaApi.serverMode === 'Standard') {
        return true;
    }

    outputChannel.appendLine(`${logPrefix} Java server is not ready in Standard mode.`);
    if (showWarning && !lightweightWarningShown) {
        lightweightWarningShown = true;
        await vscode.window.showWarningMessage(
            'Java Static Import requires redhat.java to run in Standard mode. Change the Java server mode and try again.',
        );
    }
    return false;
}

function logError(outputChannel: vscode.OutputChannel, message: string, error: unknown): void {
    const detail = error instanceof Error ? error.stack ?? error.message : String(error);
    outputChannel.appendLine(`${logPrefix} ${message}: ${detail}`);
}
