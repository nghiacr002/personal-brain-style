# npm release

Build from the repository root using Node 24 LTS or supported Node 22.

1. Run node scripts/run.mjs scripts/catalog-baseline.mjs and commit the result, so unedited copies of this release can take later catalog updates (a test fails when a catalog style has no recorded fingerprint).
2. Run npm pack (builds the compiled runtime and UI).
3. Run node scripts/test-package.mjs using a supported Node version. This installs the tarball offline into a temporary directory and checks CLI, MCP and clean startup.
4. Inspect the archive with tar -tzf personal-brain-style-1.4.3.tgz. Confirm no database, credentials, personal configuration or third-party skill contents are included.
5. Run npm login, then npm whoami. Check npm view personal-brain-style dist-tags. A registry 404 means the name is not registered; network errors do not establish availability. If the name is owned by another publisher, choose an owned scope and rebuild.
6. Publish the tested artifact: npm publish ./personal-brain-style-1.4.3.tgz --access public (a stable version goes to the latest tag).
7. Move the beta tag too, so existing @beta installs update: npm dist-tag add personal-brain-style@1.4.3 beta
8. Verify npm view personal-brain-style dist-tags shows 1.4.3 for latest and beta, and install it in a clean environment.

Publication requires an authorized npm account and may require browser verification or a one-time password. Never put tokens in repository files. A pre-release version (for example 1.5.0-beta.1) is published with --tag beta so it does not replace latest. Registry versions cannot be overwritten; increment the version for subsequent releases.
