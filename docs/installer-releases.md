# Publish desktop downloads

1. Update the version in `package.json`, `package-lock.json` and `apps/desktop/package.json` together. Merge the desktop changes you want to ship into the commit you plan to tag.
2. In [GitHub Releases](https://github.com/mikelord007/signflow/releases/new), choose that commit and a matching tag such as `v0.8.0`. Add your release notes and leave the file area empty.
3. Publish the release or prerelease. Check [Build and publish installers](https://github.com/mikelord007/signflow/actions/workflows/on-release.yml) for progress.

The workflow builds the tagged code on Windows and both Mac architectures. After all selected builds pass verification, GitHub attaches each installer and its matching `.sha256` file. The website publisher reads those exact attachments back, checks the digests, uploads the files to Vercel Blob and verifies the public copies before switching the links. Visitors keep the previous downloads while the new builds run.

**Publishing a release or prerelease approves public distribution**, even though the repository is private. A branch push, a tag alone and private test builds leave public downloads unchanged. Start **Build and publish installers → Run workflow** to build and verify the selected ref privately without attaching or publishing anything.

## Which builds ship?

| Example tag | Packages |
| --- | --- |
| `v0.8.0` or `v0.8.0-rc.1` | Windows setup and both Mac ZIPs |
| `v0.8.0-windows` or `v0.8.0-windows-ab12def` | Windows setup only |
| `v0.8.0-mac` or `v0.8.0-macos` | Apple silicon and Intel ZIPs only |

Each platform advances by numeric version and then publication time. Other platforms keep their previous downloads. The workflow only attaches the selected packages and checksums. Owner utilities, evidence archives and logs stay private.

## Verification and recovery

- Check [Windows](https://signflow-ashen.vercel.app/api/download?platform=windows), [Apple silicon](https://signflow-ashen.vercel.app/api/download?platform=mac-arm64) and [Intel Mac](https://signflow-ashen.vercel.app/api/download?platform=mac-x64). Append `&checksum=1` for each checksum.
- For a transient build or attachment failure, re-run the original release workflow. Completed pairs stay in place. If the upload stopped after a binary, the retry uses GitHub’s digest for the existing file to recover its checksum. A mismatched tag or a broken build needs a corrected release.
- To retry **only** the website update, use **Publish SignFlow installers → Run workflow** on `main` with the published tag. Replaying an older release cannot roll back a newer version.
- GitHub suppresses release events created by another workflow using its default `GITHUB_TOKEN`. Publish from GitHub Releases to trigger the builds. Automatic attachment also requires a mutable release and a commit containing the release workflow.
- For compatibility, releases published with installers already attached or with legacy commit-pinned Windows LFS links use those packages as supplied. Include a matching `.sha256` for every installer in that case.

## Hosting

The Vercel project uses the linked public installer store and its server-only `BLOB_READ_WRITE_TOKEN`. The publisher verifies GitHub Actions identity against the repository ID, workflow on main and triggering ref. GitHub gets short-lived upload rights only for the exact installer paths. Keep the production domain in the workflow script, publisher audience and download links aligned. Keep historical files available and monitor storage and transfer usage. The built-in 0.7.0 mapping provides the initial downloads until the first catalog update.
