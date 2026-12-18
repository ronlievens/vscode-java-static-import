import * as vscode from 'vscode';

export function activate(context: vscode.ExtensionContext): void {
    context.subscriptions.push(
        vscode.commands.registerCommand('javaStaticImport.inspectProject', inspectProject)
    );
}

async function inspectProject(): Promise<string | undefined> {
    const document = vscode.window.activeTextEditor?.document;
    if (document?.languageId !== 'java' || document.uri.scheme !== 'file') {
        void vscode.window.showWarningMessage('Open a saved Java source file first.');
        return;
    }

    try {
        const response = await vscode.commands.executeCommand<unknown>(
            'java.execute.workspaceCommand', 'java.staticimport.find', document.uri.toString()
        );
        if (typeof response !== 'string') {
            throw new Error('No response. Start the Java language server in Standard mode and retry.');
        }

        const result = JSON.parse(response);
        if (typeof result?.projectName !== 'string' || !result.projectName ||
            !Number.isSafeInteger(result.classpathEntryCount) || result.classpathEntryCount < 0) {
            throw new Error('Invalid project information from JDT.LS.');
        }
        void vscode.window.showInformationMessage(response);
        return response;
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        void vscode.window.showErrorMessage(`Java Static Import: ${message}`);
        return;
    }
}
