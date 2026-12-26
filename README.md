# Java Static Import

Add a missing Java static import directly from the Quick Fix menu in VS Code.
If you already know the method or field name, search your project's classpath
and select the import you want.

![Quick Fix offers several static imports for isNotBlank, including Apache Commons Lang](docs/images/static-import-quick-fix.png)

## Features

- **Quick Fix** — Press `Cmd+.` (macOS) or `Ctrl+.` (Windows/Linux) on an
  unresolved name. Method calls get method suggestions and fields get field suggestions.
- **Manual search** — Run **Java Static Import: Find Static Members** from the
  Command Palette. Select a result to insert its import into the active Java file.
- **Filtered results** — The search checks Java access modifiers and skips
  private members, local and anonymous classes, and types in the default package.
  Overloads that share an import appear once.

## Prerequisites

- VS Code 1.90 or later with **Java Static Import** installed.
- [Language Support for Java(TM) by Red Hat](https://marketplace.visualstudio.com/items?itemName=redhat.java)
  (`redhat.java`) and a Java project with its dependencies resolved.
- Only `.java` files in an open Java project are supported.

Open the project folder and wait for the Java language server to reach **Standard**
mode. Quick Fixes stay hidden while the server starts or runs in **Lightweight**
mode. If it stays in Lightweight mode, open Settings, search for
`java.server.launchMode` and select **Standard**.

## Getting started

### 1. Fix a missing method import

The Quick Fix menu above shows several libraries that
provide `isNotBlank`. This example uses Apache Commons Lang 3. If your project
uses only the JDK, try `emptyList()` and choose `java.util.Collections.emptyList`.

1. In a method such as `boolean hasText(String value)`, type
   `return isNotBlank(value);`.
2. Place the cursor on `isNotBlank` and press `Cmd+.` or `Ctrl+.`.
3. Choose **Add static import org.apache.commons.lang3.StringUtils.isNotBlank**.
   Check the full class name when several libraries offer the same method.

VS Code adds the import near the top of the file and leaves the call unchanged.

![Example.java after the fix, with the static import for StringUtils.isNotBlank and the original method call](docs/images/quick-fix-result.png)

### 2. Find and insert a field by name

You can add an import before writing the code that uses it.

1. Open a Java source file. Press `Cmd+Shift+P` (macOS) or `Ctrl+Shift+P`
   (Windows/Linux) to open the Command Palette.
2. Run **Java Static Import: Find Static Members**.
3. Enter `PI` and press Enter. Use the exact name and capitalization, without
   the class name or parentheses.
4. Select `import static java.lang.Math.PI;` and press Enter.

![Add static import picker with Math.PI selected above StrictMath.PI](docs/images/manual-search.png)

You can now write `double area = PI * radius * radius;`. Press Esc in the
picker to cancel without editing the file.

## Configuration

Open Settings and search for `java.staticimport.maxResults`.

| Setting | Type | Default | Range |
| --- | --- | --- | --- |
| `java.staticimport.maxResults` | Integer | `50` | `1–500` |

This limits the number of unique imports per search. Lower it for shorter
lists or raise it if the picker says **Add static import (results limited)**
and the class you need is missing.

## Troubleshooting

**Why don't I see a Quick Fix?**

Wait for Standard mode and check that Java marks the name as unresolved.
Use an unqualified name such as `emptyList()`. For a name without a Java
diagnostic, use the manual search instead.

**Why is a class missing from the results?**

Check the spelling and confirm that the dependency is on the current project's
classpath. A search cannot add a missing library. A protected member from
another package is excluded, even if your class extends its declaring class.

**Why did nothing change after I selected an import?**

An existing import such as `import static java.lang.Math.*;` may already cover
the field. If you edited the document or switched files during the search,
run the command again in the intended file.

**Where can I see search results and errors?**

Open **View > Output** and select **Java Static Import** from the channel list.
The channel shows result counts and Quick Fix search errors. A count such as
`50+` means more matches were available.

![Output panel with the Java Static Import channel selected and two candidates for PI](docs/images/output.png)

## Building from source

Contributors need Node.js 22+, npm and JDK 21+. Run these commands from the
repository root. The first build downloads Maven and Eclipse dependencies.

```sh
npm ci
npm run vscode:prepublish
npm test
npm run test:java
```

To build a VSIX and install it in a VS Code profile named `Java`, run the
following commands. Replace `Java` with your profile name if needed.

```sh
npm run package:vsix -- --out java-static-import.vsix
code --profile "Java" --install-extension java-static-import.vsix --force
```

Alternatively, run **Extensions: Install from VSIX...** in the Command Palette.
Reload VS Code and check that `redhat.java` is installed in the same profile.

[Publishing guide](docs/PUBLISHING.md) · [MIT License](LICENSE)
