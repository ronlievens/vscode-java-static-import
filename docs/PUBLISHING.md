# Publishing to the Visual Studio Marketplace

This guide covers packaging and publishing `vscode-java-static-import` as a
Visual Studio Code extension. Publishing requires access to the Marketplace
publisher configured in `package.json` (`ronlievens`).

## One-time publisher setup

1. Sign in to [Visual Studio Marketplace publisher management](https://marketplace.visualstudio.com/manage).
2. Create or obtain access to the publisher whose ID is `ronlievens`. The
   publisher ID must exactly match the `publisher` field in `package.json`.
3. Create an Azure DevOps Personal Access Token with Marketplace
   **Manage** scope, as described in the
   [VS Code publishing guide](https://code.visualstudio.com/api/working-with-extensions/publishing-extension).
4. Keep the token in a password manager. Do not add it to source files,
   command arguments, CI logs, or Git.

## Prepare a release

1. Ensure the release changes are committed and the working tree is clean.
2. Update the extension version in `package.json` and the matching root
   `package-lock.json` version. For a patch release, use:

   ```sh
   npm version patch --no-git-tag-version
   ```

   Use `minor` or `major` when appropriate. Review the resulting changes before
   committing them. The JDT.LS OSGi bundle has its own version in
   `jdtls-plugin/META-INF/MANIFEST.MF`; change it when the bundle itself needs
   an independent version update.
3. Build and package:

   ```sh
   npm ci
   npm run package:vsix
   ```

   VSCE runs `vscode:prepublish`, which compiles TypeScript and builds the
   contributed JDT.LS bundle before creating the VSIX.
4. Inspect the package contents and check that it contains the README, license,
   Marketplace icon, compiled extension, and `server/jdtls-plugin.jar`:

   ```sh
   npx vsce ls
   ```

   The generated VSIX is named from the extension ID and version. Do not commit
   the VSIX unless a release workflow explicitly requires it.

## Publish

Authenticate once on the release machine. VSCE prompts for the token without
requiring it to be placed in shell history:

```sh
npx vsce login ronlievens
```

Then publish the version in `package.json`:

```sh
npm run publish:marketplace
```

VSCE rejects a version that has already been published. Increment the extension
version and rebuild for every subsequent release. Never publish a test build
with a token embedded in a command or checked into the repository.

For CI publishing, store the token as a protected secret in the CI provider and
pass it to VSCE using that provider's secret environment mechanism. Do not print
the secret in logs.

## After publishing

- Check the extension page at
  `https://marketplace.visualstudio.com/items?itemName=ronlievens.vscode-java-static-import`.
- Install the Marketplace version into a clean VS Code profile and verify the
  Quick Fix flow, the dependency on `redhat.java`, and Standard server mode.
- Create a GitHub release for the matching repository tag if the project uses
  GitHub releases.
- If a release has a problem, publish a corrected version; Marketplace
  extensions cannot be silently replaced under the same version.
