# Java Static Import

Java Static Import adds static-import Quick Fixes to Java files in Visual Studio
Code. It extends the Java Language Server (JDT.LS) supplied by
[Language Support for Java by Red Hat](https://marketplace.visualstudio.com/items?itemName=redhat.java);
it does not replace that extension.

When Java reports an unresolved method or member, select a suggested static
import from the Quick Fix menu. The extension searches the current Java
project's classpath and adds the import using JDT's import rewrite support.

![Java Static Import Quick Fix candidates](docs/images/static-import-quick-fix.png)

## Requirements

- Visual Studio Code 1.90 or later
- [Language Support for Java by Red Hat](https://marketplace.visualstudio.com/items?itemName=redhat.java)
- JDK 21 or later to build the JDT.LS bundle (the OSGi bundle targets Java 17)
- Node.js and npm

The Java language server must be ready and running in **Standard** mode.
Lightweight mode is not supported. The first server build needs internet access
to resolve Maven and Eclipse dependencies.

## Build

Run these commands from the repository root:

```sh
npm ci
npm run vscode:prepublish
```

The prepublish script compiles TypeScript and builds the OSGi bundle with the
Maven Wrapper (Maven 3.9.9), copying the bundle to `server/jdtls-plugin.jar`.
For local development, run **Java Static Import: build extension** from
**Terminal > Run Build Task**, or press **Ctrl+Shift+B** (**Cmd+Shift+B** on
macOS).

## Install locally

Package and install the VSIX in a named VS Code profile:

```sh
npm run package:vsix -- --out java-static-import.vsix
code --profile "Java" --install-extension java-static-import.vsix --force
```

Replace `"Java"` with the profile you want. If `code` is not available in your
macOS terminal, run **Shell Command: Install 'code' command in PATH** from VS
Code's Command Palette and restart the terminal. Alternatively, use **Extensions
> Install from VSIX...**. Reload VS Code after installation and ensure
`redhat.java` is installed in that profile.

## Usage

Open a Java project in Standard mode. For an unresolved method or member,
invoke **Quick Fix...** from the lightbulb or press **Cmd+.** (**Ctrl+.** on
Windows/Linux), then select **Add static import ...**.

To search by name manually, run **Java Static Import: Find Static Members**
from the Command Palette. Select **View > Output**, then choose
**Java Static Import** to see search progress, result counts, and errors.

## Settings

`java.staticimport.maxResults` controls the maximum number of candidates
returned for a search. It defaults to `50` and accepts values from `1` to
`2147483647`.

See [Publishing](docs/PUBLISHING.md) for Marketplace release instructions.

## Architecture

This repository contains the TypeScript VS Code extension and the Java OSGi
bundle in [`jdtls-plugin/`](jdtls-plugin/). The extension contributes the
bundle through `contributes.javaExtensions` and invokes its backend through
`java.execute.workspaceCommand`. The JDT.LS bundle registers
`java.staticimport.find` and `java.staticimport.apply` using
`org.eclipse.jdt.ls.core.delegateCommandHandler`.

## License

This project is distributed under the [MIT License](LICENSE).
